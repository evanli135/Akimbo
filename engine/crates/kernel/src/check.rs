//! Load-time contract checks: the node → engine handshake.
//!
//! Runs once when a scene loads, before any tick. For every behavior on every
//! entity it resolves the implementation and checks the contract against the
//! implementation and the stage:
//!
//! | code           | level   | meaning                                                         |
//! |----------------|---------|-----------------------------------------------------------------|
//! | `stale`        | error   | the contract's shape (trigger, reads, writes, emits) changed     |
//! |                |         | since the implementation was shipped                            |
//! | `outdated`     | warning | the rest of the contract (intent, checkpoints, goals, value  |
//! |                |         | and timing rules, budget) changed since it shipped; the rules are |
//! |                |         | still enforced from the editor's contract, so it runs           |
//! | `unverified`   | warning | the compiled code isn't the code the last ship verified (edited |
//! |                |         | by hand, or the engine wasn't rebuilt)                          |
//! | `unknown-field`| error   | a declared write can't land (no such field / sub-field)         |
//! | `two-writers`  | error   | another behavior on the entity already writes that field        |
//! | `bad-rule`     | error   | a value rule names a non-number field or a bound that won't eval, |
//! |                |         | or the trigger condition doesn't evaluate                       |
//! | `new-field`    | warning | a write creates a field the node doesn't declare                |
//! | `unknown-read` | warning | a read names no input, field or class in this stage             |
//! | `dead-trigger` | warning | nothing in this stage can ever fire the trigger                 |
//! | `bad-check`    | warning | a checkpoint condition can't be evaluated (unknown name, types) |
//!
//! An error switches the behavior off (its slot stays empty), so a broken or
//! out-of-date contract fails closed instead of misbehaving. Unshipped
//! behaviors are listed in `World::unimplemented`.

use crate::api::{hex64, Signature};
use crate::expr;
use crate::sim::Registry;
use crate::world::*;
use std::collections::HashSet;

/// Events the kernel itself emits.
const KERNEL_EVENTS: &[&str] = &["Spawned", "OutOfBounds", "Hit", "Stomped", "Died", "RestartStage", "LifeLost", "GameOver",
    // sim.rs (blocks)
    "Bumped", "Broken", "Dropped",
    // possession.rs
    "PickedUp", "ItemAdded", "ItemRemoved", "InventoryFull", "Used", "Unlocked", "PoweredUp", "Attacked",
    // wrap.rs
    "Wrapped", "Unwrapped"];

/// A trigger in `Signature::trigger` form.
pub fn trigger_sig(t: &Trigger) -> String {
    match t {
        Trigger::Tick => "tick".into(),
        Trigger::Enter => "enter".into(),
        Trigger::Every(_) => "every".into(),
        Trigger::Event(n) => format!("event:{n}"),
        Trigger::Touch(c) => format!("touch:{c}"),
    }
}

fn ticks(v: &[&str]) -> String {
    v.iter().map(|s| format!("`{s}`")).collect::<Vec<_>>().join(", ")
}

/// How the contract differs from the one the implementation was shipped for (empty = in sync).
pub fn drift(spec: &BehaviorSpec, sig: &Signature) -> Vec<String> {
    let mut out = Vec::new();
    let t = trigger_sig(&spec.trigger);
    if t != sig.trigger {
        out.push(format!("trigger is now `{t}`, was `{}`", sig.trigger));
    }
    for (name, now, then) in [("reads", &spec.reads, sig.reads), ("writes", &spec.writes, sig.writes), ("emits", &spec.emits, sig.emits)] {
        let now: HashSet<&str> = now.iter().map(String::as_str).collect();
        let then: HashSet<&str> = then.iter().copied().collect();
        let mut added: Vec<&str> = now.difference(&then).copied().collect();
        let mut removed: Vec<&str> = then.difference(&now).copied().collect();
        added.sort_unstable();
        removed.sort_unstable();
        if !added.is_empty() { out.push(format!("{name} gained {}", ticks(&added))); }
        if !removed.is_empty() { out.push(format!("{name} lost {}", ticks(&removed))); }
    }
    out
}

/// `velocity` and `velocity.x` overlap; `velocity.x` and `velocity.y` don't.
fn overlaps(a: &str, b: &str) -> bool {
    a == b || b.starts_with(&format!("{a}.")) || a.starts_with(&format!("{b}."))
}

/// Resolve implementations and check every contract. Fills `slots`, `unimplemented` and `diagnostics`.
pub fn check(w: &mut World, registry: Registry) {
    let classes: HashSet<&str> = w.entities.iter().flat_map(|e| e.chain.iter().chain(e.forms.iter().flat_map(|f| f.chain.iter())).map(String::as_str)).collect();
    let mut emitted: HashSet<String> = KERNEL_EVENTS.iter().map(|s| s.to_string()).collect();
    for name in w.bindings.keys() {
        for edge in ["pressed", "released", "held"] { emitted.insert(format!("Keyboard.{name}.{edge}")); }
    }
    for e in &w.entities {
        for b in e.behaviors.iter().chain(e.forms.iter().flat_map(|f| f.behaviors.iter())) { emitted.extend(b.emits.iter().cloned()); }
    }

    let mut found: Vec<Diagnostic> = Vec::new();
    let mut unimplemented: Vec<String> = Vec::new();
    let mut slots_all = Vec::with_capacity(w.entities.len());
    let mut form_slots = Vec::with_capacity(w.entities.len());

    // Field limits are well-formed: a guarantee must never silently vanish.
    for e in &w.entities {
        let class = e.chain.first().cloned().unwrap_or_default();
        for c in e.limits.iter().chain(e.forms.iter().flat_map(|f| f.limits.iter())) {
            let mut say = |message: String| found.push(Diagnostic { level: Level::Error, code: "bad-rule", entity: e.id, behavior: format!("{class} limits"), message, count: 1 });
            if !matches!(e.get(&c.field), Some(Value::Num(_))) { say(format!("a limit on `{}`, which isn't a number field of {class}", c.field)); }
            for b in [&c.min, &c.max].into_iter().filter(|b| !b.is_open()) {
                let why = match &b.expr { None => Some("doesn't parse".to_string()), Some(x) => expr::eval_num(x, w, e).err() };
                if let Some(why) = why { say(format!("the limit `{}` on `{}` doesn't evaluate: {why}", b.text, c.field)); }
            }
        }
    }

    // Animation rules' conditions evaluate (a rule that can't would silently never play).
    for e in &w.entities {
        let class = e.chain.first().cloned().unwrap_or_default();
        for r in e.anim_rules.iter().chain(e.forms.iter().flat_map(|f| f.anim_rules.iter())) {
            let why = match &r.when { None => None, Some(Err(why)) => Some(why.clone()), Some(Ok(x)) => expr::eval_bool(x, w, e).err() };
            if let Some(why) = why {
                found.push(Diagnostic { level: Level::Error, code: "bad-rule", entity: e.id, behavior: format!("{class} animation"), message: format!("`{}` plays when `{}`, which doesn't evaluate: {why}", r.clip, r.text), count: 1 });
            }
        }
    }

    for e in &w.entities {
        slots_all.push(check_entity(w, e, registry, &classes, &emitted, &mut found, &mut unimplemented));
        // Each form is checked as the node would be once wrapped in it.
        let forms: Vec<Vec<Option<crate::api::BehaviorFn>>> = e.forms.iter().map(|f| check_entity(w, &as_form(e, f), registry, &classes, &emitted, &mut found, &mut unimplemented)).collect();
        form_slots.push(forms);
    }

    for ((e, slots), forms) in w.entities.iter_mut().zip(slots_all).zip(form_slots) {
        e.slots = slots;
        for (f, s) in e.forms.iter_mut().zip(forms) { f.slots = s; }
    }

    // Instances of one class share findings; report each once with a count.
    let mut merged: Vec<Diagnostic> = Vec::new();
    for d in found {
        match merged.iter_mut().find(|m| m.code == d.code && m.behavior == d.behavior && m.message == d.message) {
            Some(m) => m.count += 1,
            None => merged.push(d),
        }
    }
    merged.sort_by_key(|d| d.level != Level::Error);
    w.unimplemented = unimplemented;
    w.diagnostics = merged;
}

/// The node as it would be wrapped in `f`: its chain, values and behaviors.
fn as_form(e: &Entity, f: &Form) -> Entity {
    let mut x = e.clone();
    x.chain = f.chain.clone();
    for (k, v) in &f.fields { x.fields.insert(k.clone(), v.clone()); }
    x.behaviors = f.behaviors.clone();
    x.changeable = f.changeable.clone();
    if !f.limits.is_empty() { x.limits = f.limits.clone(); }
    if !f.anim_rules.is_empty() { x.anim_rules = f.anim_rules.clone(); }
    x.forms = Vec::new();
    x
}

/// Check one entity's behaviors; returns each one's implementation (None = switched off).
fn check_entity(w: &World, e: &Entity, registry: Registry, classes: &HashSet<&str>, emitted: &HashSet<String>, found: &mut Vec<Diagnostic>, unimplemented: &mut Vec<String>) -> Vec<Option<crate::api::BehaviorFn>> {
        let class = e.chain.first().map(String::as_str).unwrap_or("node");
    // (path, behavior key) for writes already claimed on this entity.
    let mut owners: Vec<(String, String)> = Vec::new();
    let mut slots = Vec::with_capacity(e.behaviors.len());

    for spec in &e.behaviors {
        let mut errors = 0;
        let mut report = |level: Level, code: &'static str, message: String| {
            if level == Level::Error { errors += 1; }
            found.push(Diagnostic { level, code, entity: e.id, behavior: spec.key.clone(), message, count: 1 });
        };

        // 1. Implementation exists and was shipped for this contract.
        let shipped = registry(&spec.key);
        match &shipped {
            None => {
                if !unimplemented.contains(&spec.key) { unimplemented.push(spec.key.clone()); }
            }
            Some(s) => {
                let d = drift(spec, &s.signature);
                if !d.is_empty() {
                    report(Level::Error, "stale", format!("contract changed since this was shipped: {}", d.join("; ")));
                } else if !spec.contract.is_empty() && spec.contract != s.contract {
                    report(Level::Warning, "outdated", "the code was shipped for an earlier version of this contract (intent, checkpoints, goals or limits changed). Its rules are enforced as they are now; ship to update the code.".to_string());
                }
                if let Some(v) = &spec.verified_code {
                    let running = hex64(s.code);
                    if *v != running {
                        report(Level::Warning, "unverified", format!("the engine is running code ({running}) that isn't what the last ship verified ({v}): it was edited outside Ship, or the engine wasn't rebuilt. Ship to verify it."));
                    }
                }
            }
        }

        // 2. Every declared write can land, and has a single writer.
        for path in &spec.writes {
            let (root, part) = match path.split_once('.') { Some((r, p)) => (r, Some(p)), None => (path.as_str(), None) };
            match (e.fields.get(root), part) {
                (None, None) => report(Level::Warning, "new-field", format!("writes `{path}`, which {class} doesn't declare; the write will create it")),
                (None, Some(_)) => report(Level::Error, "unknown-field", format!("writes `{path}`, but {class} has no field `{root}`")),
                (Some(Value::Vec2(_)), Some("x" | "y")) | (Some(_), None) => {}
                (Some(_), Some(p)) => report(Level::Error, "unknown-field", format!("writes `{path}`, but `{root}` has no part `{p}`")),
            }
            if path == "health" && e.is("Body") && !matches!(e.text("team").as_str(), "" | "Neutral") {
                report(Level::Error, "two-writers", format!("writes `health`, but built-in combat manages it for {class} (team {}); trigger on `Hit` or `Died` instead, or set the team to Neutral", e.text("team")));
            }
            if path == "animation" && !e.anim_rules.is_empty() {
                report(Level::Error, "two-writers", format!("writes `animation`, but {class}'s animation rules pick its clip; switch this behavior off or remove the rules"));
            }
            if let Some((p, k)) = owners.iter().find(|(p, _)| overlaps(p, path)) {
                report(Level::Error, "two-writers", format!("writes `{path}`, but {k} already writes `{p}` (one writer per field)"));
            }
        }

        // 3. Clamp rules are well-formed: a hard rule must never silently vanish.
        // Range / Minimum / Maximum (clamps, an open side unbounded) and Rate of change.
        let bounded = spec.clamps.iter().map(|c| (&c.field, vec![&c.min, &c.max], "clamp")).chain(spec.rates.iter().map(|r| (&r.field, vec![&r.amount], "rate of change")));
        for (field, bounds, what) in bounded {
            if !matches!(e.get(field), Some(Value::Num(_))) {
                report(Level::Error, "bad-rule", format!("{what} on `{field}`, which isn't a number field of {class}"));
            }
            for bound in bounds.into_iter().filter(|b| !(b.is_open() && what == "clamp")) {
                let why = match &bound.expr {
                    None => Some("doesn't parse".to_string()),
                    Some(x) => expr::eval_num(x, w, e).err(),
                };
                if let Some(why) = why {
                    report(Level::Error, "bad-rule", format!("{what} bound `{}` doesn't evaluate: {why}", bound.text));
                }
            }
        }

        // 3a. The trigger condition evaluates, against a stand-in for what fires it:
        // the event with its declared data zeroed, or some node of the touched class.
        if let Some(cond) = &spec.when {
            let stand_in_event = match &spec.trigger {
                Trigger::Event(name) => Some(Event {
                    name: name.clone(),
                    source: None,
                    target: None,
                    data: w.event_data.get(name).map(|d| d.iter().map(|(k, kind)| (k.clone(), kind.zero())).collect()).unwrap_or_default(),
                }),
                _ => None,
            };
            let stand_in_other = match &spec.trigger {
                Trigger::Touch(c) => w.entities.iter().find(|o| o.id != e.id && o.is(c)),
                _ => None,
            };
            let skip = matches!(&spec.trigger, Trigger::Touch(_)) && stand_in_other.is_none(); // dead-trigger warns below
            // Who sends or receives the event isn't known until it fires, so a condition about
            // them (`event.source.health`, `event.from_me`) can only be checked then.
            let skip = skip || ["event.source", "event.target", "event.from_me", "event.to_me"].iter().any(|n| cond.text.contains(n));
            let why = match &cond.expr {
                None => Some("doesn't parse".to_string()),
                Some(_) if skip => None,
                Some(x) => expr::eval_when(x, w, e, stand_in_event.as_ref(), stand_in_other).err(),
            };
            if let Some(why) = why {
                report(Level::Error, "bad-rule", format!("trigger condition `{}` doesn't evaluate: {why}", cond.text));
            }
        }

        // 3b. Checkpoints evaluate (on the starting state). A broken one is
        // skipped with a warning: checkpoints verify, they don't gate running.
        // Remembered values, on the starting state: they exist for the checkpoints below.
        let mut locals = Vec::new();
        for (name, b) in &spec.remembers {
            match b.expr.as_ref().map(|x| expr::eval_value(x, w, e)) {
                Some(Ok(v)) => locals.push((name.clone(), v)),
                Some(Err(why)) => report(Level::Warning, "bad-check", format!("`remember {name} as {}` can't be evaluated: {why}", b.text)),
                None => report(Level::Warning, "bad-check", format!("`remember {name} as {}` doesn't parse", b.text)),
            }
        }
        for c in &spec.checks {
            if let Err(why) = expr::eval_bool_with(&c.expr, w, e, &locals) {
                report(Level::Warning, "bad-check", format!("checkpoint `{}` can't be evaluated: {why}", c.text));
            }
        }

        // 4. Reads name something that exists (warning: the read just finds nothing).
        for r in &spec.reads {
            if let Some(input) = r.strip_prefix("Keyboard.") {
                if !w.bindings.contains_key(input) {
                    report(Level::Warning, "unknown-read", format!("reads `{r}`, but no key is bound to `{input}`"));
                }
            } else if r != "Tiles" && !e.fields.contains_key(r.as_str()) && !classes.contains(r.as_str()) {
                report(Level::Warning, "unknown-read", format!("reads `{r}`, which isn't an input, a field or a class in this stage"));
            }
        }

        // 5. Something can fire the trigger.
        match &spec.trigger {
            Trigger::Event(n) if !emitted.contains(n) => report(Level::Warning, "dead-trigger", format!("waits for `{n}`, but nothing in this stage emits it")),
            Trigger::Touch(c) if !classes.contains(c.as_str()) => report(Level::Warning, "dead-trigger", format!("fires on touching a {c}, but this stage has none")),
            _ => {}
        }

        // 6. Recipients name something that can receive: a reference field, a class here.
        for (event, to) in &spec.sends {
            match to {
                Recipient::Field(f) if !matches!(e.fields.get(f), Some(Value::Ref(_))) && !e.fields.contains_key(f) => {}
                Recipient::Field(f) if !matches!(e.fields.get(f), Some(Value::Ref(_))) => report(Level::Error, "bad-rule", format!("sends `{event}` to its `{f}`, which isn't a reference to a node")),
                Recipient::Class(c) if !classes.contains(c.as_str()) => report(Level::Warning, "dead-trigger", format!("sends `{event}` to any {c}, but this stage has none")),
                _ => {}
            }
        }
        // 7. Something here can be wrapped in each class it may ask for.
        for c in &spec.wraps {
            if !w.entities.iter().any(|o| o.forms.iter().any(|f| &f.class == c)) {
                report(Level::Warning, "dead-trigger", format!("wraps into {c}, but nothing in this stage extends into it"));
            }
        }

        let run = if errors == 0 { shipped.map(|s| s.run) } else { None };
        if run.is_some() {
            owners.extend(spec.writes.iter().map(|p| (p.clone(), spec.key.clone())));
        }
        slots.push(run);
    }
    slots
}
