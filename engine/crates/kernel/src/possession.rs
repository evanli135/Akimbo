//! Possessions (ENGINE.md, "Possessions"): things a player picks up and carries.
//!
//! Like combat, they're configured entirely by fields and run by the kernel, so
//! they need no behavior and no agent (and they may change their holder, which a
//! behavior never can).
//!
//! A Possession lying in the world (no `owner`) is picked up when a visible Player
//! overlaps its `pickup_radius`: it gets `owner` = the player, hides, and emits
//! `PickedUp` (source: the player, target: it). One placed with an `owner` already
//! set starts the stage held. Then, by class:
//!
//! * **Item** (Key, Potion, …): carried. With an Inventory under the player it takes a
//!   slot, stacking up to `stack`; with no free slot it stays in the world and the
//!   inventory emits `InventoryFull`. Emits `ItemAdded` (`item`, `slot`). An inventory
//!   with `drop_on_death` drops its items where its holder died.
//! * **Potion**: drunk as soon as its holder is hurt: `heals` health, never above what
//!   they started the stage with. Emits `Used` and `ItemRemoved`.
//! * **Key**: opens a lock block whose `lock` matches its `opens` when its holder
//!   touches the block; a `consumed` key is spent (`Used`, `ItemRemoved`).
//! * **PowerUp**: `effect` on the holder for `duration` seconds (0 = the rest of the
//!   stage). Speed, Jump and Grow multiply `max_speed`, `jump_height` and `size` by
//!   `strength`; Invincible ignores damage; Double Jump allows one more jump in the
//!   air. Emits `PoweredUp`, then `PowerEnded` when it wears off and what it changed
//!   is put back. Grabbing the same effect again restarts the clock.
//! * **Weapon**: equipped, replacing the one held before. Swing and Thrust set the
//!   holder's `attack_damage`, `attack_range` and `attack_cooldown` (combat.rs does the
//!   hitting); Shoot fires a `projectile` on `attack`, spending one `ammo` (-1 =
//!   unlimited). Emits `Attacked` (source: the weapon, target: its holder).

use crate::api::DT;
use crate::input::InputState;
use crate::math::Vec2;
use crate::world::*;

/// Kernel state for possessions, kept across ticks.
#[derive(Clone, Debug, Default)]
pub struct Possessions {
    /// Possessions already handed to their owner (picked up, or held from the start).
    held: Vec<EntityId>,
    powers: Vec<Power>,
    /// Projectiles in flight: (entity, weapon, seconds left, bodies hit).
    shots: Vec<(EntityId, EntityId, f32, u32)>,
    /// Seconds until each Shoot weapon can fire again.
    reload: Vec<(EntityId, f32)>,
    /// A player's attack fields before a weapon changed them.
    bare: Vec<(EntityId, [f32; 3])>,
    /// (item, inventory) pairs already told they don't fit, until the player steps off.
    full: Vec<(EntityId, EntityId)>,
}

#[derive(Clone, Debug)]
struct Power {
    body: EntityId,
    item: EntityId,
    effect: String,
    left: f32,
    /// The field it changed and its value before.
    saved: Option<(&'static str, Value)>,
    air_jump: bool,
}

fn owner_of(e: &Entity) -> Option<EntityId> {
    match e.fields.get("owner") {
        Some(Value::Ref(Some(id))) => Some(*id),
        _ => None,
    }
}

fn push(world: &mut World, emitted: &mut Vec<Event>, ev: Event) {
    emitted.push(ev.clone());
    world.pending.push(ev);
}

fn overlaps(a: (Vec2, Vec2), b: (Vec2, Vec2)) -> bool {
    a.0.x < b.1.x && a.1.x > b.0.x && a.0.y < b.1.y && a.1.y > b.0.y
}

/// The class an item stacks by (its own, most derived).
fn class_of(e: &Entity) -> &str {
    e.chain.first().map(String::as_str).unwrap_or("Item")
}

pub(crate) fn resolve(world: &mut World, input: &InputState, from: usize, emitted: &mut Vec<Event>) {
    let mut st = std::mem::take(&mut world.possessions);
    drop_on_death(world, &mut st, from, emitted);
    pick_up(world, &mut st, emitted);
    potions(world, &mut st, emitted);
    keys(world, &mut st, emitted);
    powers(world, &mut st, input, emitted);
    weapons(world, &mut st, input, from, emitted);
    world.possessions = st;
}

// ── Picking up ───────────────────────────────────────────────────────────────

fn pick_up(world: &mut World, st: &mut Possessions, emitted: &mut Vec<Event>) {
    let players: Vec<EntityId> = world.entities.iter().filter(|e| e.is("Player") && e.is("Body") && !e.hidden()).map(|e| e.id).collect();
    let candidates: Vec<EntityId> = world
        .entities
        .iter()
        .filter(|e| e.is("Possession") && !e.is("Inventory") && !st.held.contains(&e.id) && !e.boolean("spent"))
        .map(|e| e.id)
        .collect();
    let mut still_full = Vec::new();
    for id in candidates {
        let item = &world.entities[id];
        // Held from the start (an `owner` set in the editor), or touched by a player now.
        let taker = match owner_of(item) {
            Some(o) => Some(o),
            None if item.hidden() => None,
            None => players.iter().copied().find(|&p| overlaps(world.entities[p].rect(), item.rect())),
        };
        let Some(body) = taker else { continue };
        if world.entities[id].is("Item") {
            if let Some((inv, slot)) = slot_for(world, st, body, id) {
                if slot.is_none() {
                    still_full.push((id, inv));
                    if !st.full.contains(&(id, inv)) { push(world, emitted, Event::new("InventoryFull", Some(inv), Some(id))); }
                    continue;
                }
            }
        }
        take(world, st, body, id, emitted);
    }
    st.full = still_full;
}

/// A body with an Inventory set to `drop_on_death` died this tick: its items fall where it was.
fn drop_on_death(world: &mut World, st: &mut Possessions, from: usize, emitted: &[Event]) {
    let died: Vec<EntityId> = emitted[from..].iter().filter(|ev| ev.name == "Died").filter_map(|ev| ev.source).collect();
    for body in died {
        let Some(inv) = inventory_of(world, body) else { continue };
        if !world.entities[inv].boolean("drop_on_death") { continue; }
        let at = world.entities[body].position();
        for (n, item) in held_by(world, st, body, "Item").into_iter().enumerate() {
            st.held.retain(|&h| h != item);
            let e = &mut world.entities[item];
            e.set("owner", Value::Ref(None));
            e.set("visible", Value::Bool(true));
            e.set("position", Value::Vec2(Vec2::new(at.x + (n as f32 - 0.5) * 0.6, at.y)));
        }
    }
}

/// The inventory under a body: a child of it, or one it owns.
fn inventory_of(world: &World, body: EntityId) -> Option<EntityId> {
    world.entities.iter().find(|e| e.is("Inventory") && (e.parent == Some(body) || owner_of(e) == Some(body))).map(|e| e.id)
}

/// Where an item would go in the body's inventory: Some((inventory, slot)), with slot None
/// when it's full. None when the body has no inventory (it just carries things).
fn slot_for(world: &World, st: &Possessions, body: EntityId, item: EntityId) -> Option<(EntityId, Option<usize>)> {
    let inv = inventory_of(world, body)?;
    let slots = world.entities[inv].num_or("slots", 8.0).max(1.0) as usize;
    let class = class_of(&world.entities[item]).to_string();
    // Items held, grouped by class in the order they were picked up: each group fills ceil(n / stack) slots.
    let mut groups: Vec<(String, usize, usize)> = Vec::new();
    for &h in &st.held {
        let e = &world.entities[h];
        if !e.is("Item") || owner_of(e) != Some(body) || e.boolean("spent") { continue; }
        let stack = e.num_or("stack", 1.0).max(1.0) as usize;
        match groups.iter_mut().find(|g| g.0 == class_of(e)) {
            Some(g) => g.1 += 1,
            None => groups.push((class_of(e).to_string(), 1, stack)),
        }
    }
    let used: usize = groups.iter().map(|g| g.1.div_ceil(g.2)).sum();
    let mut slot = 0;
    for g in &groups {
        if g.0 == class {
            // Room on top of an existing stack?
            if g.1 % g.2 != 0 { return Some((inv, Some(slot + g.1 / g.2))); }
            break;
        }
        slot += g.1.div_ceil(g.2);
    }
    Some((inv, (used < slots).then_some(used)))
}

fn take(world: &mut World, st: &mut Possessions, body: EntityId, id: EntityId, emitted: &mut Vec<Event>) {
    let slot = if world.entities[id].is("Item") { slot_for(world, st, body, id).and_then(|s| s.1.map(|n| (s.0, n))) } else { None };
    st.held.push(id);
    let e = &mut world.entities[id];
    e.set("owner", Value::Ref(Some(body)));
    e.set("visible", Value::Bool(false));
    let name = class_of(e).to_string();
    push(world, emitted, Event::new("PickedUp", Some(body), Some(id)));
    if world.entities[id].is("Item") {
        let (inv, n) = slot.map_or((None, 0), |(i, n)| (Some(i), n));
        let ev = Event::new("ItemAdded", inv.or(Some(body)), Some(id)).with("item", Value::Text(name)).with("slot", Value::Num(n as f32));
        push(world, emitted, ev);
    }
    if world.entities[id].is("PowerUp") { start_power(world, st, body, id, emitted); }
    if world.entities[id].is("Weapon") { equip(world, st, body, id); }
}

/// An item is used up: it leaves its holder for good.
fn spend(world: &mut World, st: &mut Possessions, id: EntityId, emitted: &mut Vec<Event>) {
    let body = owner_of(&world.entities[id]);
    let name = class_of(&world.entities[id]).to_string();
    st.held.retain(|&h| h != id);
    let e = &mut world.entities[id];
    e.set("spent", Value::Bool(true));
    e.set("visible", Value::Bool(false));
    let inv = body.and_then(|b| inventory_of(world, b));
    let ev = Event::new("ItemRemoved", inv.or(body), Some(id)).with("item", Value::Text(name)).with("slot", Value::Num(0.0));
    push(world, emitted, ev);
}

fn held_by(world: &World, st: &Possessions, body: EntityId, class: &str) -> Vec<EntityId> {
    st.held.iter().copied().filter(|&h| world.entities[h].is(class) && owner_of(&world.entities[h]) == Some(body) && !world.entities[h].boolean("spent")).collect()
}

// ── Potions ──────────────────────────────────────────────────────────────────

fn potions(world: &mut World, st: &mut Possessions, emitted: &mut Vec<Event>) {
    let bodies: Vec<EntityId> = st.held.iter().filter_map(|&h| world.entities[h].is("Potion").then(|| owner_of(&world.entities[h])).flatten()).collect();
    for body in bodies {
        let b = &world.entities[body];
        if b.hidden() { continue; }
        let (health, max) = (b.num_or("health", 1.0), b.spawn_health);
        if health >= max || health <= 0.0 { continue; }
        let Some(&potion) = held_by(world, st, body, "Potion").first() else { continue };
        let heals = world.entities[potion].num_or("heals", 1.0).max(0.0);
        world.entities[body].set("health", Value::Num((health + heals).min(max)));
        push(world, emitted, Event::new("Used", Some(potion), Some(body)));
        spend(world, st, potion, emitted);
    }
}

// ── Keys and locks ───────────────────────────────────────────────────────────

fn keys(world: &mut World, st: &mut Possessions, emitted: &mut Vec<Event>) {
    let holders: Vec<EntityId> = st.held.iter().filter_map(|&h| world.entities[h].is("Key").then(|| owner_of(&world.entities[h])).flatten()).collect();
    for body in holders {
        if world.entities[body].hidden() { continue; }
        // Cells the body is touching: its box grown a little on every side.
        let (lo, hi) = world.entities[body].rect();
        let pad = 0.1;
        let mut opened = None;
        'cells: for cy in (lo.y - pad).floor() as i32..=(hi.y + pad - 0.001).floor() as i32 {
            for cx in (lo.x - pad).floor() as i32..=(hi.x + pad - 0.001).floor() as i32 {
                let Some(hit) = world.cell(cx, cy) else { continue };
                if hit.block.lock.is_empty() { continue; }
                let lock = hit.block.lock.clone();
                let key = held_by(world, st, body, "Key").into_iter().find(|&k| world.entities[k].text("opens") == lock);
                if let Some(k) = key {
                    opened = Some((hit.map, hit.local, hit.block.becomes, k, cx, cy, hit.block.name.clone()));
                    break 'cells;
                }
            }
        }
        let Some((map, local, becomes, key, cx, cy, name)) = opened else { continue };
        world.entities[map].tiles.as_mut().expect("a lock is a tile").set(local.0, local.1, becomes);
        let ev = Event::new("Unlocked", Some(body), Some(map)).with("x", Value::Num(cx as f32)).with("y", Value::Num(cy as f32)).with("block", Value::Text(name));
        push(world, emitted, ev);
        push(world, emitted, Event::new("Used", Some(key), Some(body)));
        if world.entities[key].boolean("consumed") || world.entities[key].get("consumed").is_none() { spend(world, st, key, emitted); }
    }
}

// ── Power-ups ────────────────────────────────────────────────────────────────

fn start_power(world: &mut World, st: &mut Possessions, body: EntityId, item: EntityId, emitted: &mut Vec<Event>) {
    let (effect, strength, duration) = {
        let e = &world.entities[item];
        (e.text("effect"), e.num_or("strength", 1.5), e.num_or("duration", 8.0))
    };
    let effect = if effect.is_empty() { "Speed".to_string() } else { effect };
    let left = if duration <= 0.0 { f32::INFINITY } else { duration };
    push(world, emitted, Event::new("PoweredUp", Some(item), Some(body)).with("effect", Value::Text(effect.clone())));
    // The same effect again: the clock restarts, nothing stacks.
    if let Some(p) = st.powers.iter_mut().find(|p| p.body == body && p.effect == effect) {
        p.left = left;
        let old = std::mem::replace(&mut p.item, item);
        world.entities[old].set("spent", Value::Bool(true));
        return;
    }
    let b = &mut world.entities[body];
    let saved = match effect.as_str() {
        "Speed" => scale(b, "max_speed", 8.0, strength),
        "Jump" => scale(b, "jump_height", 3.5, strength),
        "Grow" => {
            let before = b.vec2_or("size", Vec2::new(0.8, 1.0));
            b.set("size", Value::Vec2(before * strength.max(0.1)));
            Some(("size", Value::Vec2(before)))
        }
        _ => None,
    };
    st.powers.push(Power { body, item, effect, left, saved, air_jump: false });
}

fn scale(b: &mut Entity, key: &'static str, d: f32, by: f32) -> Option<(&'static str, Value)> {
    let before = b.num_or(key, d);
    b.set(key, Value::Num(before * by));
    Some((key, Value::Num(before)))
}

fn powers(world: &mut World, st: &mut Possessions, input: &InputState, emitted: &mut Vec<Event>) {
    let gravity = world.stage.gravity;
    let mut ended = Vec::new();
    for (i, p) in st.powers.iter_mut().enumerate() {
        p.left -= DT;
        let b = &mut world.entities[p.body];
        match p.effect.as_str() {
            // Silent invincibility, topped up every tick while it lasts.
            "Invincible" => b.grace = b.grace.max(2.0 * DT),
            "Double Jump" => {
                if b.grounded {
                    p.air_jump = true;
                } else if p.air_jump && b.air_time > 0.05 && input.pressed("jump") {
                    p.air_jump = false;
                    let h = b.num_or("jump_height", 3.5).max(0.0);
                    let gs = b.num_or("gravity_scale", 1.0).max(0.01);
                    let mut v = b.vec2("velocity");
                    v.y = -(2.0 * gravity * gs * h).sqrt();
                    b.set("velocity", Value::Vec2(v));
                }
            }
            _ => {}
        }
        if p.left <= 0.0 { ended.push(i); }
    }
    for i in ended.into_iter().rev() {
        let p = st.powers.remove(i);
        if let Some((key, v)) = p.saved { world.entities[p.body].set(key, v); }
        world.entities[p.item].set("spent", Value::Bool(true));
        push(world, emitted, Event::new("PowerEnded", Some(p.item), Some(p.body)).with("effect", Value::Text(p.effect)));
    }
}

// ── Weapons ──────────────────────────────────────────────────────────────────

fn equip(world: &mut World, st: &mut Possessions, body: EntityId, weapon: EntityId) {
    // One weapon at a time: the old one is put away for good.
    for old in held_by(world, st, body, "Weapon") {
        if old != weapon {
            world.entities[old].set("spent", Value::Bool(true));
            st.held.retain(|&h| h != old);
        }
    }
    let b = &world.entities[body];
    if !st.bare.iter().any(|x| x.0 == body) {
        st.bare.push((body, [b.num("attack_damage"), b.num_or("attack_range", 1.2), b.num_or("attack_cooldown", 0.35)]));
    }
    let w = &world.entities[weapon];
    let (attack, damage, range, cooldown) = (w.text("attack"), w.num_or("damage", 1.0), w.num_or("range", 1.2), w.num_or("cooldown", 0.35));
    let b = &mut world.entities[body];
    if attack == "Shoot" {
        // Shooting replaces the melee swing.
        b.set("attack_damage", Value::Num(0.0));
    } else {
        b.set("attack_damage", Value::Num(damage));
        b.set("attack_range", Value::Num(range));
        b.set("attack_cooldown", Value::Num(cooldown));
    }
}

fn weapons(world: &mut World, st: &mut Possessions, input: &InputState, from: usize, emitted: &mut Vec<Event>) {
    for r in &mut st.reload { r.1 = (r.1 - DT).max(0.0); }
    let held: Vec<EntityId> = st.held.iter().copied().filter(|&h| world.entities[h].is("Weapon") && !world.entities[h].boolean("spent")).collect();
    for weapon in held {
        let Some(body) = owner_of(&world.entities[weapon]) else { continue };
        if world.entities[body].hidden() { continue; }
        if world.entities[weapon].text("attack") == "Shoot" {
            if input.pressed("attack") { shoot(world, st, body, weapon, emitted); }
        } else if world.entities[body].attack_flash >= crate::combat::ATTACK_FLASH - DT / 2.0 {
            // combat.rs swung this tick.
            push(world, emitted, Event::new("Attacked", Some(weapon), Some(body)));
        }
    }

    // Arrows in flight: straight on until they hit a wall, run out of time, or hit enough bodies.
    let hits: Vec<EntityId> = emitted[from..].iter().filter(|ev| ev.name == "Hit").filter_map(|ev| ev.source).collect();
    let mut keep = Vec::new();
    for (id, weapon, left, mut hit) in std::mem::take(&mut st.shots) {
        let e = &world.entities[id];
        hit += hits.iter().filter(|&&s| s == id).count() as u32;
        let stopped = e.vec2("velocity").x.abs() < 0.01;
        if e.hidden() || left - DT <= 0.0 || stopped || hit > e.num_or("pierce", 0.0) as u32 {
            world.entities[id].set("visible", Value::Bool(false));
            continue;
        }
        let e = &mut world.entities[id];
        let speed = e.num_or("speed", 12.0);
        let mut v = e.vec2("velocity");
        v.x = if e.face_left { -speed } else { speed };
        v.y = 0.0;
        e.set("velocity", Value::Vec2(v));
        keep.push((id, weapon, left - DT, hit));
    }
    st.shots = keep;
}

fn shoot(world: &mut World, st: &mut Possessions, body: EntityId, weapon: EntityId, emitted: &mut Vec<Event>) {
    if st.reload.iter().any(|r| r.0 == weapon && r.1 > 0.0) { return; }
    let ammo = world.entities[weapon].num_or("ammo", -1.0);
    if ammo == 0.0 { return; }
    // The editor gives each Shoot weapon a pool of hidden projectiles: `<weapon id>:shot:<n>`.
    let prefix = format!("{}:shot:", world.entities[weapon].ext_id);
    let flying: Vec<EntityId> = st.shots.iter().map(|s| s.0).collect();
    let Some(arrow) = world.entities.iter().find(|e| e.ext_id.starts_with(&prefix) && e.hidden() && !flying.contains(&e.id)).map(|e| e.id) else { return };
    let (pos, size, left, team) = {
        let b = &world.entities[body];
        (b.position(), b.size(), b.face_left, b.text("team"))
    };
    let (damage, cooldown) = (world.entities[weapon].num_or("damage", 1.0), world.entities[weapon].num_or("cooldown", 0.6));
    let a = &mut world.entities[arrow];
    let dir = if left { -1.0 } else { 1.0 };
    let speed = a.num_or("speed", 12.0);
    let lifetime = a.num_or("lifetime", 2.0).max(DT);
    let asize = a.size();
    a.set("position", Value::Vec2(Vec2::new(pos.x + dir * (size.x / 2.0 + asize.x / 2.0 + 0.05), pos.y - size.y * 0.45)));
    a.set("velocity", Value::Vec2(Vec2::new(dir * speed, 0.0)));
    a.set("visible", Value::Bool(true));
    a.set("health", Value::Num(1.0));
    a.set("team", Value::Text(if team.is_empty() { "Player".into() } else { team }));
    a.set("contact_damage", Value::Num(damage));
    a.set("gravity_scale", Value::Num(0.0));
    a.face_left = left;
    a.spawn = a.position();
    st.shots.push((arrow, weapon, lifetime, 0));
    match st.reload.iter_mut().find(|r| r.0 == weapon) {
        Some(r) => r.1 = cooldown,
        None => st.reload.push((weapon, cooldown)),
    }
    if ammo > 0.0 { world.entities[weapon].set("ammo", Value::Num(ammo - 1.0)); }
    push(world, emitted, Event::new("Attacked", Some(weapon), Some(body)));
}
