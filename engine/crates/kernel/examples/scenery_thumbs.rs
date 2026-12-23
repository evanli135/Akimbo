//! Render each built-in scenery as a still picture, for the editor's scenery picker.
//!
//!   cargo run -p akimbo-kernel --example scenery_thumbs -- <out_dir>
//!
//! Writes `<style>.ppm` (320×180, the engine's frame) per style, tinted with the
//! Stage's default background. Convert to PNG with any image tool.

use akimbo_kernel::host::Engine;
use std::fs;
use std::path::PathBuf;

fn main() {
    let out = PathBuf::from(std::env::args().nth(1).unwrap_or_else(|| ".".into()));
    fs::create_dir_all(&out).expect("output dir");
    for style in ["Twilight", "Cavern"] {
        let scene = format!(
            r##"{{ "stage": {{ "name": "Thumb", "bounds": [40, 24], "background": "#1b2547", "scenery": {{ "style": "{style}", "parallax": 1, "hidden": [] }} }},
                 "entities": [] }}"##
        );
        let mut e = Engine::new(|_| None);
        e.load_scene(&scene).expect("scene loads");
        let (w, h) = e.frame_size();
        let rgba = e.render().to_vec();
        let mut ppm = format!("P6\n{w} {h}\n255\n").into_bytes();
        for px in rgba.chunks(4) { ppm.extend_from_slice(&px[..3]); }
        let path = out.join(format!("{}.ppm", style.to_lowercase()));
        fs::write(&path, ppm).expect("write");
        println!("{}", path.display());
    }
}
