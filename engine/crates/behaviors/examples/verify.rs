//! Headless verification for the governance orchestrator (GOVERNANCE.md).
//!
//! `verify [--clips a@x,b@y] scene.json ...` loads each scene, plays input scripts
//! built from the scene's own Keyboard bindings, each from a fresh load, and prints
//! one JSON report: load diagnostics, every fault and checkpoint break grouped by
//! behavior, and the implemented behaviors no script made run (`unexercised`).
use akimbo_kernel::host::{Engine, Mode};
use serde_json::{json, Value};
use std::cell::RefCell;
use std::collections::BTreeMap;

/// One input script: a name, its length in seconds, and which bound inputs are down at tick t.
struct Script {
    name: String,
    secs: u32,
    down: Box<dyn Fn(u32, &[String]) -> Vec<bool>>,
}

/// Scripts built from the scene's own bindings (whatever the developer named its inputs):
/// standing still, each input held while the others are tapped, each input tapped alone,
/// and two seeded mashes of everything. The keys pressed are each input's first key.
fn scripts(inputs: &[String]) -> Vec<Script> {
    let mut out = vec![Script { name: "idle".into(), secs: 3, down: Box::new(|_, ins| vec![false; ins.len()]) }];
    for (i, name) in inputs.iter().enumerate() {
        out.push(Script {
            name: format!("hold {name}"),
            secs: 6,
            // Held throughout; the others tapped in turn, a short press every 0.8 s.
            down: Box::new(move |t, ins| (0..ins.len()).map(|j| j == i || (ins.len() > 1 && (t / 48) as usize % ins.len() == j && t % 48 < 8)).collect()),
        });
        out.push(Script { name: format!("tap {name}"), secs: 3, down: Box::new(move |t, ins| (0..ins.len()).map(|j| j == i && t % 30 < 5).collect()) });
    }
    for seed in [1u64, 2] {
        out.push(Script {
            name: format!("mash {seed}"),
            secs: 10,
            // Every 0.2 s each input is re-rolled (down 2 times in 5), from a fixed seed.
            down: Box::new(move |t, ins| {
                (0..ins.len())
                    .map(|j| {
                        let mut x = seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ ((t / 12) as u64).wrapping_mul(0xBF58_476D_1CE4_E5B9) ^ (j as u64).wrapping_mul(0x94D0_49BB_1331_11EB);
                        x ^= x >> 31;
                        x = x.wrapping_mul(0xD6E8_FEB8_6659_FD93);
                        x ^= x >> 29;
                        x % 5 < 2
                    })
                    .collect()
            }),
        });
    }
    out
}

fn main() {
    std::panic::set_hook(Box::new(|_| {})); // panics become faults; keep stderr clean
    let mut args: Vec<String> = std::env::args().skip(1).collect();
    let mut clips: Vec<String> = Vec::new();
    if let Some(i) = args.iter().position(|a| a == "--clips") {
        clips = args.get(i + 1).map(|c| c.split(',').filter(|s| !s.is_empty()).map(String::from).collect()).unwrap_or_default();
        args.drain(i..(i + 2).min(args.len()));
    }
    let mut scenes = Vec::new();
    for path in &args {
        let src = std::fs::read_to_string(path).expect("scene file");
        let fresh = || {
            let mut e = Engine::new(akimbo_behaviors::lookup);
            for c in &clips { e.register_clip(c, 4.0, 1, true); }
            e.load_scene(&src).map(|_| e)
        };
        let e = match fresh() {
            Ok(e) => e,
            Err(err) => { scenes.push(json!({ "file": path, "error": err })); continue; }
        };
        let first: Value = serde_json::from_str(&e.snapshot()).unwrap();
        let bound = e.bindings();
        let inputs: Vec<String> = bound.iter().filter(|(_, keys)| !keys.is_empty()).map(|(n, _)| n.clone()).collect();
        let keys: Vec<String> = inputs.iter().map(|n| bound[n][0].clone()).collect();
        let unimplemented: Vec<String> = first["unimplemented"].as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default();
        // Shared by every run below (RefCell: the passes read `ran` between runs).
        let ran: RefCell<BTreeMap<String, u64>> = RefCell::new(BTreeMap::new());
        // (kind, behavior, message) → (count, first tick, script)
        let faults: RefCell<BTreeMap<(String, String, String), (u32, u64, String)>> = RefCell::new(BTreeMap::new());
        let names: RefCell<Vec<String>> = RefCell::new(Vec::new());
        // One run: a fresh load of `scene`, then `before` (a send, say) at tick `at`, under the script's inputs.
        let play = |scene: &str, name: &str, secs: u32, down: &dyn Fn(u32, &[String]) -> Vec<bool>, at: u32, before: &dyn Fn(&mut Engine)| -> BTreeMap<String, u64> {
            let mut e = Engine::new(akimbo_behaviors::lookup);
            for c in &clips { e.register_clip(c, 4.0, 1, true); }
            if e.load_scene(scene).is_err() { return BTreeMap::new(); }
            e.set_mode(Mode::Play);
            for t in 0..secs * 60 {
                if t == at { before(&mut e); }
                for (k, d) in keys.iter().zip(down(t, &inputs)) { e.set_key(k, d); }
                e.step(1);
            }
            let runs = e.behavior_runs();
            for (k, n) in &runs { *ran.borrow_mut().entry(k.clone()).or_default() += n; }
            let snap: Value = serde_json::from_str(&e.snapshot()).unwrap();
            for f in snap["faults"].as_array().unwrap() {
                let k = (f["kind"].as_str().unwrap_or("").to_string(), f["behavior"].as_str().unwrap_or("").to_string(), f["message"].as_str().unwrap_or("").to_string());
                let mut fs = faults.borrow_mut();
                let entry = fs.entry(k).or_insert((0, f["tick"].as_u64().unwrap_or(0), name.to_string()));
                entry.0 += 1;
            }
            names.borrow_mut().push(name.to_string());
            runs
        };
        let all = scripts(&inputs);
        for Script { name, secs, down } in &all { play(&src, name, *secs, down.as_ref(), u32::MAX, &|_| {}); }

        // What the scripts can't reach on their own. Both passes below are general: they use only
        // the scene's own forms, triggers and conditions.
        let doc: Value = serde_json::from_str(&src).unwrap_or(Value::Null);
        let carriers = carriers(&doc);
        let missed = |ran: &BTreeMap<String, u64>, k: &str| !unimplemented.iter().any(|u| u == k) && !ran.contains_key(k);
        // 1. Forms: code a node only runs while wrapped as a subclass. Play the taps and a mash
        //    starting in each form that has code nothing ran yet.
        let mut forms: Vec<(String, String)> = carriers.iter().filter(|c| c.form.is_some() && missed(&ran.borrow(), &c.key)).map(|c| (c.node.clone(), c.form.clone().unwrap())).collect();
        forms.dedup();
        for (node, form) in &forms {
            let scene = wrapped(&doc, node, form);
            for Script { name, secs, down } in all.iter().filter(|s| s.name.starts_with("tap ") || s.name == "mash 1") {
                play(&scene, &format!("as {form}: {name}"), *secs, down.as_ref(), u32::MAX, &|_| {});
            }
        }
        // 2. Events: code that runs on an event nothing in these short plays sent (a pickup out of
        //    reach, a hit that never came). Deliver it to the node, with data its `only if` asks for.
        let mut provoked: Vec<String> = Vec::new();
        let mash = all.iter().find(|s| s.name == "mash 1").unwrap();
        for c in carriers.iter().filter(|c| c.event.as_deref().is_some_and(|ev| !ev.contains('.'))) {
            if !missed(&ran.borrow(), &c.key) { continue; }
            let event = c.event.clone().unwrap();
            let scene = match &c.form { Some(f) => wrapped(&doc, &c.node, f), None => src.clone() };
            for data in [wanted_data(&c.when), "{}".to_string()] {
                let (node, ev, d) = (c.node.clone(), event.clone(), data.clone());
                let label = match &c.form { Some(f) => format!("as {f}: send {event}"), None => format!("send {event}") };
                let runs = play(&scene, &label, 3, mash.down.as_ref(), 30, &move |e: &mut Engine| { e.send(&node, &ev, &d); });
                if runs.contains_key(&c.key) { provoked.push(c.key.clone()); break; }
            }
        }
        let ran = ran.into_inner();
        let faults: Vec<Value> = faults
            .into_inner()
            .into_iter()
            .map(|((kind, behavior, message), (count, tick, script))| json!({ "kind": kind, "behavior": behavior, "message": message, "count": count, "tick": tick, "script": script }))
            .collect();
        scenes.push(json!({
            "file": path,
            "stage": first["stage"],
            "unimplemented": first["unimplemented"],
            "diagnostics": first["diagnostics"],
            "faults": faults,
            "inputs": inputs,
            "scripts": names.into_inner(),
            // Behaviors that only ran because verification delivered their event itself.
            "provoked": provoked,
            // Implemented behaviors whose code never ran in any script: verification says
            // nothing about them (an event nothing sent, a touch nothing made, a form never taken).
            "unexercised": e.behavior_keys().into_iter().filter(|k| !unimplemented.contains(k) && !ran.contains_key(k)).collect::<Vec<_>>(),
        }));
    }
    println!("{}", json!({ "scenes": scenes }));
}

/// A behavior and the node that carries it (on the node itself, or on one of its forms).
struct Carrier { node: String, form: Option<String>, key: String, event: Option<String>, when: String }

fn carriers(doc: &Value) -> Vec<Carrier> {
    let mut out = Vec::new();
    for e in doc["entities"].as_array().into_iter().flatten() {
        if e["pool"].as_bool().unwrap_or(false) { continue; }
        let node = e["id"].as_str().unwrap_or("").to_string();
        let mut add = |list: &Value, form: Option<String>| {
            for b in list.as_array().into_iter().flatten() {
                let key = b["key"].as_str().unwrap_or("").to_string();
                if out.iter().any(|c: &Carrier| c.key == key) { continue; }
                let t = &b["trigger"];
                let event = (t["kind"] == "event").then(|| t["event"].as_str().unwrap_or("").to_string()).filter(|s| !s.is_empty());
                out.push(Carrier { node: node.clone(), form: form.clone(), key, event, when: t["where"].as_str().unwrap_or("").to_string() });
            }
        };
        add(&e["behaviors"], None);
        for f in e["forms"].as_array().into_iter().flatten() { add(&f["behaviors"], f["class"].as_str().map(String::from)); }
    }
    out
}

/// The scene with `node` starting wrapped as `form` (the scene's own `wrapped`, no time limit).
fn wrapped(doc: &Value, node: &str, form: &str) -> String {
    let mut d = doc.clone();
    if let Some(list) = d["entities"].as_array_mut() {
        for e in list.iter_mut().filter(|e| e["id"] == node) { e["wrapped"] = json!([{ "class": form }]); }
    }
    d.to_string()
}

/// Event data that satisfies the simple comparisons in an `only if`: `event.power is "Heart"`,
/// `event.amount is at least 2`, `event.big`. Anything else is left to the data's zero values.
fn wanted_data(when: &str) -> String {
    let mut data = serde_json::Map::new();
    let mut rest = when;
    while let Some(i) = rest.find("event.") {
        rest = &rest[i + 6..];
        let key: String = rest.chars().take_while(|c| c.is_alphanumeric() || *c == '_').collect();
        let after = rest[key.len()..].trim_start();
        let (op, lit) = ["is at least", "is at most", "is not", "is", "==", "!=", ">=", "<=", ">", "<", "="]
            .iter()
            .find(|op| after.starts_with(*op))
            .map(|op| (*op, after[op.len()..].trim_start()))
            .unwrap_or(("", after));
        let value = if op.is_empty() || op == "is not" || op == "!=" {
            if op.is_empty() { Some(json!(true)) } else { None }
        } else if let Some(q) = lit.strip_prefix('"') {
            q.find('"').map(|j| json!(&q[..j]))
        } else if lit.starts_with("true") || lit.starts_with("false") {
            Some(json!(lit.starts_with("true")))
        } else {
            let n: String = lit.chars().take_while(|c| c.is_ascii_digit() || *c == '.' || *c == '-').collect();
            n.parse::<f64>().ok().map(|n| json!(match op { ">" => n + 1.0, "<" => n - 1.0, _ => n }))
        };
        if let (false, Some(v)) = (key.is_empty(), value) { data.entry(key).or_insert(v); }
    }
    Value::Object(data).to_string()
}
