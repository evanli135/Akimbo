//! The fixed 60 Hz tick: input → `on` checkpoints → behaviors → apply (rules) →
//! `after` checkpoints → physics → animation → touches → combat → `always` checkpoints.

use crate::api::{Ctx, Me, Out, Shipped, DT};
use crate::expr;
use crate::input::InputState;
use crate::math::{clamp, Vec2};
use crate::world::*;
use std::cell::{Cell, RefCell};

/// Looks up the implementation for a behavior key ("Class.Behavior").
pub type Registry = fn(&str) -> Option<Shipped>;

struct Proposal {
    entity: EntityId,
    behavior: usize,
    writes: Vec<(String, Value)>,
    emits: Vec<crate::api::Emit>,
    faults: Vec<String>,
}

const MAX_FAULTS: usize = 64;

/// Advance the world by one tick. Events emitted this tick are appended to `emitted`.
pub fn tick(world: &mut World, input: &mut InputState, view: Vec2, emitted: &mut Vec<Event>) {
    let from = emitted.len();
    input.update(&world.bindings);
    let mut events = std::mem::take(&mut world.pending);
    events.extend(input.events().into_iter().map(|name| Event::new(name, None, None)));

    for e in &mut world.entities {
        for c in &mut e.cooldowns { *c = (*c - DT).max(0.0); }
        // Ice: physics scales this tick's change in x velocity by the traction underfoot.
        if e.is("Body") { e.last_vx = e.vec2("velocity").x; }
    }

    // ── 0. `when <Event> fires` checkpoints see the state the event arrives in ──
    checkpoints(world, |e, _, c| match &c.when {
        CheckWhen::On(name) => events.iter().any(|ev| &ev.name == name && ev.target.map_or(true, |t| t == e.id)),
        _ => false,
    });

    // ── 1. Behaviors: pure functions of the same snapshot ──
    let mut proposals = Vec::new();
    {
        let w = &*world;
        for e in &w.entities {
            if e.hidden() { continue; }
            for (bi, spec) in e.behaviors.iter().enumerate() {
                if e.cooldowns[bi] > 0.0 { continue; }
                // Resolved at load (check.rs): None = unshipped, stale or failed its checks.
                let Some(f) = e.slots[bi] else { continue };
                // The trigger condition, if any, is a rule: the kernel decides, not the code.
                let holds = |ev: Option<&Event>, o: Option<&Entity>| match spec.when.as_ref().map(|b| b.expr.as_ref()) {
                    None => true,
                    Some(Some(x)) => matches!(expr::eval_when(x, w, e, ev, o), Ok(true)),
                    Some(None) => false,
                };
                let mut other = None;
                let mut event = None;
                let fire = match &spec.trigger {
                    Trigger::Tick => holds(None, None),
                    Trigger::Enter => w.tick == 0 && holds(None, None),
                    Trigger::Every(s) => e.timers[bi] + DT >= *s && holds(None, None),
                    Trigger::Event(name) => {
                        event = events.iter().find(|ev| &ev.name == name && ev.target.map_or(true, |t| t == e.id) && holds(Some(ev), None));
                        event.is_some()
                    }
                    Trigger::Touch(class) => {
                        other = w.touches.iter().find(|(a, b)| *a == e.id && w.entities[*b].is(class) && holds(None, Some(&w.entities[*b]))).map(|p| p.1);
                        other.is_some()
                    }
                };
                if !fire { continue; }
                let ops = Cell::new(0u32);
                let ctx = Ctx { world: w, me: e.id, spec, input, other, view, faults: RefCell::new(Vec::new()), ops: &ops, event };
                let me = Me { e, ops: &ops };
                let mut out = Out::new(spec, &ops, &w.event_data);
                // A panicking behavior is a local fault, like a scope violation (native builds;
                // wasm aborts on panic, so shipped code is verified natively first).
                if let Err(p) = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| f(&ctx, &me, &mut out))) {
                    let why = p.downcast_ref::<&str>().map(|s| s.to_string()).or_else(|| p.downcast_ref::<String>().cloned()).unwrap_or_else(|| "unknown".into());
                    out.faults.push(format!("panicked: {why}"));
                }
                let mut faults = ctx.faults.into_inner();
                faults.append(&mut out.faults);
                if let Some(budget) = spec.budget {
                    if ops.get() > budget {
                        faults.push(format!("used {} ops this run; its budget is {budget} (`uses at most {budget} ops per tick`)", ops.get()));
                    }
                }
                proposals.push(Proposal { entity: e.id, behavior: bi, writes: out.writes, emits: out.emits, faults });
            }
        }
    }

    // Timers for `every` triggers.
    for e in &mut world.entities {
        for (bi, spec) in e.behaviors.iter().enumerate() {
            if let Trigger::Every(s) = spec.trigger {
                e.timers[bi] += DT;
                if e.timers[bi] >= s { e.timers[bi] -= s; }
            }
        }
    }

    // ── 2. Apply, enforcing the contract's rules ──
    let mut applied: Vec<(EntityId, usize)> = Vec::new();
    for p in proposals {
        if !p.faults.is_empty() {
            let key = world.entities[p.entity].behaviors[p.behavior].key.clone();
            for message in p.faults {
                push_fault(world, Fault { kind: "scope", entity: p.entity, behavior: key.clone(), message, tick: world.tick });
            }
            continue; // the whole delta is dropped; the fault stays local
        }
        applied.push((p.entity, p.behavior));
        let spec = world.entities[p.entity].behaviors[p.behavior].clone();
        let ent = &mut world.entities[p.entity];
        for (path, v) in p.writes {
            ent.set(&path, v);
        }
        // Bounds are checked at load (check.rs), so an unevaluable clamp never gets here.
        for c in &spec.clamps {
            let bounds = {
                let (w, e) = (&*world, &world.entities[p.entity]);
                let b = |b: &Bound| b.expr.as_ref().and_then(|x| expr::eval_num(x, w, e).ok());
                (b(&c.min), b(&c.max))
            };
            let ent = &mut world.entities[p.entity];
            if let ((Some(lo), Some(hi)), Some(Value::Num(v))) = (bounds, ent.get(&c.field)) {
                ent.set(&c.field, Value::Num(clamp(v, lo, hi)));
            }
        }
        let ent = &mut world.entities[p.entity];
        if spec.cooldown > 0.0 { ent.cooldowns[p.behavior] = spec.cooldown; }
        for (name, target, data) in p.emits {
            let ev = Event { name, source: Some(p.entity), target, data };
            emitted.push(ev.clone());
            world.pending.push(ev);
        }
    }

    // `after running` checkpoints: right after the behavior's delta landed.
    checkpoints(world, |e, bi, c| c.when == CheckWhen::After && applied.contains(&(e.id, bi)));

    // ── 3. Kernel physics ──
    physics(world, emitted);

    // ── 4. Animation clocks ──
    advance_animation(world, DT);

    // ── 5. Touches (for combat now and touch triggers next tick) ──
    world.touches = touches(world);

    // ── 5b. Built-in combat: stomps, touch damage, attacks, death ──
    crate::combat::resolve(world, input, emitted);

    // ── 5c. Possessions: pick-ups, potions, keys, power-ups, weapons ──
    crate::possession::resolve(world, input, from, emitted);

    // ── 5d. The Game global: score, coins, lives, time ──
    crate::game::resolve(world, from, emitted);

    // ── 6. `always` checkpoints, on the finished tick ──
    checkpoints(world, |_, _, c| c.when == CheckWhen::Always);

    world.time += DT;
    world.tick += 1;
}

fn push_fault(world: &mut World, f: Fault) {
    world.faults.push(f);
    let n = world.faults.len();
    if n > MAX_FAULTS { world.faults.drain(0..n - MAX_FAULTS); }
}

/// Evaluate the checkpoints `due` selects, on every visible entity whose behavior is
/// running. Reports are edge-triggered: a checkpoint is reported when it *starts*
/// failing, not on every tick it stays broken.
fn checkpoints(world: &mut World, due: impl Fn(&Entity, usize, &Check) -> bool) {
    let mut results = Vec::new();
    {
        let w = &*world;
        for e in &w.entities {
            if e.hidden() { continue; }
            for (bi, spec) in e.behaviors.iter().enumerate() {
                if e.slots[bi].is_none() { continue; }
                for (ci, c) in spec.checks.iter().enumerate() {
                    if due(e, bi, c) { results.push((e.id, bi, ci, expr::eval_bool(&c.expr, w, e))); }
                }
            }
        }
    }
    for (id, bi, ci, r) in results {
        let held = matches!(r, Ok(true));
        let was = std::mem::replace(&mut world.entities[id].holding[bi][ci], held);
        if held || !was { continue; }
        let (key, text) = {
            let b = &world.entities[id].behaviors[bi];
            (b.key.clone(), b.checks[ci].text.clone())
        };
        let message = match r {
            Err(why) => format!("checkpoint can't be evaluated: {text} ({why})"),
            _ => format!("checkpoint broke: {text}"),
        };
        push_fault(world, Fault { kind: "checkpoint", entity: id, behavior: key, message, tick: world.tick });
    }
}

/// Advance every entity's animation clock; switching clips restarts the clock.
pub(crate) fn advance_animation(world: &mut World, dt: f32) {
    for e in &mut world.entities {
        let clip = e.animation();
        if clip != e.anim_clip {
            e.anim_clip = clip;
            e.anim_time = 0.0;
        } else {
            e.anim_time += dt;
        }
    }
}

const EPS: f32 = 0.001;

/// A moving platform's deck for this tick: its top edge before and after it moved.
struct Deck {
    old_top: f32,
    old_left: f32,
    old_right: f32,
    top: f32,
    left: f32,
    right: f32,
    delta: Vec2,
}

/// Moving platforms (ENGINE.md, "Moving platforms") follow their path before
/// anything else moves: from `spawn` to `spawn + travel` and back every `period`
/// seconds, easing at both ends. They ignore gravity and tiles.
fn move_platforms(world: &mut World) -> Vec<Deck> {
    let t = world.time + DT;
    let mut decks = Vec::new();
    for e in &mut world.entities {
        if !e.is("MovingPlatform") || e.hidden() { continue; }
        let period = e.num_or("period", 4.0).max(0.05);
        let k = (1.0 - (std::f32::consts::TAU * t / period).cos()) / 2.0;
        let old = e.position();
        let new = e.spawn + e.vec2("travel") * k;
        e.set("position", Value::Vec2(new));
        e.set("velocity", Value::Vec2((new - old) / DT));
        let s = e.size();
        decks.push(Deck {
            old_top: old.y - s.y,
            old_left: old.x - s.x / 2.0,
            old_right: old.x + s.x / 2.0,
            top: new.y - s.y,
            left: new.x - s.x / 2.0,
            right: new.x + s.x / 2.0,
            delta: new - old,
        });
    }
    decks
}

fn physics(world: &mut World, emitted: &mut Vec<Event>) {
    let stage = world.stage.clone();
    let mut bumps: Vec<(EntityId, i32, i32)> = Vec::new();
    let decks = move_platforms(world);
    for i in 0..world.entities.len() {
        if !world.entities[i].is("Body") || world.entities[i].is("MovingPlatform") || world.entities[i].hidden() { continue; }
        let (mut pos, mut vel, size, gs, was_grounded, last_vx) = {
            let e = &world.entities[i];
            (e.position(), e.vec2("velocity"), e.size(), e.num_or("gravity_scale", 1.0), e.grounded, e.last_vx)
        };
        let half = size.x / 2.0;
        // Feet resting on a platform's deck: it carries you by however far it just moved.
        let carry = if vel.y >= 0.0 {
            decks
                .iter()
                .find(|d| (pos.y - d.old_top).abs() <= 0.02 && pos.x - half < d.old_right && pos.x + half > d.old_left)
                .map_or(Vec2::ZERO, |d| d.delta)
        } else {
            Vec2::ZERO
        };

        // Traction: on a slippery block, behaviors only nudge the velocity it already had.
        if was_grounded {
            let traction = floor_blocks(world, (pos.y + EPS).floor() as i32, pos.x - half + EPS, pos.x + half - EPS)
                .map(|b| b.friction)
                .fold(None, |m: Option<f32>, f| Some(m.map_or(f, |m| m.max(f))))
                .unwrap_or(1.0)
                .clamp(0.01, 1.0);
            vel.x = last_vx + (vel.x - last_vx) * traction;
        }

        vel.y = (vel.y + stage.gravity * gs * DT).min(stage.terminal);

        // X axis (a wall stops a carried body too; the platform goes on without it)
        let dx = vel.x * DT + carry.x;
        pos.x += dx;
        let (top, bottom) = (pos.y - size.y + EPS, pos.y - EPS);
        if dx > 0.0 {
            let col = (pos.x + half - EPS).floor() as i32;
            if column_hits(world, col, top, bottom) { pos.x = col as f32 - half; vel.x = vel.x.min(0.0); }
        } else if dx < 0.0 {
            let col = (pos.x - half + EPS).floor() as i32;
            if column_hits(world, col, top, bottom) { pos.x = (col + 1) as f32 + half; vel.x = vel.x.max(0.0); }
        }
        pos.x = clamp(pos.x, half, stage.bounds.x - half);

        // Y axis
        let prev_feet = pos.y;
        pos.y += vel.y * DT + carry.y;
        let (left, right) = (pos.x - half + EPS, pos.x + half - EPS);
        let mut grounded = false;
        // Platform decks are one-way: they catch you if your feet were on or above one.
        let deck = decks
            .iter()
            .filter(|d| prev_feet <= d.old_top + EPS && pos.y >= d.top && left < d.right && right > d.left)
            .map(|d| d.top)
            .fold(None, |m: Option<f32>, t| Some(m.map_or(t, |m: f32| m.min(t))));
        if vel.y > 0.0 {
            let row = (pos.y - EPS).floor() as i32;
            // One-way blocks catch you only if your feet were above them.
            let lands = row_hits(world, row, left, right) || (prev_feet <= row as f32 + EPS && floor_hits(world, row, left, right));
            if lands {
                pos.y = row as f32;
                vel.y = 0.0;
                grounded = true;
                // Springs: landing launches you.
                let h = floor_blocks(world, row, left, right).map(|b| b.bounce).fold(0.0, f32::max);
                if h > 0.0 {
                    vel.y = -(2.0 * stage.gravity * gs.max(0.01) * h).sqrt();
                    grounded = false;
                }
            }
        } else if vel.y < 0.0 {
            let row = (pos.y - size.y + EPS).floor() as i32;
            if row_hits(world, row, left, right) {
                // Corner correction: clipping a ceiling's edge by a sliver slides you
                // past it instead of killing the jump.
                match corner_nudge(world, pos, size) {
                    Some(x) => pos.x = x,
                    None => {
                        pos.y = (row + 1) as f32 + size.y;
                        vel.y = 0.0;
                        // Hit from below: the block nearest the head's centre reacts.
                        let col = pos.x.floor() as i32;
                        let col = if world.solid_cell(col, row) { col } else { (left.floor() as i32..=right.floor() as i32).find(|&c| world.solid_cell(c, row)).unwrap_or(col) };
                        bumps.push((i, col, row));
                    }
                }
            }
        }
        if let Some(top) = deck {
            if vel.y >= 0.0 && pos.y >= top {
                pos.y = top;
                vel.y = 0.0;
                grounded = true;
            }
        }
        if !grounded && vel.y >= 0.0 {
            let row = (pos.y + EPS).floor() as i32;
            grounded = row_hits(world, row, left, right)
                || (pos.y <= row as f32 + EPS && floor_hits(world, row, left, right))
                || decks.iter().any(|d| (pos.y - d.top).abs() <= EPS && left < d.right && right > d.left);
        }

        let e = &mut world.entities[i];
        e.set("position", Value::Vec2(pos));
        e.set("velocity", Value::Vec2(vel));
        e.set("grounded", Value::Bool(grounded));
        e.grounded = grounded;
        e.air_time = if grounded { 0.0 } else { e.air_time + DT };
        if vel.x < -0.05 { e.face_left = true; } else if vel.x > 0.05 { e.face_left = false; }
        if let Some(Value::Text(f)) = e.get("facing") { e.face_left = f == "Left"; }

        if pos.y > stage.bounds.y + 6.0 {
            emitted.push(Event::new("OutOfBounds", Some(i), None));
        }
    }
    for (body, cx, cy) in bumps { bump(world, body, cx, cy, emitted); }
}

/// The player hit a block from below: it sends `Bumped`, then pops a drop,
/// breaks, or turns into its `becomes` block (ENGINE.md, "Blocks").
fn bump(world: &mut World, body: EntityId, cx: i32, cy: i32, emitted: &mut Vec<Event>) {
    if world.entities[body].text("team") != "Player" { return; }
    let Some(hit) = world.cell(cx, cy) else { return };
    let (map, local, name, breakable, becomes) = (hit.map, hit.local, hit.block.name.clone(), hit.block.breakable, hit.block.becomes);
    let data = |ev: Event| ev.with("x", Value::Num(cx as f32)).with("y", Value::Num(cy as f32)).with("block", Value::Text(name.clone()));
    let ev = data(Event::new("Bumped", Some(body), Some(map)));
    emitted.push(ev.clone());
    world.pending.push(ev);

    let tiles = world.entities[map].tiles.as_mut().expect("bumped a tilemap");
    let had_drops = tiles.drops.get(&local).is_some_and(|d| !d.is_empty());
    let popped = tiles.drops.get_mut(&local).and_then(|d| if d.is_empty() { None } else { Some(d.remove(0)) });
    let left = tiles.drops.get(&local).map_or(0, Vec::len);
    if had_drops {
        if left == 0 && becomes > 0 { tiles.set(local.0, local.1, becomes); }
    } else if breakable {
        tiles.set(local.0, local.1, 0);
        let ev = data(Event::new("Broken", Some(body), Some(map)));
        emitted.push(ev.clone());
        world.pending.push(ev);
    } else if becomes > 0 {
        tiles.set(local.0, local.1, becomes);
    }
    if let Some(id) = popped {
        // The drop appears on top of the block.
        let e = &mut world.entities[id];
        e.set("visible", Value::Bool(true));
        e.set("position", Value::Vec2(Vec2::new(cx as f32 + 0.5, cy as f32)));
        e.spawn = e.position();
    }
}

/// Blocks a body standing on `row` across `left..right` rests on.
fn floor_blocks<'a>(world: &'a World, row: i32, left: f32, right: f32) -> impl Iterator<Item = &'a BlockDef> + 'a {
    (left.floor() as i32..=right.floor() as i32).filter_map(move |c| world.cell(c, row).filter(|_| world.floor_cell(c, row)).map(|h| h.block))
}

fn floor_hits(world: &World, row: i32, left: f32, right: f32) -> bool {
    (left.floor() as i32..=right.floor() as i32).any(|col| world.floor_cell(col, row))
}

/// Max horizontal slide (tiles) when a jump clips a ceiling corner.
const CORNER_NUDGE: f32 = 0.3;

fn box_free(world: &World, pos: Vec2, size: Vec2) -> bool {
    let (l, r, t, b) = (pos.x - size.x / 2.0 + EPS, pos.x + size.x / 2.0 - EPS, pos.y - size.y + EPS, pos.y - EPS);
    !(t.floor() as i32..=b.floor() as i32).any(|row| row_hits(world, row, l, r))
}

fn corner_nudge(world: &World, pos: Vec2, size: Vec2) -> Option<f32> {
    let mut d = 0.05;
    while d <= CORNER_NUDGE + EPS {
        for x in [pos.x - d, pos.x + d] {
            if box_free(world, Vec2::new(x, pos.y), size) { return Some(x); }
        }
        d += 0.05;
    }
    None
}

fn column_hits(world: &World, col: i32, top: f32, bottom: f32) -> bool {
    (top.floor() as i32..=bottom.floor() as i32).any(|row| world.solid_cell(col, row))
}

fn row_hits(world: &World, row: i32, left: f32, right: f32) -> bool {
    (left.floor() as i32..=right.floor() as i32).any(|col| world.solid_cell(col, row))
}

fn touches(world: &World) -> Vec<(EntityId, EntityId)> {
    let boxes: Vec<(EntityId, (Vec2, Vec2))> = world
        .entities
        .iter()
        .filter(|e| !e.hidden() && e.size() != Vec2::ZERO)
        .map(|e| (e.id, e.rect()))
        .collect();
    let mut out = Vec::new();
    for (i, (a, ra)) in boxes.iter().enumerate() {
        for (b, rb) in boxes.iter().skip(i + 1) {
            let overlap = ra.0.x < rb.1.x && ra.1.x > rb.0.x && ra.0.y < rb.1.y && ra.1.y > rb.0.y;
            if overlap {
                out.push((*a, *b));
                out.push((*b, *a));
            }
        }
    }
    out
}
