//! Replay a scene JSON headlessly: `cargo run --example replay -- scene.json [ticks] [key]`
use akimbo_kernel::host::{Engine, Mode};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let src = std::fs::read_to_string(&args[1]).expect("scene file");
    let ticks: u32 = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(60);
    let mut e = Engine::new(akimbo_behaviors::lookup);
    e.load_scene(&src).expect("loads");
    e.set_mode(Mode::Play);
    if let Some(k) = args.get(3) { e.set_key(k, true); }
    e.step(ticks);
    let snap: serde_json::Value = serde_json::from_str(&e.snapshot()).unwrap();
    println!("tick {} unimplemented {} faults {}", snap["tick"], snap["unimplemented"], snap["faults"].as_array().map(|a| a.len()).unwrap_or(0));
    for ent in snap["entities"].as_array().unwrap() {
        if ent.get("velocity").is_some() { println!("{} pos {} vel {} grounded {}", ent["id"], ent["position"], ent["velocity"], ent["grounded"]); }
    }
}
