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
    /// Inputs pressed or released on frozen ticks (paused or slowed), for behaviors that
    /// didn't run then: they still see the press on the next live tick.
    latched_pressed: HashSet<String>,
    latched_released: HashSet<String>,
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
        self.latched_pressed.clear();
        self.latched_released.clear();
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

    /// On a frozen tick: remember this tick's edges for the behaviors that wait.
    pub fn latch(&mut self) {
        let names: Vec<String> = self.now.keys().cloned().collect();
        for n in names {
            if self.pressed(&n) { self.latched_pressed.insert(n.clone()); }
            if self.released(&n) { self.latched_released.insert(n); }
        }
    }
    /// After a live tick: those edges have been seen.
    pub fn clear_latch(&mut self) {
        self.latched_pressed.clear();
        self.latched_released.clear();
    }
    /// Pressed this tick, or on a frozen tick since the last live one.
    pub fn pressed_since_live(&self, name: &str) -> bool { self.pressed(name) || self.latched_pressed.contains(name) }
    pub fn released_since_live(&self, name: &str) -> bool { self.released(name) || self.latched_released.contains(name) }

    /// Events this tick: Keyboard.<input>.pressed / released / held, in a fixed order
    /// (by input name), so runs are deterministic.
    pub fn events(&self) -> Vec<String> {
        let mut out = Vec::new();
        let mut names: Vec<&String> = self.now.keys().collect();
        names.sort();
        for name in names {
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
