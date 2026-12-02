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
//! | `outdated`     | warning | the rest of the contract (intent, checkpoints, goals, clamps,   |
//! |                |         | cooldown, budget) changed since it was shipped; the rules are   |
//! |                |         | still enforced from the editor's contract, so it runs           |
//! | `unverified`   | warning | the compiled code isn't the code the last ship verified (edited |
//! |                |         | by hand, or the engine wasn't rebuilt)                          |
//! | `unknown-field`| error   | a declared write can't land (no such field / sub-field)         |
//! | `two-writers`  | error   | another behavior on the entity already writes that field        |
//! | `bad-rule`     | error   | a clamp names a non-number field or a bound that won't evaluate,|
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
const KERNEL_EVENTS: &[&str] = &["OutOfBounds", "Hit", "Stomped", "Died", "RestartStage", "LifeLost", "GameOver",
    // possession.rs
    "PickedUp", "ItemAdded", "ItemRemoved", "InventoryFull", "Used", "Unlocked", "PoweredUp", "PowerEnded", "Attacked"];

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
    let classes: HashSet<&str> = w.entities.iter().flat_map(|e| e.chain.iter().map(String::as_str)).collect();
    let mut emitted: HashSet<String> = KERNEL_EVENTS.iter().map(|s| s.to_string()).collect();
    for name in w.bindings.keys() {
        for edge in ["pressed", "released", "held"] { emitted.insert(format!("Keyboard.{name}.{edge}")); }
    }
    for e in &w.entities {
        for b in &e.behaviors { emitted.extend(b.emits.iter().cloned()); }
    }

    let mut found: Vec<Diagnostic> = Vec::new();
    let mut unimplemented: Vec<String> = Vec::new();
    let mut slots_all = Vec::with_capacity(w.entities.len());

    for e in &w.entities {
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
                if let Some((p, k)) = owners.iter().find(|(p, _)| overlaps(p, path)) {
                    report(Level::Error, "two-writers", format!("writes `{path}`, but {k} already writes `{p}` (one writer per field)"));
                }
            }

            // 3. Clamp rules are well-formed: a hard rule must never silently vanish.
            for c in &spec.clamps {
                if !matches!(e.get(&c.field), Some(Value::Num(_))) {
                    report(Level::Error, "bad-rule", format!("clamp on `{}`, which isn't a number field of {class}", c.field));
                }
                for bound in [&c.min, &c.max] {
                    let why = match &bound.expr {
                        None => Some("doesn't parse".to_string()),
                        Some(x) => expr::eval_num(x, w, e).err(),
                    };
                    if let Some(why) = why {
                        report(Level::Error, "bad-rule", format!("clamp bound `{}` doesn't evaluate: {why}", bound.text));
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
            for c in &spec.checks {
                if let Err(why) = expr::eval_bool(&c.expr, w, e) {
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

            let run = if errors == 0 { shipped.map(|s| s.run) } else { None };
            if run.is_some() {
                owners.extend(spec.writes.iter().map(|p| (p.clone(), spec.key.clone())));
            }
            slots.push(run);
        }
        slots_all.push(slots);
    }

    for (e, slots) in w.entities.iter_mut().zip(slots_all) { e.slots = slots; }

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
