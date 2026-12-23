//! Runs the behavior gate (src/gate.rs) on every agent file before the crate
//! compiles, so no build of the engine (Ship, `cargo test`, the wasm, CI) can
//! include a behavior that steps outside the API. See gate.rs for the rules.

#[path = "src/gate.rs"]
#[allow(dead_code)]
mod gate;

use std::path::{Path, PathBuf};

fn main() {
    let nodes = Path::new("src/nodes");
    println!("cargo:rerun-if-changed=src/nodes");
    println!("cargo:rerun-if-changed=src/gate.rs");
    let mut files = Vec::new();
    collect(nodes, &mut files);
    files.sort();
    let mut failed = 0;
    for f in &files {
        let src = std::fs::read_to_string(f).unwrap_or_else(|e| panic!("can't read {}: {e}", f.display()));
        if let Err(vs) = gate::check(&src) {
            failed += 1;
            for v in vs {
                eprintln!("error: {}:{}: {}", f.display(), v.line, v.message);
            }
        }
    }
    if failed > 0 {
        eprintln!("\nThe behavior gate rejected {failed} file(s). A behavior may only use the Akimbo API (src/gate.rs lists what's allowed).");
        std::process::exit(1);
    }
}

/// Every agent-written file: `.rs` files under src/nodes, except the generated `mod.rs` files.
fn collect(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for e in entries.flatten() {
        let p = e.path();
        if p.is_dir() {
            collect(&p, out);
        } else if p.extension().is_some_and(|x| x == "rs") && p.file_name().is_some_and(|n| n != "mod.rs") {
            out.push(p);
        }
    }
}
