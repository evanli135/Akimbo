//! # Host API
//!
//! What an embedder (the editor via wasm, or the headless simulator) uses to
//! drive the kernel: load a scene, register sprites, feed input, step time,
//! render, and read back state and events.

use crate::api::TILE_PX;
use crate::input::InputState;
use crate::math::Vec2;
use crate::render::{self, Clip, Frame, Sprite, View};
pub use crate::sim::Registry;
use crate::world::{Event, Level, Value, World};
use crate::{check, scene, sim};
use serde_json::json;
use std::collections::HashMap;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Mode {
    /// Frozen world; the editor controls the camera.
    Edit,
    /// Simulating; the stage's Camera controls the view.
    Play,
}

pub struct Engine {
    registry: Registry,
    world: Option<World>,
    sprites: HashMap<String, Sprite>,
    clips: HashMap<String, Clip>,
    input: InputState,
    mode: Mode,
    edit_view: (Vec2, f32),
    frame: Frame,
    events: Vec<Event>,
}

/// Version of the host interface (exports, scene JSON, snapshot). Hosts refuse
/// to drive an engine whose version they weren't built for.
pub const API_VERSION: u32 = 4;

/// Low-res framebuffer: the camera's 1280×720 at 4× pixel scale.
const FB_W: usize = 320;
const FB_H: usize = 180;

impl Engine {
    pub fn new(registry: Registry) -> Self {
        Engine {
            registry,
            world: None,
            sprites: HashMap::new(),
            clips: HashMap::new(),
            input: InputState::default(),
            mode: Mode::Edit,
            edit_view: (Vec2::new(10.0, 12.0), 1.0),
            frame: Frame::new(FB_W, FB_H),
            events: Vec::new(),
        }
    }

    /// Register (or replace) a sprite from straight RGBA bytes.
    pub fn register_sprite(&mut self, name: &str, w: usize, h: usize, rgba: &[u8]) {
        if rgba.len() >= w * h * 4 {
            self.sprites.insert(name.to_string(), Sprite { w, h, rgba: rgba[..w * h * 4].to_vec() });
        }
    }

    /// Register an animation clip `<sheet>@<clip>` whose frames are sprites `<sheet>@<clip>#0..frames`.
    pub fn register_clip(&mut self, name: &str, fps: f32, frames: usize, looped: bool) {
        self.clips.insert(name.to_string(), Clip { fps: fps.max(0.0), frames, looped });
        let sets = self.clip_sets();
        if let Some(w) = self.world.as_mut() { w.clip_sets = sets; }
    }

    /// Clip names per sheet, from the registered `<sheet>@<clip>` clips.
    fn clip_sets(&self) -> HashMap<String, Vec<String>> {
        let mut out: HashMap<String, Vec<String>> = HashMap::new();
        for name in self.clips.keys() {
            if let Some((sheet, clip)) = name.split_once('@') { out.entry(sheet.to_string()).or_default().push(clip.to_string()); }
        }
        for v in out.values_mut() { v.sort(); }
        out
    }

    /// Advance animation clocks only, without simulating (edit mode previews).
    pub fn animate(&mut self, ticks: u32) {
        if let Some(w) = self.world.as_mut() {
            for _ in 0..ticks { crate::sim::advance_animation(w, crate::api::DT); }
        }
    }

    /// Replace the world with a scene (JSON, see ENGINE.md).
    pub fn load_scene(&mut self, json: &str) -> Result<(), String> {
        let mut world = scene::load(json)?;
        world.clip_sets = self.clip_sets();
        check::check(&mut world, self.registry);
        let carried = std::mem::take(&mut world.carried);
        crate::wrap::restore(&mut world, &carried);
        self.world = Some(world);
        self.input.clear();
        self.events.clear();
        Ok(())
    }

    pub fn set_mode(&mut self, mode: Mode) {
        self.mode = mode;
        if mode == Mode::Edit { self.input.clear(); }
    }
    pub fn mode(&self) -> Mode { self.mode }

    pub fn set_key(&mut self, key: &str, down: bool) {
        self.input.set_key(key, down);
    }

    /// Editor camera (edit mode only): center in tiles and zoom.
    pub fn set_view(&mut self, x: f32, y: f32, zoom: f32) {
        self.edit_view = (Vec2::new(x, y), zoom);
    }

    fn view_tiles(&self) -> Vec2 {
        Vec2::new(FB_W as f32 / TILE_PX, FB_H as f32 / TILE_PX)
    }

    /// Advance `ticks` fixed ticks. No-op in edit mode.
    pub fn step(&mut self, ticks: u32) {
        if self.mode != Mode::Play { return; }
        let view = self.view_tiles();
        let Some(world) = self.world.as_mut() else { return };
        for _ in 0..ticks {
            sim::tick(world, &mut self.input, view, &mut self.events);
        }
    }

    fn view(&self) -> View {
        let (center, zoom) = match (&self.world, self.mode) {
            (Some(w), Mode::Play) => w
                .entities
                .iter()
                .find(|e| e.is("Camera"))
                .map(|c| (c.position(), c.num_or("zoom", 1.0)))
                // No camera: follow whatever costs a life (the player, usually), else any body.
                .or_else(|| w.entities.iter().find(|e| crate::caps::uses_lives(e) && !e.hidden()).or_else(|| w.entities.iter().find(|e| e.is("Body") && !e.hidden())).map(|p| (p.position(), 1.0)))
                .unwrap_or(self.edit_view),
            _ => self.edit_view,
        };
        View::new(center, zoom, &self.frame)
    }

    /// Draw the current frame and return its RGBA pixels.
    pub fn render(&mut self) -> &[u8] {
        let view = self.view();
        match &self.world {
            Some(w) => render::render(w, &self.sprites, &self.clips, &mut self.frame, &view),
            None => self.frame.px.fill(0),
        }
        &self.frame.px
    }

    pub fn frame_size(&self) -> (usize, usize) {
        (self.frame.w, self.frame.h)
    }

    /// JSON: view transform, entity boxes, live fields, faults, unimplemented behaviors.
    pub fn snapshot(&self) -> String {
        let view = self.view();
        let Some(w) = &self.world else { return json!({ "loaded": false }).to_string() };
        let entities: Vec<_> = w
            .entities
            .iter()
            .filter(|e| !e.chain.is_empty())
            .map(|e| {
                let (min, max) = e.rect();
                let p = e.position();
                let mut o = json!({ "id": e.ext_id, "position": [p.x, p.y], "rect": [min.x, min.y, max.x, max.y], "hidden": e.hidden() });
                if e.is("Body") {
                    let v = e.vec2("velocity");
                    o["velocity"] = json!([v.x, v.y]);
                    o["grounded"] = json!(e.grounded);
                }
                if let Some(Value::Num(h)) = e.get("health") { o["health"] = json!(h); }
                o["animation"] = json!(e.anim_clip);
                if !e.wraps.is_empty() {
                    o["class"] = json!(e.chain.first());
                    o["wraps"] = json!(e.wraps.iter().map(|w| json!({ "class": w.class, "left": if w.left.is_finite() { json!(w.left) } else { json!(null) } })).collect::<Vec<_>>());
                }
                // Live field values for the Inspector (long text like tile grids left out).
                let fields: serde_json::Map<String, serde_json::Value> = e
                    .fields
                    .iter()
                    .filter_map(|(k, v)| {
                        let j = match v {
                            Value::Num(n) => json!(n),
                            Value::Bool(b) => json!(b),
                            Value::Text(t) if t.len() <= 400 => json!(t),
                            Value::Text(_) => return None,
                            Value::Vec2(p) => json!([p.x, p.y]),
                            Value::Ref(r) => json!({ "ref": r.map(|i| w.entities[i].ext_id.clone()) }),
                            Value::List(xs) => json!({ "list": xs.iter().map(|x| match x { Value::Num(n) => json!(n), Value::Text(t) => json!(t), _ => json!(null) }).collect::<Vec<_>>() }),
                        };
                        Some((k.clone(), j))
                    })
                    .collect();
                o["fields"] = serde_json::Value::Object(fields);
                o
            })
            .collect();
        let faults: Vec<_> = w
            .faults
            .iter()
            .map(|f| json!({ "kind": f.kind, "entity": w.entities[f.entity].ext_id, "behavior": f.behavior, "message": f.message, "tick": f.tick }))
            .collect();
        let diagnostics: Vec<_> = w
            .diagnostics
            .iter()
            .map(|d| json!({
                "level": if d.level == Level::Error { "error" } else { "warning" },
                "code": d.code,
                "entity": w.entities[d.entity].ext_id,
                "behavior": d.behavior,
                "message": d.message,
                "count": d.count,
            }))
            .collect();
        json!({
            "loaded": true,
            "stage": w.stage.name,
            "mode": if self.mode == Mode::Play { "play" } else { "edit" },
            "time": w.time,
            "tick": w.tick,
            "view": { "center": [view.center.x, view.center.y], "zoom": view.zoom, "scale": view.scale, "origin": [view.origin.x, view.origin.y], "frame": [self.frame.w, self.frame.h] },
            "entities": entities,
            "faults": faults,
            "unimplemented": w.unimplemented,
            "diagnostics": diagnostics,
        })
        .to_string()
    }

    /// How many times each behavior's code has run since the scene loaded, by key.
    pub fn behavior_runs(&self) -> std::collections::BTreeMap<String, u64> {
        self.world.as_ref().map(|w| w.ran.iter().map(|(k, n)| (k.clone(), *n)).collect()).unwrap_or_default()
    }

    /// Every behavior key the scene's nodes and their forms carry (implemented or not).
    pub fn behavior_keys(&self) -> std::collections::BTreeSet<String> {
        let mut keys = std::collections::BTreeSet::new();
        if let Some(w) = &self.world {
            for e in &w.entities {
                keys.extend(e.behaviors.iter().map(|b| b.key.clone()));
                for f in &e.forms { keys.extend(f.behaviors.iter().map(|b| b.key.clone())); }
            }
        }
        keys
    }

    /// The input names the scene binds, each with its keys (Keyboard `bindings`).
    pub fn bindings(&self) -> std::collections::BTreeMap<String, Vec<String>> {
        self.world.as_ref().map(|w| w.bindings.iter().map(|(k, v)| (k.clone(), v.clone())).collect()).unwrap_or_default()
    }

    /// Deliver an event to the node `to` (its scene id) on the next tick, as if sent by no one,
    /// with `data` a JSON object of numbers, bools and text. For verification and tests, which
    /// must make event-triggered code run when nothing in a short scripted play would send it
    /// (a pickup far away, a hit from an enemy that never arrives). False if there's no such node.
    pub fn send(&mut self, to: &str, name: &str, data: &str) -> bool {
        let Some(w) = self.world.as_mut() else { return false };
        let Some(id) = w.entities.iter().position(|e| e.ext_id == to) else { return false };
        let mut ev = Event::new(name, None, Some(id));
        if let Ok(serde_json::Value::Object(m)) = serde_json::from_str::<serde_json::Value>(data) {
            for (k, v) in m {
                let v = match v {
                    serde_json::Value::Number(n) => Value::Num(n.as_f64().unwrap_or(0.0) as f32),
                    serde_json::Value::Bool(b) => Value::Bool(b),
                    serde_json::Value::String(s) => Value::Text(s),
                    _ => continue,
                };
                ev = ev.with(&k, v);
            }
        }
        w.pending.push(ev);
        true
    }

    /// JSON array of events emitted since the last drain.
    pub fn drain_events(&mut self) -> String {
        let w = self.world.as_ref();
        let ext = |id: Option<usize>| id.and_then(|i| w.map(|w| w.entities[i].ext_id.clone()));
        let data = |e: &Event| -> serde_json::Map<String, serde_json::Value> {
            e.data
                .iter()
                .map(|(k, v)| {
                    let j = match v { Value::Num(n) => json!(n), Value::Bool(b) => json!(b), Value::Text(t) => json!(t), Value::Vec2(p) => json!([p.x, p.y]), Value::Ref(_) | Value::List(_) => json!(null) };
                    (k.clone(), j)
                })
                .collect()
        };
        let list: Vec<_> = self.events.drain(..).map(|e| json!({ "name": e.name, "source": ext(e.source), "target": ext(e.target), "data": data(&e) })).collect();
        serde_json::Value::Array(list).to_string()
    }
}
