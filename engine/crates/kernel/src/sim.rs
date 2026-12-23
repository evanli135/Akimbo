//! The fixed 60 Hz tick: input → `on` checkpoints → behaviors → apply (rules) →
//! physics → animation → touches → combat → possessions → game → limits → checkpoints.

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
    list_edits: Vec<(String, crate::api::ListEdit)>,
    emits: Vec<crate::api::Emit>,
    spawns: Vec<crate::api::Spawn>,
    despawn: bool,
    faults: Vec<String>,
}

const MAX_FAULTS: usize = 64;
/// Events held through frozen ticks, at most.
const MAX_HELD_EVENTS: usize = 1024;

/// Advance the world by one tick. Events emitted this tick are appended to `emitted`.
pub fn tick(world: &mut World, input: &mut InputState, view: Vec2, emitted: &mut Vec<Event>) {
    let from = emitted.len();
    input.update(&world.bindings);
    let mut events = std::mem::take(&mut world.pending);
    events.extend(input.events().into_iter().map(|name| Event::new(name, None, None)));

    // Game `time_scale`: 1 runs the world every tick, 0.5 every other tick, 0 pauses it.
    // A frozen tick runs only behaviors that keep running while paused (dialogue, menus).
    let scale = world.entities.iter().find(|e| e.is("Game")).map_or(1.0, |g| g.num_or("time_scale", 1.0)).clamp(0.0, 1.0);
    world.time_debt += scale;
    let live = world.time_debt >= 1.0 - 1e-4;
    if live { world.time_debt = (world.time_debt - 1.0).max(0.0); }
    // Behaviors that wait while frozen get what they missed: events held from frozen ticks,
    // then this tick's. Unpausable ones already saw the held ones, so they get only this tick's.
    let held = if live { std::mem::take(&mut world.held_events) } else { Vec::new() };
    let waited: Vec<Event> = held.into_iter().chain(events.iter().cloned()).collect();
    if !live { input.latch(); }

    for e in &mut world.entities {
        for (bi, c) in e.cooldowns.iter_mut().enumerate() {
            if live || e.behaviors[bi].unpausable { *c = (*c - DT).max(0.0); }
        }
        // Ice: physics scales this tick's change in x velocity by the traction underfoot.
        if live && e.is("Body") { e.last_vx = e.vec2("velocity").x; }
    }

    // ── 0. `when <Event> fires` checkpoints see the state the event arrives in ──
    checkpoints(world, |e, _, c| match &c.when {
        CheckWhen::On(name) => events.iter().any(|ev| &ev.name == name && ev.target.map_or(true, |t| t == e.id)),
        _ => false,
    });

    // ── 1. Behaviors: pure functions of the same snapshot ──
    let mut proposals = Vec::new();
    // (entity, behavior) of every run this tick, for `World::ran`.
    let mut fired: Vec<(EntityId, usize)> = Vec::new();
    {
        let w = &*world;
        for e in &w.entities {
            // Hidden-but-present entities keep running (they may show themselves again).
            if e.asleep() { continue; }
            for (bi, spec) in e.behaviors.iter().enumerate() {
                if !live && !spec.unpausable { continue; }
                if e.cooldowns[bi] > 0.0 { continue; }
                if spec.limit.is_some_and(|n| e.runs[bi] >= n) { continue; }
                // Resolved at load (check.rs): None = unshipped, stale or failed its checks.
                let Some(f) = e.slots[bi] else { continue };
                // The trigger condition, if any, is a rule: the kernel decides, not the code.
                let holds = |ev: Option<&Event>, o: Option<&Entity>| match spec.when.as_ref().map(|b| b.expr.as_ref()) {
                    None => true,
                    Some(Some(x)) => matches!(expr::eval_when(x, w, e, ev, o), Ok(true)),
                    Some(None) => false,
                };
                let mut matched: Vec<&Event> = Vec::new();
                let mut others: Vec<EntityId> = Vec::new();
                let fire = match &spec.trigger {
                    Trigger::Tick => holds(None, None),
                    // Once, the first tick it can run: at the start of the stage, after its start
                    // delay or a pause, when it's spawned, or when a wrap brings it.
                    Trigger::Enter => e.runs[bi] == 0 && holds(None, None),
                    Trigger::Every(s) => e.timers[bi] + DT >= *s && holds(None, None),
                    // Every matching event this tick reaches the run (`ctx.events()`), not just the first.
                    Trigger::Event(name) => {
                        let pool = if spec.unpausable { &events } else { &waited };
                        matched = pool.iter().filter(|ev| &ev.name == name && ev.target.map_or(true, |t| t == e.id) && holds(Some(ev), None)).collect();
                        !matched.is_empty()
                    }
                    Trigger::Touch(class) => {
                        others = w.touches.iter().filter(|(a, b)| *a == e.id && w.entities[*b].is(class) && holds(None, Some(&w.entities[*b]))).map(|p| p.1).collect();
                        !others.is_empty()
                    }
                };
                let event = matched.first().copied();
                let other = others.first().copied();
                if !fire { continue; }
                fired.push((e.id, bi));
                let ops = Cell::new(0u32);
                let ctx = Ctx { world: w, me: e.id, spec, input, other, view, faults: RefCell::new(Vec::new()), ops: &ops, event, events: matched, others };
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
                let sources: Vec<EntityId> = ctx.events.iter().filter_map(|ev| ev.source).collect();
                let emits = route(w, e, spec, &sources, &ctx.others, std::mem::take(&mut out.emits), &mut faults);
                // What lands must be a value of the field's type, and a field a rule bounds is a number.
                for (path, v) in &out.writes {
                    if let Some(old) = e.get(path) {
                        if std::mem::discriminant(&old) != std::mem::discriminant(v) {
                            faults.push(format!("wrote `{path}` as {}, but it's {}", kind_name(v), kind_name(&old)));
                            continue;
                        }
                    }
                    let bounded = spec.clamps.iter().map(|c| &c.field).chain(spec.rates.iter().map(|r| &r.field)).any(|f| f == path);
                    if bounded && !matches!(v, Value::Num(_)) {
                        faults.push(format!("wrote `{path}` as {}, but a rule keeps it a number", kind_name(v)));
                    }
                }
                if let Some(budget) = spec.budget {
                    if ops.get() > budget {
                        faults.push(format!("used {} operations this run; its budget is {budget} (`uses at most {budget} operations each run`)", ops.get()));
                    }
                }
                proposals.push(Proposal { entity: e.id, behavior: bi, writes: out.writes, list_edits: out.list_edits, emits, spawns: out.spawns, despawn: out.despawn, faults });
            }
        }
    }
    for (id, bi) in fired {
        let key = &world.entities[id].behaviors[bi].key;
        match world.ran.get_mut(key) {
            Some(n) => *n += 1,
            None => { world.ran.insert(key.clone(), 1); }
        }
    }

    // Frozen tick: hold what the waiting behaviors missed (every-tick `held` input events
    // excepted; they'd only pile up). Live tick: they've now seen it all.
    if live {
        input.clear_latch();
    } else {
        world.held_events.extend(events.into_iter().filter(|ev| !ev.name.ends_with(".held")));
        // A long pause keeps only the latest (a menu open for minutes mustn't pile up).
        let over = world.held_events.len().saturating_sub(MAX_HELD_EVENTS);
        if over > 0 { world.held_events.drain(..over); }
    }

    // Timers for `every` triggers.
    for e in &mut world.entities {
        for (bi, spec) in e.behaviors.iter().enumerate() {
            if let Trigger::Every(s) = spec.trigger {
                if !live && !spec.unpausable { continue; }
                e.timers[bi] += DT;
                if e.timers[bi] >= s { e.timers[bi] -= s; }
            }
        }
    }

    // ── 2. Apply, enforcing the contract's rules ──
    let mut applied: Vec<(EntityId, usize)> = Vec::new();
    world.remembered.clear();
    for p in proposals {
        if !p.faults.is_empty() {
            let key = world.entities[p.entity].behaviors[p.behavior].key.clone();
            for message in p.faults {
                push_fault(world, Fault { kind: "scope", entity: p.entity, behavior: key.clone(), message, tick: world.tick });
            }
            continue; // the whole delta is dropped; the fault stays local
        }
        // A run that changed nothing (it looked, and returned) isn't a run for the timing rules:
        // it starts no cooldown, doesn't count toward `runs at most`, and isn't judged by
        // `after running` checkpoints. So a chest that ignores far-away presses can still open once.
        let acted = !p.writes.is_empty() || !p.list_edits.is_empty() || !p.emits.is_empty() || !p.spawns.is_empty() || p.despawn;
        if !acted { continue; }
        let spec = world.entities[p.entity].behaviors[p.behavior].clone();
        // `always` checkpoints guard the delta: one that holds now must still hold after it lands.
        let guards: Vec<usize> = spec.checks.iter().enumerate().filter(|(_, c)| c.when == CheckWhen::Always).map(|(i, _)| i).collect();
        let holds = |world: &World, ci: usize| matches!(expr::eval_bool(&spec.checks[ci].expr, world, &world.entities[p.entity]), Ok(true));
        let guarded: Vec<usize> = guards.into_iter().filter(|&ci| holds(world, ci)).collect();
        let saved = (!guarded.is_empty()).then(|| world.entities[p.entity].clone());
        // `remember` rules: the values just before this run lands, for its `after running` checkpoints.
        if !spec.remembers.is_empty() {
            let e = &world.entities[p.entity];
            let noted: Vec<(String, expr::V)> = spec
                .remembers
                .iter()
                .filter_map(|(name, b)| Some((name.clone(), expr::eval_value(b.expr.as_ref()?, world, e).ok()?)))
                .collect();
            world.remembered.insert((p.entity, p.behavior), noted);
        }
        // Rate rules compare against the value before this run's writes.
        let before: Vec<Option<Value>> = spec.rates.iter().map(|r| world.entities[p.entity].get(&r.field)).collect();
        let ent = &mut world.entities[p.entity];
        for (path, v) in p.writes {
            ent.set(&path, v);
        }
        let mut edit_faults = Vec::new();
        for (path, edit) in p.list_edits {
            if let Err(why) = ent.edit_list(&path, edit) { edit_faults.push(why); }
        }
        for message in edit_faults {
            report(world, Fault { kind: "scope", entity: p.entity, behavior: spec.key.clone(), message, tick: world.tick });
        }
        // Bounds are checked at load (check.rs), so an unevaluable bound never gets here.
        let eval = |world: &World, b: &Bound| {
            let e = &world.entities[p.entity];
            b.expr.as_ref().and_then(|x| expr::eval_num(x, world, e).ok())
        };
        // `changes x by at most A per second`: within A × the seconds since this behavior last ran.
        let since = (world.tick - world.entities[p.entity].last_run[p.behavior]).max(1) as f32 * DT;
        for (r, old) in spec.rates.iter().zip(before) {
            let (Some(a), Some(Value::Num(old))) = (eval(world, &r.amount), old) else { continue };
            let step = a.abs() * since;
            let ent = &mut world.entities[p.entity];
            if let Some(Value::Num(v)) = ent.get(&r.field) {
                ent.set(&r.field, Value::Num(clamp(v, old - step, old + step)));
            }
        }
        // Range, Minimum and Maximum: an open side doesn't bound.
        for c in &spec.clamps {
            let side = |b: &Bound, open: f32| if b.is_open() { Some(open) } else { eval(world, b) };
            let (lo, hi) = (side(&c.min, f32::NEG_INFINITY), side(&c.max, f32::INFINITY));
            let ent = &mut world.entities[p.entity];
            if let (Some(lo), Some(hi), Some(Value::Num(v))) = (lo, hi, ent.get(&c.field)) {
                ent.set(&c.field, Value::Num(v.max(lo).min(hi)));
            }
        }
        if let Some(saved) = saved {
            let broke: Vec<String> = guarded.iter().filter(|&&ci| !holds(world, ci)).map(|&ci| spec.checks[ci].text.clone()).collect();
            if !broke.is_empty() {
                // Undo the whole delta: no writes, emits, spawns, cooldown or run count.
                world.entities[p.entity] = saved;
                for text in broke {
                    report(world, Fault { kind: "checkpoint", entity: p.entity, behavior: spec.key.clone(), message: format!("blocked a change that would break: {text}"), tick: world.tick });
                }
                continue;
            }
        }
        // Only accepted proposals schedule end-of-tick postconditions.
        applied.push((p.entity, p.behavior));
        let tick = world.tick;
        let ent = &mut world.entities[p.entity];
        if spec.cooldown > 0.0 { ent.cooldowns[p.behavior] = spec.cooldown; }
        ent.runs[p.behavior] += 1;
        ent.last_run[p.behavior] = tick;
        for (name, target, data) in p.emits {
            let ev = Event { name, source: Some(p.entity), target, data };
            emitted.push(ev.clone());
            world.pending.push(ev);
        }
        for (class, at, set) in p.spawns {
            if let Some(id) = spawn(world, p.entity, &class, at, &set) {
                let ev = Event::new("Spawned", Some(p.entity), Some(id));
                emitted.push(ev.clone());
                world.pending.push(ev);
            }
        }
        if p.despawn {
            let e = &mut world.entities[p.entity];
            e.set("visible", Value::Bool(false));
            e.pooled = true;
        }
    }

    // Field limits hold whatever the behaviors did.
    enforce_limits(world);

    // Wrap and Unwrap requests land on frozen ticks too, like `Change`.
    crate::wrap::requests(world, emitted);

    if !live {
        // Frozen: nothing moves, fights or ages, but requests still land (a menu unpausing
        // the game with `Change time_scale`, a shop spending coins).
        crate::combat::requests(world, emitted);
        // `Damage` waits for the next live tick (combat doesn't run while frozen).
        let damage: Vec<Event> = world.pending.iter().filter(|ev| ev.name == "Damage").cloned().collect();
        world.held_damage.extend(damage);
        let over = world.held_damage.len().saturating_sub(MAX_HELD_EVENTS);
        if over > 0 { world.held_damage.drain(..over); }
        enforce_limits(world);
        checkpoints(world, |e, bi, c| c.when == CheckWhen::After && applied.contains(&(e.id, bi)));
        world.tick += 1;
        return;
    }

    // ── 3. Kernel physics ──
    physics(world, emitted);

    // ── 4. Animation: rules pick clips, then clocks advance ──
    pick_animations(world);
    advance_animation(world, DT);

    // ── 5. Touches (for combat now and touch triggers next tick) ──
    world.touches = touches(world);

    // ── 5b. Built-in combat: stomps, touch damage, attacks, death ──
    crate::combat::resolve(world, input, emitted);
    crate::combat::fell(world, from, emitted);

    // ── 5c. Possessions: pick-ups, potions, keys, power-ups, weapons ──
    crate::possession::resolve(world, input, from, emitted);

    // ── 5d. The Game global: score, coins, lives, time ──
    crate::game::resolve(world, from, emitted);

    // ── 5e. Timed wraps run out ──
    crate::wrap::tick(world, emitted);

    // ── 5f. Field limits, after everything the kernel itself changed (combat, potions, requests) ──
    enforce_limits(world);

    // `after running` checkpoints: at the end of the tick the behavior ran in, so what it
    // asked for (a `Change`, a `Wrap`) has landed, and limits have been applied.
    checkpoints(world, |e, bi, c| c.when == CheckWhen::After && applied.contains(&(e.id, bi)));

    // ── 6. `always` checkpoints, on the finished tick ──
    checkpoints(world, |_, _, c| c.when == CheckWhen::Always);

    world.time += DT;
    world.tick += 1;
}

/// `sends E to R` (ENGINE.md, "Recipients"): an event with declared recipients may only
/// go to them, and one sent to no one in particular goes to all of them. Events
/// without `sends` entries pass through as they were sent.
fn route(w: &World, e: &Entity, spec: &BehaviorSpec, sources: &[EntityId], others: &[EntityId], emits: Vec<crate::api::Emit>, faults: &mut Vec<String>) -> Vec<crate::api::Emit> {
    let mut out = Vec::with_capacity(emits.len());
    for (name, target, data) in emits {
        let to: Vec<&Recipient> = spec.sends.iter().filter(|(n, _)| *n == name).map(|(_, r)| r).collect();
        if to.is_empty() {
            out.push((name, target, data));
            continue;
        }
        let who = |r: &Recipient| -> Vec<EntityId> {
            match r {
                Recipient::Itself => vec![e.id],
                Recipient::Touched => others.to_vec(),
                Recipient::Sender => sources.to_vec(),
                Recipient::Field(f) => match e.get(f) { Some(Value::Ref(Some(id))) => vec![id], _ => Vec::new() },
                Recipient::Class(c) => w.entities.iter().filter(|o| o.is(c) && !o.asleep()).map(|o| o.id).collect(),
            }
        };
        let names = || to.iter().map(|r| r.describe()).collect::<Vec<_>>().join(" or ");
        match target {
            Some(t) if to.iter().any(|r| who(r).contains(&t)) => out.push((name, Some(t), data)),
            Some(t) => faults.push(format!("sent `{name}` to {}, but its contract sends it only to {}", w.entities[t].name, names())),
            None => {
                let mut ids: Vec<EntityId> = to.iter().flat_map(|r| who(r)).collect();
                ids.sort_unstable();
                ids.dedup();
                if ids.is_empty() { faults.push(format!("sent `{name}`, but {} is no one right now", names())); }
                for id in ids { out.push((name.clone(), Some(id), data.clone())); }
            }
        }
    }
    out
}

/// How a value's type reads in a fault message.
fn kind_name(v: &Value) -> &'static str {
    match v {
        Value::Num(_) => "a number",
        Value::Bool(_) => "a boolean",
        Value::Vec2(_) => "a vec2",
        Value::Text(_) => "text",
        Value::Ref(_) => "a reference",
        Value::List(_) => "a list",
    }
}

/// Record a fault that may repeat every tick (a blocked change retried): one that
/// continues from the tick before updates its tick instead of adding another.
fn report(world: &mut World, f: Fault) {
    let tick = world.tick;
    if let Some(old) = world.faults.iter_mut().rev().take(32).find(|o| o.entity == f.entity && o.behavior == f.behavior && o.message == f.message && o.tick + 1 >= tick) {
        old.tick = tick;
        return;
    }
    push_fault(world, f);
}

pub(crate) fn push_fault(world: &mut World, f: Fault) {
    world.faults.push(f);
    let n = world.faults.len();
    if n > MAX_FAULTS { world.faults.drain(0..n - MAX_FAULTS); }
}

/// Keep every number field inside its class's limits (ENGINE.md, "Field limits"). An open
/// side doesn't bound; a limit that can't be evaluated (checked at load) is skipped.
pub(crate) fn enforce_limits(world: &mut World) {
    for id in 0..world.entities.len() {
        if world.entities[id].limits.is_empty() { continue; }
        let mut set = Vec::new();
        {
            let e = &world.entities[id];
            let side = |b: &Bound, open: f32| if b.is_open() { Some(open) } else { b.expr.as_ref().and_then(|x| expr::eval_num(x, world, e).ok()) };
            for c in &e.limits {
                let (Some(lo), Some(hi), Some(Value::Num(v))) = (side(&c.min, f32::NEG_INFINITY), side(&c.max, f32::INFINITY), e.get(&c.field)) else { continue };
                let k = v.max(lo).min(hi);
                if k != v { set.push((c.field.clone(), k)); }
            }
        }
        for (f, v) in set { world.entities[id].set(&f, Value::Num(v)); }
    }
}

/// Evaluate the checkpoints `due` selects, on every visible entity whose behavior is
/// running. Reports are edge-triggered: a checkpoint is reported when it *starts*
/// failing, not on every tick it stays broken.
fn checkpoints(world: &mut World, due: impl Fn(&Entity, usize, &Check) -> bool) {
    let mut results = Vec::new();
    {
        let w = &*world;
        for e in &w.entities {
            // Hidden-but-present entities keep running (they may show themselves again).
            if e.asleep() { continue; }
            for (bi, spec) in e.behaviors.iter().enumerate() {
                if e.slots[bi].is_none() { continue; }
                let locals = w.remembered.get(&(e.id, bi)).map_or(&[][..], Vec::as_slice);
                for (ci, c) in spec.checks.iter().enumerate() {
                    if due(e, bi, c) { results.push((e.id, bi, ci, expr::eval_bool_with(&c.expr, w, e, locals))); }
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

/// Animation rules (ENGINE.md, "Animation"): an entity with rules plays the first clip
/// whose condition holds, evaluated after physics so `grounded` and `velocity` are this tick's.
pub(crate) fn pick_animations(world: &mut World) {
    for id in 0..world.entities.len() {
        let e = &world.entities[id];
        if e.anim_rules.is_empty() || e.asleep() { continue; }
        let pick = e.anim_rules.iter().find(|r| match &r.when {
            None => true,
            Some(Ok(x)) => crate::expr::eval_bool(x, world, e).unwrap_or(false),
            Some(Err(_)) => false,
        });
        if let Some(clip) = pick.map(|r| r.clip.clone()) {
            if world.entities[id].text("animation") != clip { world.entities[id].set("animation", Value::Text(clip)); }
        }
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

/// A platform's deck for this tick: its top edge before and after it moved.
struct Deck {
    /// The platform itself (it doesn't stand on its own deck).
    of: EntityId,
    old_top: f32,
    old_left: f32,
    old_right: f32,
    top: f32,
    left: f32,
    right: f32,
    delta: Vec2,
}

/// Bodies on a path (a `travel` field: ENGINE.md, "Moving platforms") move before
/// anything else: from `spawn` to `spawn + travel` and back every `period` seconds,
/// easing at both ends. They ignore gravity and tiles.
///
/// Then every `platform` body offers a deck. A path body's is exact. Any other
/// platform (one a behavior or gravity moves: a falling platform, an elevator)
/// moves in physics like any body, so its deck is where its velocity takes it this tick.
fn move_platforms(world: &mut World) -> Vec<Deck> {
    let t = world.time + DT;
    let mut decks = Vec::new();
    for e in &mut world.entities {
        if e.hidden() { continue; }
        let path = crate::caps::on_path(e);
        if !path && !crate::caps::platform(e) { continue; }
        let old = e.position();
        let new = if path {
            let period = e.num_or("period", 4.0).max(0.05);
            let k = (1.0 - (std::f32::consts::TAU * t / period).cos()) / 2.0;
            let new = e.spawn + e.vec2("travel") * k;
            e.set("position", Value::Vec2(new));
            e.set("velocity", Value::Vec2((new - old) / DT));
            new
        } else {
            old + e.vec2("velocity") * DT
        };
        if !crate::caps::platform(e) { continue; }
        let s = e.size();
        decks.push(Deck {
            of: e.id,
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
        if !world.entities[i].is("Body") || crate::caps::on_path(&world.entities[i]) || world.entities[i].hidden() { continue; }
        let (mut pos, mut vel, size, gs, was_grounded, last_vx) = {
            let e = &world.entities[i];
            (e.position(), e.vec2("velocity"), e.size(), e.num_or("gravity_scale", 1.0), e.grounded, e.last_vx)
        };
        let half = size.x / 2.0;
        // Feet resting on a platform's deck: it carries you by however far it just moved.
        let carry = if vel.y >= 0.0 {
            decks
                .iter()
                .filter(|d| d.of != i)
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
        // Swept: every column the leading edge crosses is checked, so no speed skips a wall.
        let dx = vel.x * DT + carry.x;
        let (top, bottom) = (pos.y - size.y + EPS, pos.y - EPS);
        if dx > 0.0 {
            let (from, to) = ((pos.x + half - EPS).floor() as i32, (pos.x + dx + half - EPS).floor() as i32);
            pos.x += dx;
            if let Some(col) = (enters(from, to)).find(|&c| column_hits(world, c, top, bottom)) { pos.x = col as f32 - half; vel.x = vel.x.min(0.0); }
        } else if dx < 0.0 {
            let (from, to) = ((pos.x - half + EPS).floor() as i32, (pos.x + dx - half + EPS).floor() as i32);
            pos.x += dx;
            if let Some(col) = (enters(-from, -to)).map(|c| -c).find(|&c| column_hits(world, c, top, bottom)) { pos.x = (col + 1) as f32 + half; vel.x = vel.x.max(0.0); }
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
            .filter(|d| d.of != i)
            .filter(|d| prev_feet <= d.old_top + EPS && pos.y >= d.top && left < d.right && right > d.left)
            .map(|d| d.top)
            .fold(None, |m: Option<f32>, t| Some(m.map_or(t, |m: f32| m.min(t))));
        if vel.y > 0.0 {
            // Swept: the first row the feet cross that catches them. One-way blocks catch
            // you only if your feet were above them.
            let (from, to) = ((prev_feet - EPS).floor() as i32, (pos.y - EPS).floor() as i32);
            let hit = enters(from, to).find(|&r| row_hits(world, r, left, right) || (prev_feet <= r as f32 + EPS && floor_hits(world, r, left, right)));
            if let Some(row) = hit {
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
            // Swept: the first row the head crosses that's solid.
            let (from, to) = ((prev_feet - size.y + EPS).floor() as i32, (pos.y - size.y + EPS).floor() as i32);
            if let Some(row) = enters(-from, -to).map(|r| -r).find(|&r| row_hits(world, r, left, right)) {
                // Corner correction: clipping a ceiling's edge by a sliver slides you
                // past it instead of killing the jump (only when the ceiling is where the head ends up).
                let nudge = if row == to { corner_nudge(world, pos, size) } else { None };
                match nudge {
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
                || decks.iter().filter(|d| d.of != i).any(|d| (pos.y - d.top).abs() <= EPS && left < d.right && right > d.left);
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
            let ev = Event::new("OutOfBounds", Some(i), None);
            emitted.push(ev.clone());
            world.pending.push(ev);
        }
    }
    for (body, cx, cy) in bumps { bump(world, body, cx, cy, emitted); }
}

/// A body that `bumps_blocks` hit a block from below: it sends `Bumped`, then pops
/// a drop (and tells it with `Dropped`), breaks (only if the body `breaks_blocks`), or turns
/// into its `becomes` block (ENGINE.md, "Blocks"). `Bumped` and `Broken` go to everyone
/// (source: the body), so the body itself, the stage or anything else can react.
fn bump(world: &mut World, body: EntityId, cx: i32, cy: i32, emitted: &mut Vec<Event>) {
    if !crate::caps::bumps_blocks(&world.entities[body]) { return; }
    let Some(hit) = world.cell(cx, cy) else { return };
    let (map, local, name, breakable, becomes) = (hit.map, hit.local, hit.block.name.clone(), hit.block.breakable, hit.block.becomes);
    // A breakable block only breaks for a body that `breaks_blocks`; for anyone else it's a bonk.
    let can_break = crate::caps::breaks_blocks(&world.entities[body]);
    let data = |ev: Event| ev.with("x", Value::Num(cx as f32)).with("y", Value::Num(cy as f32)).with("block", Value::Text(name.clone()));
    let ev = data(Event::new("Bumped", Some(body), None));
    emitted.push(ev.clone());
    world.pending.push(ev);

    let tiles = world.entities[map].tiles.as_mut().expect("bumped a tilemap");
    let had_drops = tiles.drops.get(&local).is_some_and(|d| !d.is_empty());
    let popped = tiles.drops.get_mut(&local).and_then(|d| if d.is_empty() { None } else { Some(d.remove(0)) });
    let left = tiles.drops.get(&local).map_or(0, Vec::len);
    if had_drops {
        if left == 0 && becomes > 0 { tiles.set(local.0, local.1, becomes); }
    } else if breakable && can_break {
        tiles.set(local.0, local.1, 0);
        let ev = data(Event::new("Broken", Some(body), None));
        emitted.push(ev.clone());
        world.pending.push(ev);
    } else if becomes > 0 && !breakable {
        tiles.set(local.0, local.1, becomes);
    }
    if let Some(id) = popped {
        // The drop appears on top of the block.
        let e = &mut world.entities[id];
        e.set("visible", Value::Bool(true));
        e.set("position", Value::Vec2(Vec2::new(cx as f32 + 0.5, cy as f32)));
        e.spawn = e.position();
        // Tell the item, so its own behaviors can play the pop-out (rise, arc, bounce…).
        let ev = data(Event::new("Dropped", Some(body), Some(id)));
        emitted.push(ev.clone());
        world.pending.push(ev);
    }
}

/// Blocks a body standing on `row` across `left..right` rests on.
/// The cells an edge newly enters moving from cell `from` to cell `to` (increasing):
/// just `to` when it stays in one cell, else every cell after `from` up to `to`.
fn enters(from: i32, to: i32) -> std::ops::RangeInclusive<i32> {
    if to > from { from + 1..=to } else { to..=to }
}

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

/// Take a free member of `owner`'s `class` pool out and put it at `at`, fresh, with
/// `set` applied on top. None when every member is out (the pool's `up to N`).
fn spawn(world: &mut World, owner: EntityId, class: &str, at: Vec2, set: &[(String, Value)]) -> Option<EntityId> {
    let id = world.entities.iter().find(|e| e.pool_owner == Some(owner) && e.is(class) && e.hidden())?.id;
    crate::wrap::clear(world, id);
    let e = &mut world.entities[id];
    e.set("position", Value::Vec2(at));
    if e.fields.contains_key("velocity") { e.set("velocity", Value::Vec2(Vec2::ZERO)); }
    if e.fields.contains_key("health") { e.set("health", Value::Num(e.spawn_health)); }
    if e.fields.contains_key("collected") { e.set("collected", Value::Bool(false)); }
    e.set("visible", Value::Bool(true));
    e.spawn = at;
    e.grounded = false;
    e.air_time = 0.0;
    e.iframes = 0.0;
    e.grace = 0.0;
    e.attack_cd = 0.0;
    e.attack_flash = 0.0;
    e.anim_time = 0.0;
    e.timers.iter_mut().for_each(|t| *t = 0.0);
    // A spawned copy starts fresh: its start delay again, no runs counted.
    for (bi, b) in e.behaviors.iter().enumerate() { e.cooldowns[bi] = b.delay; }
    e.runs.iter_mut().for_each(|n| *n = 0);
    let tick = world.tick;
    let e = &mut world.entities[id];
    e.last_run.iter_mut().for_each(|t| *t = tick);
    for (k, v) in set {
        e.set(k, v.clone());
    }
    e.face_left = e.text("facing") == "Left";
    if set.iter().any(|(k, _)| k == "position") { e.spawn = e.position(); }
    Some(id)
}
