//! Raw keys → named inputs (via Keyboard bindings) → pressed/released/held.

use std::collections::{HashMap, HashSet};

#[derive(Default, Debug, Clone)]
pub struct InputState {
    keys: HashSet<String>,
    /// Keys that went down since the last tick, so a tap shorter than a frame still registers.
    tapped: HashSet<String>,
    /// Tick of each input's most recent press (for buffering).
    pressed_at: HashMap<String, u64>,
    tick: u64,
    prev: HashMap<String, bool>,
    now: HashMap<String, bool>,
}

impl InputState {
    pub fn set_key(&mut self, key: &str, down: bool) {
        let k = normalize(key);
        if down {
            self.tapped.insert(k.clone());
            self.keys.insert(k);
        } else {
            self.keys.remove(&k);
        }
    }

    pub fn clear(&mut self) {
        self.keys.clear();
        self.tapped.clear();
        self.pressed_at.clear();
        self.prev.clear();
        self.now.clear();
    }

    /// Resolve named inputs for this tick.
    pub fn update(&mut self, bindings: &HashMap<String, Vec<String>>) {
        self.prev = std::mem::take(&mut self.now);
        self.tick += 1;
        for (name, keys) in bindings {
            let down = keys.iter().any(|k| {
                let k = normalize(k);
                self.keys.contains(&k) || self.tapped.contains(&k)
            });
            self.now.insert(name.clone(), down);
        }
        self.tapped.clear();
        for name in bindings.keys() {
            if self.pressed(name) { self.pressed_at.insert(name.clone(), self.tick); }
        }
    }

    /// Seconds since the input was last pressed (infinite if never).
    pub fn press_age(&self, name: &str, dt: f32) -> f32 {
        self.pressed_at.get(name).map_or(f32::INFINITY, |&t| (self.tick - t) as f32 * dt)
    }

    pub fn held(&self, name: &str) -> bool { *self.now.get(name).unwrap_or(&false) }
    pub fn pressed(&self, name: &str) -> bool { self.held(name) && !*self.prev.get(name).unwrap_or(&false) }
    pub fn released(&self, name: &str) -> bool { !self.held(name) && *self.prev.get(name).unwrap_or(&false) }

    /// Events this tick: Keyboard.<input>.pressed / released / held.
    pub fn events(&self) -> Vec<String> {
        let mut out = Vec::new();
        for name in self.now.keys() {
            if self.pressed(name) { out.push(format!("Keyboard.{name}.pressed")); }
            if self.released(name) { out.push(format!("Keyboard.{name}.released")); }
            if self.held(name) { out.push(format!("Keyboard.{name}.held")); }
        }
        out
    }
}

/// Key names from the editor ("Space", "A", "ArrowLeft") compared case-insensitively.
fn normalize(k: &str) -> String {
    if k == " " { return "space".into(); }
    k.to_ascii_lowercase()
}
