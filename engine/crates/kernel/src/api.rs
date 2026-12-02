//! # Behavior API
//!
//! Everything a behavior implementation may use. A behavior is one function:
//!
//! ```ignore
//! use akimbo_kernel::api::*;
//!
//! pub fn player_move(ctx: &Ctx, me: &Me, out: &mut Out) {
//!     let dir = ctx.axis("left", "right");
//!     out.set_num("velocity.x", dir * me.num("max_speed"));
//! }
//! ```
//!
//! * [`Ctx`] is the world, read-only. Every read is checked against the
//!   contract's `reads` rule; reading something undeclared records a fault.
//! * [`Me`] is the entity running the behavior, read-only. Its own fields are
//!   always readable.
//! * [`Out`] collects the proposed delta. Nothing is applied until the end of
//!   the tick, and only within the contract's `writes` and `emits`.
//!
//! Every call into this API counts as one *op*; a contract's `budget` rule
//! (`uses at most N ops per tick`) caps them per run.
//!
//! A fault (an undeclared read, write or emit, or going over budget) drops this behavior's delta
//! for the tick and is reported to the editor. The rest of the world is
//! unaffected.

use crate::input::InputState;
pub use crate::math::{approach, clamp, lerp, sign, Vec2};
use crate::world::{BehaviorSpec, DataKind, Entity, EntityId, Event, EventData, World};
pub use crate::world::Value;
use std::cell::{Cell, RefCell};

/// The signature every behavior implementation has.
pub type BehaviorFn = fn(&Ctx, &Me, &mut Out);

/// The contract shape an implementation was written against: its fingerprint.
///
/// When a scene loads, the kernel compares this with the behavior's current
/// contract. Any difference (a new trigger, a read or write added or removed)
/// marks the implementation **stale**: it is not run until it is re-shipped
/// against the new contract.
///
/// `trigger` is `"tick"`, `"enter"`, `"every"`, `"event:<Name>"` or `"touch:<Class>"`.
#[derive(Clone, Copy, Debug)]
pub struct Signature {
    pub trigger: &'static str,
    pub reads: &'static [&'static str],
    pub writes: &'static [&'static str],
    pub emits: &'static [&'static str],
}

/// A shipped behavior: the function plus the contract it was written for.
///
/// `contract` and `code` are fingerprints baked in at compile time (both FNV-1a
/// 64, hex): the hash of the full contract the code was shipped for, and the
/// hash of the implementation file itself. The kernel compares them with the
/// editor's contract and with the code the last ship verified (check.rs), so
/// the engine can't silently run code for a different contract, or code that
/// nobody verified.
#[derive(Clone, Copy, Debug)]
pub struct Shipped {
    pub run: BehaviorFn,
    pub signature: Signature,
    pub contract: &'static str,
    pub code: u64,
}

/// FNV-1a 64 over bytes, usable at compile time (`fnv64(include_bytes!("x.rs"))`).
/// Matches `hash()` in the editor (shared/governance.ts), which hashes UTF-8 bytes.
pub const fn fnv64(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    let mut i = 0;
    while i < bytes.len() {
        h ^= bytes[i] as u64;
        h = h.wrapping_mul(0x100000001b3);
        i += 1;
    }
    h
}

/// A fingerprint as the editor writes it: 16 lowercase hex digits.
pub fn hex64(h: u64) -> String {
    format!("{h:016x}")
}

/// Fixed simulation timestep, in seconds.
pub const DT: f32 = 1.0 / 60.0;
/// Pixels per tile in the framebuffer at zoom 1.
pub const TILE_PX: f32 = 16.0;

// ── Ctx ──────────────────────────────────────────────────────────────────────

/// Read-only view of the world, scoped by the contract's `reads` rule.
pub struct Ctx<'a> {
    pub(crate) world: &'a World,
    pub(crate) me: EntityId,
    pub(crate) spec: &'a BehaviorSpec,
    pub(crate) input: &'a InputState,
    pub(crate) other: Option<EntityId>,
    pub(crate) view: Vec2,
    pub(crate) faults: RefCell<Vec<String>>,
    /// Behavior-API calls this run (the `budget` rule's unit), shared with Me, Other and Out.
    pub(crate) ops: &'a Cell<u32>,
    /// For event triggers: the event that fired this run.
    pub(crate) event: Option<&'a Event>,
}

#[inline]
fn count(ops: &Cell<u32>) {
    ops.set(ops.get().saturating_add(1));
}

impl<'a> Ctx<'a> {
    fn allowed(&self, target: &str) -> bool {
        if self.spec.reads.iter().any(|r| r == target) {
            return true;
        }
        self.faults.borrow_mut().push(format!("read `{target}` without declaring it in `reads`"));
        false
    }

    /// Fixed timestep in seconds (1/60).
    pub fn dt(&self) -> f32 { count(self.ops); DT }
    /// Seconds since the stage started.
    pub fn time(&self) -> f32 { count(self.ops); self.world.time }
    /// Ticks since the stage started.
    pub fn tick(&self) -> u64 { count(self.ops); self.world.tick }

    /// Deterministic pseudo-random number in [0, 1), stable per entity, tick and call site seed.
    pub fn rng(&self, seed: u32) -> f32 {
        count(self.ops);
        let mut x = (self.world.tick as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ ((self.me as u64) << 32) ^ seed as u64;
        x ^= x >> 33;
        x = x.wrapping_mul(0xff51_afd7_ed55_8ccd);
        x ^= x >> 33;
        (x >> 40) as f32 / (1u64 << 24) as f32
    }

    // ── input (reads `Keyboard.<name>`) ──

    /// Is the named input held this tick? Needs `Keyboard.<name>` in `reads`.
    pub fn input(&self, name: &str) -> bool {
        count(self.ops);
        self.allowed(&format!("Keyboard.{name}")) && self.input.held(name)
    }
    /// Did the named input go down this tick?
    pub fn pressed(&self, name: &str) -> bool {
        count(self.ops);
        self.allowed(&format!("Keyboard.{name}")) && self.input.pressed(name)
    }
    /// Did the named input go up this tick?
    pub fn released(&self, name: &str) -> bool {
        count(self.ops);
        self.allowed(&format!("Keyboard.{name}")) && self.input.released(name)
    }
    /// Seconds since the named input was last pressed (infinite if never). For input
    /// buffering: `ctx.press_age("jump") <= me.num("jump_buffer")`.
    pub fn press_age(&self, name: &str) -> f32 {
        count(self.ops);
        if !self.allowed(&format!("Keyboard.{name}")) { return f32::INFINITY; }
        self.input.press_age(name, DT)
    }
    /// -1 when `neg` is held, 1 when `pos` is held, 0 for neither or both.
    pub fn axis(&self, neg: &str, pos: &str) -> f32 {
        count(self.ops);
        let n = self.input(neg) as i32 as f32;
        let p = self.input(pos) as i32 as f32;
        p - n
    }

    // ── tiles (reads `Tiles`) ──

    /// Is there a solid tile at world point `p`? Needs `Tiles` in `reads`.
    pub fn solid_at(&self, p: Vec2) -> bool {
        count(self.ops);
        self.allowed("Tiles") && self.world.solid_at(p)
    }
    /// Is any tile in the box [min, max] solid?
    pub fn solid_rect(&self, min: Vec2, max: Vec2) -> bool {
        count(self.ops);
        if !self.allowed("Tiles") { return false; }
        for y in min.y.floor() as i32..=max.y.floor() as i32 {
            for x in min.x.floor() as i32..=max.x.floor() as i32 {
                if self.world.solid_cell(x, y) { return true; }
            }
        }
        false
    }

    // ── other entities ──

    /// The nearest other entity of `class` (or a subclass). Needs `<class>` in `reads`.
    pub fn nearest(&self, class: &str) -> Option<Other<'a>> {
        count(self.ops);
        if !self.allowed(class) { return None; }
        let me = self.world.entities[self.me].position();
        self.world
            .entities
            .iter()
            .filter(|e| e.id != self.me && e.is(class) && !e.hidden())
            .min_by(|a, b| a.position().dist(me).total_cmp(&b.position().dist(me)))
            .map(|e| Other { e, ops: self.ops })
    }

    /// The entity a reference field points at (e.g. a Camera's `follow`). Needs the field name in `reads`.
    pub fn get(&self, ref_field: &str) -> Option<Other<'a>> {
        count(self.ops);
        if !self.allowed(ref_field) { return None; }
        match self.world.entities[self.me].get(ref_field) {
            Some(Value::Ref(Some(id))) => Some(Other { e: &self.world.entities[id], ops: self.ops }),
            _ => None,
        }
    }

    /// For event triggers: the event that fired this run, with its data. Always allowed.
    pub fn event(&self) -> Option<EventView<'a>> {
        count(self.ops);
        self.event.map(|ev| EventView { ev, data: &self.world.event_data, ops: self.ops })
    }

    /// For `touch` triggers: the entity being touched. Always allowed.
    pub fn other(&self) -> Option<Other<'a>> {
        count(self.ops);
        self.other.map(|id| Other { e: &self.world.entities[id], ops: self.ops })
    }

    // ── stage ──

    /// Stage values: `gravity`, `terminal_velocity`, `bounds.x`, `bounds.y`.
    pub fn stage_num(&self, key: &str) -> f32 {
        count(self.ops);
        let s = &self.world.stage;
        match key {
            "gravity" => s.gravity,
            "terminal_velocity" => s.terminal,
            "bounds.x" => s.bounds.x,
            "bounds.y" => s.bounds.y,
            _ => 0.0,
        }
    }

    /// Size of the visible area in tiles at zoom 1 (for cameras).
    pub fn view_size(&self) -> Vec2 { count(self.ops); self.view }
}

// ── Events ───────────────────────────────────────────────────────────────────

/// The event that fired an event trigger: who sent it, to whom, and its data
/// (`Hit` carries `amount`, `kind`, `height`, `side`). Data the event declares but
/// the sender didn't set reads as 0 / false / "".
pub struct EventView<'a> {
    ev: &'a Event,
    data: &'a EventData,
    ops: &'a Cell<u32>,
}

impl EventView<'_> {
    fn get(&self, key: &str) -> Option<Value> {
        count(self.ops);
        self.ev.get(key).cloned().or_else(|| self.data.get(&self.ev.name)?.iter().find(|(k, _)| k == key).map(|(_, kind)| kind.zero()))
    }
    pub fn name(&self) -> &str { &self.ev.name }
    /// The entity that sent it, if any (the attacker for `Hit`).
    pub fn source(&self) -> Option<EntityId> { self.ev.source }
    /// The entity it was sent to, if it was targeted.
    pub fn target(&self) -> Option<EntityId> { self.ev.target }
    pub fn num(&self, key: &str) -> f32 { match self.get(key) { Some(Value::Num(n)) => n, _ => 0.0 } }
    pub fn bool(&self, key: &str) -> bool { matches!(self.get(key), Some(Value::Bool(true))) }
    pub fn text(&self, key: &str) -> String { match self.get(key) { Some(Value::Text(t)) => t, _ => String::new() } }
    pub fn vec2(&self, key: &str) -> Vec2 { match self.get(key) { Some(Value::Vec2(v)) => v, _ => Vec2::ZERO } }
}

// ── Me / Other ───────────────────────────────────────────────────────────────

/// The entity running this behavior. Always readable.
pub struct Me<'a> {
    pub(crate) e: &'a Entity,
    pub(crate) ops: &'a Cell<u32>,
}

/// Another entity, reached through `Ctx::nearest`, `Ctx::get` or `Ctx::other`.
pub struct Other<'a> {
    pub(crate) e: &'a Entity,
    pub(crate) ops: &'a Cell<u32>,
}

macro_rules! readers {
    ($t:ident) => {
        impl<'a> $t<'a> {
            /// Opaque id, usable with `Out::emit_to`.
            pub fn id(&self) -> EntityId { count(self.ops); self.e.id }
            /// Instance name from the editor.
            pub fn name(&self) -> &str { count(self.ops); &self.e.name }
            /// Is this entity of `class` (or a subclass)?
            pub fn is(&self, class: &str) -> bool { count(self.ops); self.e.is(class) }
            /// A numeric field or sub-field (`speed`, `velocity.x`). Missing → 0.
            pub fn num(&self, key: &str) -> f32 { count(self.ops); self.e.num(key) }
            /// A boolean field. Missing → false.
            pub fn bool(&self, key: &str) -> bool { count(self.ops); self.e.boolean(key) }
            /// A vec2 field. Missing → zero.
            pub fn vec2(&self, key: &str) -> Vec2 { count(self.ops); self.e.vec2(key) }
            /// A text or enum field. Missing → "".
            pub fn text(&self, key: &str) -> String { count(self.ops); self.e.text(key) }
            /// Bottom-center position in tiles.
            pub fn position(&self) -> Vec2 { count(self.ops); self.e.position() }
            /// Collision box size in tiles.
            pub fn size(&self) -> Vec2 { count(self.ops); self.e.size() }
            /// Standing on a solid tile (kernel-maintained, Bodies only).
            pub fn grounded(&self) -> bool { count(self.ops); self.e.grounded }
            /// Seconds since last grounded (kernel-maintained, Bodies only).
            pub fn air_time(&self) -> f32 { count(self.ops); self.e.air_time }
        }
    };
}
readers!(Me);
readers!(Other);

impl Me<'_> {
    /// Position when the stage started.
    pub fn spawn(&self) -> Vec2 { count(self.ops); self.e.spawn }
    /// The clip currently playing (the `animation` field, default `idle`).
    pub fn animation(&self) -> String { count(self.ops); self.e.animation() }
    /// Seconds since the current clip started.
    pub fn anim_time(&self) -> f32 { count(self.ops); self.e.anim_time }
}

// ── Out ──────────────────────────────────────────────────────────────────────

/// The delta a behavior proposes. Applied at the end of the tick, within its contract.
pub struct Out<'a> {
    pub(crate) spec: &'a BehaviorSpec,
    pub(crate) writes: Vec<(String, Value)>,
    pub(crate) emits: Vec<Emit>,
    pub(crate) faults: Vec<String>,
    pub(crate) ops: &'a Cell<u32>,
    pub(crate) data: &'a EventData,
}

/// An event a behavior proposes: name, target, data.
pub(crate) type Emit = (String, Option<EntityId>, Vec<(String, Value)>);

impl<'a> Out<'a> {
    pub(crate) fn new(spec: &'a BehaviorSpec, ops: &'a Cell<u32>, data: &'a EventData) -> Self {
        Out { spec, writes: Vec::new(), emits: Vec::new(), faults: Vec::new(), ops, data }
    }

    fn may_write(&mut self, path: &str) -> bool {
        // `writes velocity` covers `velocity.x`; `writes velocity.x` does not cover `velocity`.
        let ok = self.spec.writes.iter().any(|w| w == path || path.starts_with(&format!("{w}.")));
        if !ok { self.faults.push(format!("wrote `{path}` without declaring it in `writes`")); }
        ok
    }

    /// Propose a numeric field or sub-field (`velocity.x`).
    pub fn set_num(&mut self, path: &str, v: f32) {
        count(self.ops);
        if self.may_write(path) { self.writes.push((path.into(), Value::Num(if v.is_finite() { v } else { 0.0 }))); }
    }
    pub fn set_bool(&mut self, path: &str, v: bool) {
        count(self.ops);
        if self.may_write(path) { self.writes.push((path.into(), Value::Bool(v))); }
    }
    pub fn set_vec2(&mut self, path: &str, v: Vec2) {
        count(self.ops);
        if self.may_write(path) { self.writes.push((path.into(), Value::Vec2(v))); }
    }
    pub fn set_text(&mut self, path: &str, v: &str) {
        count(self.ops);
        if self.may_write(path) { self.writes.push((path.into(), Value::Text(v.into()))); }
    }

    /// Switch this entity's animation clip. Shorthand for `set_text("animation", clip)`;
    /// needs `animation` in `writes`. Setting the clip that's already playing is a no-op
    /// for the clock, which only restarts when the clip changes.
    pub fn play(&mut self, clip: &str) {
        self.set_text("animation", clip);
    }

    fn may_emit(&mut self, event: &str) -> bool {
        let ok = self.spec.emits.iter().any(|e| e == event);
        if !ok { self.faults.push(format!("emitted `{event}` without declaring it in `emits`")); }
        ok
    }

    /// Data must be declared for the event, with the declared type.
    fn data_ok(&mut self, event: &str, data: &[(&str, Value)]) -> bool {
        let declared = self.data.get(event);
        for (k, v) in data {
            match declared.and_then(|d| d.iter().find(|(dk, _)| dk == k)) {
                None => {
                    self.faults.push(format!("emitted `{event}` with data `{k}`, which `{event}` doesn't declare"));
                    return false;
                }
                Some((_, kind)) if DataKind::of(v) != Some(*kind) => {
                    self.faults.push(format!("emitted `{event}` with `{k}` as the wrong type (declared {})", kind.name()));
                    return false;
                }
                _ => {}
            }
        }
        true
    }

    fn push_emit(&mut self, event: &str, target: Option<EntityId>, data: &[(&str, Value)]) {
        count(self.ops);
        if self.may_emit(event) && self.data_ok(event, data) {
            self.emits.push((event.into(), target, data.iter().map(|(k, v)| (k.to_string(), v.clone())).collect()));
        }
    }

    /// Broadcast an event to every behavior triggered by it.
    pub fn emit(&mut self, event: &str) { self.push_emit(event, None, &[]); }
    /// Send an event to one entity only.
    pub fn emit_to(&mut self, event: &str, target: EntityId) { self.push_emit(event, Some(target), &[]); }
    /// Broadcast an event with data, e.g. `out.emit_with("Scored", &[("points", Value::Num(10.0))])`.
    /// Each key must be declared for the event (its class's Events tab) with that type.
    pub fn emit_with(&mut self, event: &str, data: &[(&str, Value)]) { self.push_emit(event, None, data); }
    /// Send an event with data to one entity, e.g. hurt a body directly:
    /// `out.emit_to_with("Damage", enemy.id(), &[("amount", Value::Num(2.0))])`.
    pub fn emit_to_with(&mut self, event: &str, target: EntityId, data: &[(&str, Value)]) { self.push_emit(event, Some(target), data); }
}
