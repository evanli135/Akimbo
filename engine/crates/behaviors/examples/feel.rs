//! Game-feel diagnostics: `cargo run --example feel -- scene.json`
//! Scripts a run/jump/turn sequence and reports camera and collision jitter.
use akimbo_kernel::host::{Engine, Mode};
use serde_json::Value;

fn player(s: &Value) -> Value {
    s["entities"].as_array().unwrap().iter().find(|e| e.get("velocity").is_some() && e["health"].is_number()).cloned().unwrap()
}

fn main() {
    let src = std::fs::read_to_string(std::env::args().nth(1).expect("scene")).unwrap();
    let mut e = Engine::new(akimbo_behaviors::lookup);
    e.load_scene(&src).unwrap();
    e.set_mode(Mode::Play);
    // (tick, key, down)
    let script: &[(u32, &str, bool)] = &[
        (10, "ArrowRight", true), (70, " ", true), (72, " ", false), (150, "ArrowRight", false),
        (160, "ArrowLeft", true), (175, "ArrowLeft", false), (180, "ArrowRight", true),
        (200, " ", true), (230, " ", false), (330, "ArrowRight", false),
    ];
    let (mut prev_sx, mut prev_dsx, mut prev_cx, mut prev_dcx) = (None::<f64>, 0.0f64, None::<f64>, 0.0f64);
    let (mut screen_rev, mut cam_rev, mut cam_steps) = (0, 0, Vec::new());
    let mut jumps = 0;
    let mut was_grounded = true;
    for t in 0..400u32 {
        for (at, k, d) in script { if *at == t { e.set_key(k, *d); } }
        e.step(1);
        e.render();
        let s: Value = serde_json::from_str(&e.snapshot()).unwrap();
        let p = player(&s);
        let o = &s["view"]["origin"];
        let sc = s["view"]["scale"].as_f64().unwrap();
        let px = p["position"][0].as_f64().unwrap();
        // what the renderer does: blit x = round(p*scale - origin)
        let sx = (px * sc - o[0].as_f64().unwrap()).round();
        let cx = o[0].as_f64().unwrap();
        if let Some(ps) = prev_sx {
            let d = sx - ps;
            if d != 0.0 && prev_dsx != 0.0 && d.signum() != prev_dsx.signum() { screen_rev += 1; }
            if d != 0.0 { prev_dsx = d; }
        }
        if let Some(pc) = prev_cx {
            let d = cx - pc;
            cam_steps.push(d);
            if d != 0.0 && prev_dcx != 0.0 && d.signum() != prev_dcx.signum() { cam_rev += 1; }
            if d != 0.0 { prev_dcx = d; }
        }
        let g = p["grounded"].as_bool().unwrap();
        if was_grounded && !g && p["velocity"][1].as_f64().unwrap() < 0.0 { jumps += 1; }
        was_grounded = g;
        prev_sx = Some(sx);
        prev_cx = Some(cx);
    }
    let max_step = cam_steps.iter().fold(0.0f64, |m, d| m.max(d.abs()));
    let mut accel = 0.0f64;
    for w in cam_steps.windows(2) { accel = accel.max((w[1] - w[0]).abs()); }
    println!("player screen-x reversals: {screen_rev}");
    println!("camera direction reversals: {cam_rev}");
    println!("camera max step: {max_step} px/tick, max step change: {accel} px");
    println!("jumps taken: {jumps} (2 presses scripted)");
}
