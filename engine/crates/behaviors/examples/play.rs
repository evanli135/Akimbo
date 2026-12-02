//! Drive a scene headlessly with scripted input and print event counts, every
//! fault and checkpoint break: `cargo run --example play -- scene.json [seconds] [sheet@clip ...]`
//!
//! Input script: hold right, jump every 0.8 s, turn around every 4 s.
use akimbo_kernel::host::{Engine, Mode};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let src = std::fs::read_to_string(&args[1]).expect("scene file");
    let secs: u32 = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(20);
    let mut e = Engine::new(akimbo_behaviors::lookup);
    for clip in &args[3.min(args.len())..] { e.register_clip(clip, 4.0, 1, true); }
    e.load_scene(&src).expect("loads");
    e.set_mode(Mode::Play);
    let mut right = true;
    let mut counts: std::collections::BTreeMap<String, u32> = Default::default();
    for t in 0..secs * 60 {
        if t % 240 == 0 { right = !right; e.set_key("ArrowLeft", !right); e.set_key("ArrowRight", right); }
        e.set_key("Space", t % 48 < 6);
        e.step(1);
        let evs: serde_json::Value = serde_json::from_str(&e.drain_events()).unwrap();
        for ev in evs.as_array().unwrap() { *counts.entry(ev["name"].as_str().unwrap_or("").to_string()).or_default() += 1; }
    }
    println!("events: {counts:?}");
    let snap: serde_json::Value = serde_json::from_str(&e.snapshot()).unwrap();
    for d in snap["diagnostics"].as_array().unwrap() { println!("load  {} {} {}", d["code"], d["behavior"], d["message"]); }
    for f in snap["faults"].as_array().unwrap() { println!("t{:<5} {:10} {:14} {:16} {}", f["tick"], f["kind"].as_str().unwrap(), f["entity"].as_str().unwrap(), f["behavior"].as_str().unwrap(), f["message"].as_str().unwrap()); }
}
