//! Load a scene JSON and print the kernel's contract diagnostics:
//! `cargo run --example check -- scene.json`
use akimbo_kernel::host::Engine;

fn main() {
    let path = std::env::args().nth(1).expect("usage: check <scene.json>");
    let src = std::fs::read_to_string(&path).expect("scene file");
    let mut e = Engine::new(akimbo_behaviors::lookup);
    if let Err(err) = e.load_scene(&src) { eprintln!("load failed: {err}"); std::process::exit(2); }
    let snap: serde_json::Value = serde_json::from_str(&e.snapshot()).unwrap();
    let diags = snap["diagnostics"].as_array().unwrap();
    println!("{}: {} unshipped {}, {} diagnostics", path, snap["stage"], snap["unimplemented"], diags.len());
    for d in diags {
        println!("  {:7} {:13} {:20} x{} {}", d["level"].as_str().unwrap(), d["code"].as_str().unwrap(), d["behavior"].as_str().unwrap(), d["count"], d["message"].as_str().unwrap());
    }
    if diags.iter().any(|d| d["level"] == "error") { std::process::exit(1); }
}
