//! Wrapping (ENGINE.md, "Wrapping"): a node becomes a subclass of itself for a
//! while, then goes back.
//!
//! A `Wrap {class, seconds}` request, sent to a node (or to no one: the sender),
//! makes it one of its **forms**: the concrete subclasses of its class the editor
//! exported for it. While wrapped it has the subclass's chain, sprite and
//! behaviors, and the values the subclass sets or adds win over its own. Live
//! state (position, velocity, health, score…) is never touched. `Unwrap {to}`
//! puts it back one wrap (or down to `to`); a wrap with `seconds` > 0 unwraps by
//! itself when they run out. It can never go below the class it was placed as.
//!
//! Wrapping in a further subclass of what it is now stacks (Big → Fire); any other
//! form first unwraps until what's left is an ancestor of it (Fire → Umbrella swaps).
//! Wrapping in what it already is restarts that wrap's clock.
//!
//! Emits `Wrapped {class}` and `Unwrapped {class}` (source and target: the node).

use crate::api::{BehaviorFn, DT};
use crate::world::*;
use std::collections::HashMap;

/// Handle this tick's `Wrap` and `Unwrap` requests. Runs on frozen ticks too.
pub(crate) fn requests(world: &mut World, emitted: &mut Vec<Event>) {
    let asks: Vec<(EntityId, bool, String, f32)> = world
        .pending
        .iter()
        .filter(|ev| ev.name == "Wrap" || ev.name == "Unwrap")
        .filter_map(|ev| {
            let id = ev.target.or(ev.source)?;
            let text = |k: &str| match ev.get(k) { Some(Value::Text(t)) => t.trim().to_string(), _ => String::new() };
            let secs = match ev.get("seconds") { Some(Value::Num(n)) if n.is_finite() && *n > 0.0 => *n, _ => f32::INFINITY };
            Some(if ev.name == "Wrap" { (id, true, text("class"), secs) } else { (id, false, text("to"), 0.0) })
        })
        .collect();
    for (id, wrapping, class, secs) in asks {
        if world.entities[id].asleep() { continue; }
        let done = if wrapping { wrap(world, id, &class, secs, emitted) } else { unwrap_to(world, id, &class, emitted) };
        if let Err(message) = done {
            let f = Fault { kind: "request", entity: id, behavior: if wrapping { "Wrap" } else { "Unwrap" }.into(), message, tick: world.tick };
            crate::sim::push_fault(world, f);
        }
    }
}

/// Count down timed wraps; one that runs out unwraps (with every wrap stacked on it).
pub(crate) fn tick(world: &mut World, emitted: &mut Vec<Event>) {
    for id in 0..world.entities.len() {
        if world.entities[id].wraps.is_empty() || world.entities[id].asleep() { continue; }
        for w in &mut world.entities[id].wraps { w.left -= DT; }
        if let Some(i) = world.entities[id].wraps.iter().position(|w| w.left <= 0.0) {
            while world.entities[id].wraps.len() > i { pop(world, id, emitted); }
        }
    }
}

/// Wraps carried over from another stage (scene `wrapped`), applied silently at load.
pub(crate) fn restore(world: &mut World, wanted: &[(EntityId, String, f32)]) {
    let mut ignore = Vec::new();
    for (id, class, left) in wanted {
        let _ = wrap(world, *id, class, *left, &mut ignore);
    }
}

fn wrap(world: &mut World, id: EntityId, class: &str, secs: f32, emitted: &mut Vec<Event>) -> Result<(), String> {
    let e = &world.entities[id];
    let base = e.wraps.first().map_or(e.chain.first(), |w| w.chain.first()).cloned().unwrap_or_default();
    let Some(fi) = e.forms.iter().position(|f| f.class == class) else {
        return Err(if class.is_empty() { "`Wrap` needs a `class`".into() } else { format!("{} can't wrap in `{class}`: it isn't a concrete subclass of {base} that any `wraps into` rule names", e.name) });
    };
    if e.chain.first().map(String::as_str) == Some(class) {
        if let Some(top) = world.entities[id].wraps.last_mut() { top.left = secs; top.length = secs; }
        return Ok(());
    }
    // Unwrap until what's left is something this form extends.
    while !world.entities[id].wraps.is_empty() && !extends(&world.entities[id].forms[fi], &world.entities[id].chain) {
        pop(world, id, emitted);
    }
    let e = &mut world.entities[id];
    let form = e.forms[fi].clone();
    if !extends(&form, &e.chain) { return Err(format!("{} can't wrap in `{class}`: it doesn't extend {}", e.name, e.chain.first().cloned().unwrap_or_default())); }
    let fields = form.fields.iter().map(|(k, v)| (k.clone(), e.fields.insert(k.clone(), v.clone()))).collect();
    e.wraps.push(Wrapping {
        class: form.class.clone(),
        left: secs,
        length: secs,
        chain: std::mem::replace(&mut e.chain, form.chain),
        sprite: std::mem::replace(&mut e.sprite, form.sprite),
        behaviors: e.behaviors.clone(),
        slots: e.slots.clone(),
        changeable: std::mem::replace(&mut e.changeable, form.changeable),
        fields,
        // A form with no limits of its own keeps the node's.
        limits: if form.limits.is_empty() { e.limits.clone() } else { std::mem::replace(&mut e.limits, form.limits) },
        // Likewise its animation rules.
        anim_rules: if form.anim_rules.is_empty() { e.anim_rules.clone() } else { std::mem::replace(&mut e.anim_rules, form.anim_rules) },
    });
    swap_behaviors(e, form.behaviors, form.slots);
    say(world, emitted, "Wrapped", id, &form.class);
    Ok(())
}

/// `Unwrap {to}`: one wrap, or every wrap above `to`.
fn unwrap_to(world: &mut World, id: EntityId, to: &str, emitted: &mut Vec<Event>) -> Result<(), String> {
    let e = &world.entities[id];
    if e.wraps.is_empty() { return Ok(()); }
    if to.is_empty() {
        pop(world, id, emitted);
        return Ok(());
    }
    let Some(i) = e.wraps.iter().position(|w| w.chain.first().map(String::as_str) == Some(to)) else {
        if e.chain.first().map(String::as_str) == Some(to) { return Ok(()); }
        return Err(format!("{} can't unwrap to `{to}`: it isn't wrapped over one", e.name));
    };
    while world.entities[id].wraps.len() > i { pop(world, id, emitted); }
    Ok(())
}

/// Undo the innermost wrap.
/// Undo every wrap silently: a pooled entity spawned again starts as its own class.
pub(crate) fn clear(world: &mut World, id: EntityId) {
    let mut ignore = Vec::new();
    while !world.entities[id].wraps.is_empty() { pop(world, id, &mut ignore); }
}

fn pop(world: &mut World, id: EntityId, emitted: &mut Vec<Event>) {
    let e = &mut world.entities[id];
    let Some(w) = e.wraps.pop() else { return };
    for (k, before) in w.fields.into_iter().rev() {
        match before {
            Some(v) => { e.fields.insert(k, v); }
            None => { e.fields.remove(&k); }
        }
    }
    e.chain = w.chain;
    e.sprite = w.sprite;
    e.changeable = w.changeable;
    e.limits = w.limits;
    e.anim_rules = w.anim_rules;
    swap_behaviors(e, w.behaviors, w.slots);
    say(world, emitted, "Unwrapped", id, &w.class);
}

/// Does this form's class extend the class at the head of `chain`?
fn extends(form: &Form, chain: &[String]) -> bool {
    chain.first().is_some_and(|c| form.chain.iter().any(|x| x == c))
}

/// Swap in another behavior list. Behaviors in both keep their clocks and counts.
fn swap_behaviors(e: &mut Entity, behaviors: Vec<BehaviorSpec>, slots: Vec<Option<BehaviorFn>>) {
    let old: HashMap<&str, usize> = e.behaviors.iter().enumerate().map(|(i, b)| (b.key.as_str(), i)).collect();
    let keep: Vec<Option<usize>> = behaviors.iter().map(|b| old.get(b.key.as_str()).copied()).collect();
    let mut timers = Vec::new();
    let mut cooldowns = Vec::new();
    let mut runs = Vec::new();
    let mut last_run = Vec::new();
    let mut holding = Vec::new();
    for (b, k) in behaviors.iter().zip(&keep) {
        match k {
            Some(i) => {
                timers.push(e.timers[*i]);
                cooldowns.push(e.cooldowns[*i]);
                runs.push(e.runs[*i]);
                last_run.push(e.last_run[*i]);
                holding.push(if e.holding[*i].len() == b.checks.len() { e.holding[*i].clone() } else { vec![true; b.checks.len()] });
            }
            None => {
                timers.push(0.0);
                cooldowns.push(b.delay);
                runs.push(0);
                last_run.push(0);
                holding.push(vec![true; b.checks.len()]);
            }
        }
    }
    e.behaviors = behaviors;
    e.slots = slots;
    (e.timers, e.cooldowns, e.runs, e.last_run, e.holding) = (timers, cooldowns, runs, last_run, holding);
}

fn say(world: &mut World, emitted: &mut Vec<Event>, name: &str, id: EntityId, class: &str) {
    let ev = Event::new(name, Some(id), Some(id)).with("class", Value::Text(class.to_string()));
    emitted.push(ev.clone());
    world.pending.push(ev);
}
