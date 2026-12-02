//! Built-in combat: health, touch damage, stomps, a melee attack, death.
//!
//! Configured entirely by fields on Bodies (ENGINE.md, "Combat"), so the common
//! "hit enemies / get hit by enemies" mechanics need no behavior and no agent:
//!
//! * `team`: bodies on different teams (not `Neutral`) fight.
//! * **Stomp**: falling onto a `stompable` body from above deals `stomp_damage`
//!   to it and bounces the stomper `stomp_bounce` tiles up.
//! * **Touch**: otherwise, touching deals `contact_damage` to the other side,
//!   with `knockback`.
//! * **Attack**: a Player with `attack_damage > 0` hits other-team bodies within
//!   `attack_range` in front of it when the `attack` input is pressed.
//! * After a hit, a body ignores damage for `invincible_time` (and blinks).
//! * At `health` 0 it emits `Died` and follows `on_death`: `Disappear`,
//!   `Respawn` (back to its spawn with full health) or `Restart stage`
//!   (emits `RestartStage` for the host).
//!
//! Emits `Hit` and `Stomped` (target: the victim, source: the attacker) and
//! `Died` (source: the body), which behaviors can trigger on. `Hit` and
//! `Stomped` carry data: `amount`, `kind` (`touch`, `stomp` or `attack`), and
//! where on the victim it landed: `height` (0 = feet, 1 = top of the head) and
//! `side` (-1 = left edge, 1 = right edge).
//!
//! **`Damage`** is the extension point: any behavior that `emits Damage` can
//! send it to a body (`out.emit_to_with("Damage", id, &[("amount", …)])`) to take
//! that much health directly. It ignores invincibility and causes no knockback
//! and no `Hit`, so it stacks with a hit that just landed: bonus damage,
//! poison, traps, critical hits.

use crate::api::DT;
use crate::input::InputState;
use crate::math::{sign, Vec2};
use crate::world::*;

/// How far (tiles) a stomper's feet may already be inside the victim's top last tick.
const STOMP_SLOP: f32 = 0.15;
/// After a stomp the stomper can't be hurt for this long (no blink): it's still overlapping.
const STOMP_GRACE: f32 = 0.15;
/// Seconds the attack's hitbox stays visible.
pub const ATTACK_FLASH: f32 = 0.12;

fn team(e: &Entity) -> Option<String> {
    let t = e.text("team");
    (!t.is_empty() && t != "Neutral").then_some(t)
}

fn fighter(e: &Entity) -> bool {
    e.is("Body") && !e.hidden() && team(e).is_some()
}

fn rivals(a: &Entity, b: &Entity) -> bool {
    matches!((team(a), team(b)), (Some(x), Some(y)) if x != y)
}

struct Hit {
    victim: EntityId,
    attacker: EntityId,
    amount: f32,
    stomp: bool,
    kind: &'static str,
    /// Where on the victim it landed: (height 0..1 from the feet, side -1..1).
    at: (f32, f32),
    /// Where the hit came from, for knockback (default: the attacker's position).
    origin: Option<Vec2>,
}

/// Where the point `p` sits on body `v`: height from its feet (0..1) and side (-1..1).
fn locate(v: &Entity, p: Vec2) -> (f32, f32) {
    let (pos, size) = (v.position(), v.size());
    let height = if size.y > 0.0 { ((pos.y - p.y) / size.y).clamp(0.0, 1.0) } else { 0.5 };
    let side = if size.x > 0.0 { ((p.x - pos.x) / (size.x / 2.0)).clamp(-1.0, 1.0) } else { 0.0 };
    (height, side)
}

/// The middle of the overlap of two boxes (where they touch).
fn contact(a: (Vec2, Vec2), b: (Vec2, Vec2)) -> Vec2 {
    let lo = Vec2::new(a.0.x.max(b.0.x), a.0.y.max(b.0.y));
    let hi = Vec2::new(a.1.x.min(b.1.x), a.1.y.min(b.1.y));
    Vec2::new((lo.x + hi.x) / 2.0, (lo.y + hi.y) / 2.0)
}

/// Resolve combat for this tick (after physics and touches).
pub fn resolve(world: &mut World, input: &InputState, emitted: &mut Vec<Event>) {
    for e in &mut world.entities {
        e.iframes = (e.iframes - DT).max(0.0);
        e.grace = (e.grace - DT).max(0.0);
        e.attack_cd = (e.attack_cd - DT).max(0.0);
        e.attack_flash = (e.attack_flash - DT).max(0.0);
    }

    let mut hits: Vec<Hit> = Vec::new();
    let mut bounce: Vec<EntityId> = Vec::new();
    {
        let w = &*world;
        // Touches: each unordered pair once.
        for &(a, b) in &w.touches {
            if a > b { continue; }
            let (ea, eb) = (&w.entities[a], &w.entities[b]);
            if !fighter(ea) || !fighter(eb) || !rivals(ea, eb) { continue; }
            let touch = contact(ea.rect(), eb.rect());
            match (stomps(ea, eb), stomps(eb, ea)) {
                (true, _) => {
                    hits.push(Hit { victim: b, attacker: a, amount: ea.num("stomp_damage"), stomp: true, kind: "stomp", at: (1.0, locate(eb, ea.position()).1), origin: None });
                    bounce.push(a);
                }
                (_, true) => {
                    hits.push(Hit { victim: a, attacker: b, amount: eb.num("stomp_damage"), stomp: true, kind: "stomp", at: (1.0, locate(ea, eb.position()).1), origin: None });
                    bounce.push(b);
                }
                _ => {
                    if ea.num("contact_damage") > 0.0 { hits.push(Hit { victim: b, attacker: a, amount: ea.num("contact_damage"), stomp: false, kind: "touch", at: locate(eb, touch), origin: None }); }
                    if eb.num("contact_damage") > 0.0 { hits.push(Hit { victim: a, attacker: b, amount: eb.num("contact_damage"), stomp: false, kind: "touch", at: locate(ea, touch), origin: None }); }
                }
            }
        }
        // Melee attack: Players with an attack, on the `attack` input.
        for e in w.entities.iter().filter(|e| e.is("Player") && fighter(e) && e.num("attack_damage") > 0.0) {
            if e.attack_cd > 0.0 || !input.pressed("attack") { continue; }
            let (lo, hi) = attack_box(e);
            for v in w.entities.iter().filter(|v| v.id != e.id && fighter(v) && rivals(e, v)) {
                let (vmin, vmax) = v.rect();
                if vmin.x < hi.x && vmax.x > lo.x && vmin.y < hi.y && vmax.y > lo.y {
                    let at = locate(v, contact((lo, hi), (vmin, vmax)));
                    hits.push(Hit { victim: v.id, attacker: e.id, amount: e.num("attack_damage"), stomp: false, kind: "attack", at, origin: None });
                }
            }
        }
    }

    // Attack cooldowns and flashes (even on a miss).
    if input.pressed("attack") {
        for e in world.entities.iter_mut().filter(|e| e.is("Player") && e.is("Body") && !e.hidden() && e.num("attack_damage") > 0.0 && e.attack_cd <= 0.0) {
            e.attack_cd = e.num("attack_cooldown").max(0.05);
            e.attack_flash = ATTACK_FLASH;
        }
    }

    let gravity = world.stage.gravity;
    for id in bounce {
        let e = &mut world.entities[id];
        let h = e.num_or("stomp_bounce", 2.0).max(0.0);
        let g = gravity * e.num_or("gravity_scale", 1.0).max(0.01);
        let mut v = e.vec2("velocity");
        v.y = -(2.0 * g * h).sqrt();
        e.set("velocity", Value::Vec2(v));
        e.grace = STOMP_GRACE;
    }

    // Blocks with `damage` (spikes): any fighter touching one is hit by it.
    {
        let w = &*world;
        const NEAR: f32 = 0.05;
        for v in w.entities.iter().filter(|v| fighter(v)) {
            let (lo, hi) = v.rect();
            let mut best: Option<(f32, Vec2, EntityId)> = None;
            for cy in (lo.y - NEAR).floor() as i32..=(hi.y + NEAR).floor() as i32 {
                for cx in (lo.x - NEAR).floor() as i32..=(hi.x + NEAR).floor() as i32 {
                    let Some(c) = w.cell(cx, cy) else { continue };
                    if c.block.damage <= 0.0 { continue; }
                    let centre = Vec2::new(cx as f32 + 0.5, cy as f32 + 0.5);
                    if best.as_ref().map_or(true, |b| c.block.damage > b.0) { best = Some((c.block.damage, centre, c.map)); }
                }
            }
            if let Some((amount, centre, map)) = best {
                hits.push(Hit { victim: v.id, attacker: map, amount, stomp: false, kind: "block", at: locate(v, centre), origin: Some(centre) });
            }
        }
    }

    for h in hits {
        damage(world, h, emitted);
    }

    // `Damage` events behaviors sent this tick: direct damage, after the hits above.
    let direct: Vec<(EntityId, f32)> = world
        .pending
        .iter()
        .filter(|ev| ev.name == "Damage")
        .filter_map(|ev| Some((ev.target?, match ev.get("amount") { Some(Value::Num(n)) => *n, _ => 0.0 })))
        .collect();
    for (id, amount) in direct {
        let v = &mut world.entities[id];
        if amount <= 0.0 || v.hidden() || !v.is("Body") { continue; }
        let health = v.num_or("health", 1.0) - amount;
        v.set("health", Value::Num(health.max(0.0)));
        if health <= 0.0 { die(world, id, emitted); }
    }
}

/// Is `a` landing on top of `b`? Falling, and last tick its feet were above `b`'s top.
fn stomps(a: &Entity, b: &Entity) -> bool {
    if a.num("stomp_damage") <= 0.0 || !b.boolean("stompable") { return false; }
    let vy = a.vec2("velocity").y;
    if vy <= 0.0 { return false; }
    let prev_feet = a.position().y - vy * DT;
    let top = b.position().y - b.size().y;
    prev_feet <= top + STOMP_SLOP
}

/// The attack hitbox: in front of the body, as tall as it.
pub fn attack_box(e: &Entity) -> (Vec2, Vec2) {
    let p = e.position();
    let s = e.size();
    let dir = if e.face_left { -1.0 } else { 1.0 };
    let reach = e.num_or("attack_range", 1.2).max(0.0);
    let near = p.x;
    let far = p.x + dir * (s.x / 2.0 + reach);
    (Vec2::new(near.min(far), p.y - s.y), Vec2::new(near.max(far), p.y))
}

fn damage(world: &mut World, h: Hit, emitted: &mut Vec<Event>) {
    let from = h.origin.unwrap_or_else(|| world.entities[h.attacker].position());
    let gravity = world.stage.gravity;
    let v = &mut world.entities[h.victim];
    if v.hidden() || v.iframes > 0.0 || v.grace > 0.0 || h.amount <= 0.0 { return; }
    let health = v.num_or("health", 1.0) - h.amount;
    v.set("health", Value::Num(health.max(0.0)));
    v.iframes = v.num_or("invincible_time", 0.5).max(0.0);
    if !h.stomp {
        let kb = v.num_or("knockback", 6.0).max(0.0);
        let dir = sign(v.position().x - from.x);
        let dir = if dir == 0.0 { if v.face_left { 1.0 } else { -1.0 } } else { dir };
        let mut vel = v.vec2("velocity");
        vel.x = dir * kb;
        vel.y = vel.y.min(-(2.0 * gravity * 0.25).sqrt().min(kb * 0.6)); // a small hop
        v.set("velocity", Value::Vec2(vel));
    }
    let name = if h.stomp { "Stomped" } else { "Hit" };
    let ev = Event::new(name, Some(h.attacker), Some(h.victim))
        .with("amount", Value::Num(h.amount))
        .with("kind", Value::Text(h.kind.into()))
        .with("height", Value::Num(h.at.0))
        .with("side", Value::Num(h.at.1));
    push(world, emitted, ev);
    if health <= 0.0 { die(world, h.victim, emitted); }
}

fn die(world: &mut World, id: EntityId, emitted: &mut Vec<Event>) {
    push(world, emitted, Event::new("Died", Some(id), None));
    let e = &mut world.entities[id];
    match e.text("on_death").as_str() {
        "Respawn" => {
            let spawn = e.spawn;
            e.set("position", Value::Vec2(spawn));
            e.set("velocity", Value::Vec2(Vec2::ZERO));
            e.set("health", Value::Num(e.spawn_health));
            e.iframes = e.num_or("invincible_time", 0.5).max(0.0);
        }
        "Restart stage" => {
            e.set("visible", Value::Bool(false));
            push(world, emitted, Event::new("RestartStage", Some(id), None));
        }
        _ => {
            e.set("visible", Value::Bool(false));
        }
    }
}

fn push(world: &mut World, emitted: &mut Vec<Event>, ev: Event) {
    emitted.push(ev.clone());
    world.pending.push(ev);
}
