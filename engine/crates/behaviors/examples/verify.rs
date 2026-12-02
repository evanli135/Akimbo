//! Headless verification for the governance orchestrator (GOVERNANCE.md).
//!
//! `verify [--clips a@x,b@y] scene.json ...` loads each scene, plays a fixed set of
//! input scripts from a fresh load each time, and prints one JSON report: load
//! diagnostics, plus every fault and checkpoint break grouped by behavior.
use akimbo_kernel::host::{Engine, Mode};
use serde_json::{json, Value};
use std::collections::BTreeMap;

/// (name, seconds, input at tick t → (left, right, jump))
const SCRIPTS: &[(&str, u32, fn(u32) -> (bool, bool, bool))] = &[
    ("idle", 3, |_| (false, false, false)),
    ("run_right", 6, |t| (false, true, t % 48 < 6)),
    ("run_left", 6, |t| (true, false, t % 48 < 6)),
    ("back_and_forth", 12, |t| { let r = (t / 120) % 2 == 0; (!r, r, t % 40 < 10) }),
];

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
        // (kind, behavior, message) → (count, first tick, script)
        let mut faults: BTreeMap<(String, String, String), (u32, u64, String)> = BTreeMap::new();
        for (name, secs, input) in SCRIPTS {
            let mut e = fresh().unwrap();
            e.set_mode(Mode::Play);
            for t in 0..secs * 60 {
                let (l, r, j) = input(t);
                e.set_key("ArrowLeft", l);
                e.set_key("ArrowRight", r);
                e.set_key("Space", j);
                e.step(1);
            }
            let snap: Value = serde_json::from_str(&e.snapshot()).unwrap();
            for f in snap["faults"].as_array().unwrap() {
                let k = (f["kind"].as_str().unwrap_or("").to_string(), f["behavior"].as_str().unwrap_or("").to_string(), f["message"].as_str().unwrap_or("").to_string());
                let entry = faults.entry(k).or_insert((0, f["tick"].as_u64().unwrap_or(0), name.to_string()));
                entry.0 += 1;
            }
        }
        let faults: Vec<Value> = faults
            .into_iter()
            .map(|((kind, behavior, message), (count, tick, script))| json!({ "kind": kind, "behavior": behavior, "message": message, "count": count, "tick": tick, "script": script }))
            .collect();
        scenes.push(json!({
            "file": path,
            "stage": first["stage"],
            "unimplemented": first["unimplemented"],
            "diagnostics": first["diagnostics"],
            "faults": faults,
        }));
    }
    println!("{}", json!({ "scenes": scenes }));
}
