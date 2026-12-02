//! The world: entities, fields, tiles and events. Private to the kernel.

use crate::math::Vec2;
use std::collections::HashMap;

pub type EntityId = usize;

/// A field value. Mirrors the editor's FieldValue.
#[derive(Clone, Debug, PartialEq)]
pub enum Value {
    Num(f32),
    Bool(bool),
    Vec2(Vec2),
    Text(String),
    Ref(Option<EntityId>),
}

#[derive(Clone, Debug)]
pub enum Trigger {
    Tick,
    Event(String),
    Touch(String),
    Every(f32),
    Enter,
}

/// A clamp bound: its source text (for messages) and its tree, if it parsed.
#[derive(Clone, Debug)]
pub struct Bound {
    pub text: String,
    pub expr: Option<crate::expr::Expr>,
}

#[derive(Clone, Debug)]
pub struct Clamp {
    pub field: String,
    pub min: Bound,
    pub max: Bound,
}

/// When a checkpoint is evaluated.
#[derive(Clone, Debug, PartialEq)]
pub enum CheckWhen {
    /// After every tick.
    Always,
    /// In a tick where this event is delivered (before behaviors run).
    On(String),
    /// Right after this behavior's delta is applied.
    After,
}

/// A checkpoint: state that must hold. Verified, not enforced: a broken
/// checkpoint is reported against its behavior, nothing is rolled back.
#[derive(Clone, Debug)]
pub struct Check {
    pub when: CheckWhen,
    /// The English condition, for reports.
    pub text: String,
    pub expr: crate::expr::Expr,
}

/// The parts of a behavior's contract the kernel enforces at runtime.
#[derive(Clone, Debug)]
pub struct BehaviorSpec {
    /// "<OwnerClass>.<Name>", the lookup key for an implementation.
    pub key: String,
    pub trigger: Trigger,
    pub reads: Vec<String>,
    pub writes: Vec<String>,
    pub emits: Vec<String>,
    pub clamps: Vec<Clamp>,
    pub cooldown: f32,
    /// Trigger condition (`on Hit, only when event.height is at least 0.7`): the
    /// kernel runs the behavior only when it holds. None = always.
    pub when: Option<Bound>,
    /// `budget` rule: most behavior-API calls per run (None = no cap).
    pub budget: Option<u32>,
    /// Hash of the editor's full contract (for the `outdated` check).
    pub contract: String,
    /// Hash of the code the last ship verified for this contract (for the `unverified` check).
    pub verified_code: Option<String>,
    pub checks: Vec<Check>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Layer {
    Background,
    Solid,
    OneWay,
    Foreground,
}

/// How a block meets a body (ENGINE.md, "Blocks").
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Collision {
    /// Blocks from every side.
    Solid,
    /// Can be landed on from above; passed through from below and the sides.
    OneWay,
    /// Never blocks (decoration, or a hazard you walk through).
    Passable,
}

/// One block type in a tilemap's palette: a Block class with its values resolved by the editor.
#[derive(Clone, Debug)]
pub struct BlockDef {
    pub name: String,
    pub collision: Collision,
    /// Traction underfoot: 1 = normal, near 0 = ice (velocity changes are scaled by it).
    pub friction: f32,
    /// Launch height (tiles) when a body lands on it; 0 = none.
    pub bounce: f32,
    /// Damage to bodies on a team that touch it.
    pub damage: f32,
    /// Hit from below by the player: breaks (unless it has drops left).
    pub breakable: bool,
    /// Cell value it turns into once used (0 = stays as it is).
    pub becomes: u8,
    /// Sprite to draw; None = the tilemap's terrain style.
    pub sprite: Option<String>,
    /// A lock block: a held Key whose `opens` matches opens it ("" = not a lock).
    pub lock: String,
}

impl BlockDef {
    pub fn ground() -> Self {
        BlockDef { name: "Ground".into(), collision: Collision::Solid, friction: 1.0, bounce: 0.0, damage: 0.0, breakable: false, becomes: 0, sprite: None, lock: String::new() }
    }
}

#[derive(Clone, Debug)]
pub struct TileGrid {
    pub w: usize,
    pub h: usize,
    /// 0 = empty; n = `palette[n - 1]`.
    pub cells: Vec<u8>,
    pub layer: Layer,
    pub collides: bool,
    pub style: String,
    /// Never empty (the loader adds Ground when the scene gives none).
    pub palette: Vec<BlockDef>,
    /// Hidden entities waiting inside a cell (local coordinates), popped one per bump.
    pub drops: HashMap<(i32, i32), Vec<EntityId>>,
}

impl TileGrid {
    pub fn at(&self, x: i32, y: i32) -> u8 {
        if x < 0 || y < 0 || x as usize >= self.w || y as usize >= self.h { return 0; }
        self.cells[y as usize * self.w + x as usize]
    }

    pub fn set(&mut self, x: i32, y: i32, v: u8) {
        if x < 0 || y < 0 || x as usize >= self.w || y as usize >= self.h { return; }
        self.cells[y as usize * self.w + x as usize] = v;
    }

    /// The block for a cell value (None for empty).
    pub fn block(&self, v: u8) -> Option<&BlockDef> {
        if v == 0 { return None; }
        self.palette.get(v as usize - 1).or_else(|| self.palette.first())
    }
}

/// A block a body meets: which tilemap, which cell (local), and its definition.
pub struct CellHit<'a> {
    pub map: EntityId,
    pub local: (i32, i32),
    pub block: &'a BlockDef,
}

#[derive(Clone, Debug)]
pub struct Entity {
    pub id: EntityId,
    pub ext_id: String,
    pub name: String,
    pub chain: Vec<String>,
    pub parent: Option<EntityId>,
    pub children: Vec<EntityId>,
    pub sprite: Option<String>,
    pub fields: HashMap<String, Value>,
    pub behaviors: Vec<BehaviorSpec>,
    pub tiles: Option<TileGrid>,
    // runtime state owned by the kernel
    pub timers: Vec<f32>,
    pub cooldowns: Vec<f32>,
    pub grounded: bool,
    pub air_time: f32,
    pub spawn: Vec2,
    pub face_left: bool,
    /// Clip currently playing (mirrors the `animation` field) and seconds into it.
    pub anim_clip: String,
    pub anim_time: f32,
    /// Per behavior: the implementation to run, or None if it is unshipped or failed its load checks.
    pub slots: Vec<Option<crate::api::BehaviorFn>>,
    /// Per behavior, per checkpoint: did it hold last time it was evaluated (reports are edge-triggered).
    pub holding: Vec<Vec<bool>>,
    // Combat (combat.rs), kernel-owned:
    /// Seconds left of invincibility after a hit (the body blinks).
    pub iframes: f32,
    /// Seconds left of silent invincibility (after a stomp).
    pub grace: f32,
    pub attack_cd: f32,
    /// Seconds left showing the attack hitbox.
    pub attack_flash: f32,
    /// Health at stage start (for `Respawn`).
    pub spawn_health: f32,
    /// Horizontal velocity before this tick's behaviors ran (ice scales the change from it).
    pub last_vx: f32,
}

impl Entity {
    /// True when this entity's class chain contains `class`.
    pub fn is(&self, class: &str) -> bool {
        self.chain.iter().any(|c| c == class)
    }

    /// Read a field or a sub-field path like `velocity.x`.
    pub fn get(&self, path: &str) -> Option<Value> {
        if let Some(v) = self.fields.get(path) { return Some(v.clone()); }
        let (root, part) = path.split_once('.')?;
        match self.fields.get(root)? {
            Value::Vec2(v) => match part {
                "x" => Some(Value::Num(v.x)),
                "y" => Some(Value::Num(v.y)),
                _ => None,
            },
            _ => None,
        }
    }

    pub fn num(&self, path: &str) -> f32 {
        match self.get(path) {
            Some(Value::Num(n)) => n,
            Some(Value::Bool(b)) => if b { 1.0 } else { 0.0 },
            _ => 0.0,
        }
    }
    pub fn num_or(&self, path: &str, d: f32) -> f32 {
        match self.get(path) { Some(Value::Num(n)) => n, _ => d }
    }
    pub fn boolean(&self, path: &str) -> bool {
        matches!(self.get(path), Some(Value::Bool(true)))
    }
    pub fn vec2(&self, path: &str) -> Vec2 {
        match self.get(path) { Some(Value::Vec2(v)) => v, _ => Vec2::ZERO }
    }
    pub fn vec2_or(&self, path: &str, d: Vec2) -> Vec2 {
        match self.get(path) { Some(Value::Vec2(v)) => v, _ => d }
    }
    pub fn text(&self, path: &str) -> String {
        match self.get(path) { Some(Value::Text(s)) => s, _ => String::new() }
    }

    /// Write a field or sub-field path. Returns false if the path doesn't fit.
    pub fn set(&mut self, path: &str, v: Value) -> bool {
        if self.fields.contains_key(path) || !path.contains('.') {
            self.fields.insert(path.to_string(), v);
            return true;
        }
        let Some((root, part)) = path.split_once('.') else { return false };
        let Value::Num(n) = v else { return false };
        match self.fields.get_mut(root) {
            Some(Value::Vec2(vec)) => {
                match part { "x" => vec.x = n, "y" => vec.y = n, _ => return false }
                true
            }
            _ => false,
        }
    }

    pub fn position(&self) -> Vec2 {
        self.vec2("position")
    }

    /// Collision/touch box size in tiles, by class.
    pub fn size(&self) -> Vec2 {
        if self.is("Body") { return self.vec2_or("size", Vec2::new(0.8, 1.0)); }
        if self.is("Collectible") { let r = self.num_or("radius", 0.4); return Vec2::new(r * 2.0, r * 2.0); }
        if self.is("Goal") || self.is("Area") { return self.vec2_or("size", Vec2::new(1.0, 1.0)); }
        // A possession lying in the world: a pickup zone. An Inventory is never touched.
        if self.is("Possession") && !self.is("Inventory") { let r = self.num_or("pickup_radius", 0.5); return Vec2::new(r * 2.0, r * 2.0); }
        Vec2::ZERO
    }

    /// Axis-aligned box (min, max). `position` is the bottom-center.
    pub fn rect(&self) -> (Vec2, Vec2) {
        let p = self.position();
        let s = self.size();
        (Vec2::new(p.x - s.x / 2.0, p.y - s.y), Vec2::new(p.x + s.x / 2.0, p.y))
    }

    /// The clip this entity asks for: its `animation` field, or `idle`.
    pub fn animation(&self) -> String {
        match self.get("animation") {
            Some(Value::Text(s)) if !s.is_empty() => s,
            _ => "idle".into(),
        }
    }

    /// Hidden from drawing and touching.
    pub fn hidden(&self) -> bool {
        matches!(self.get("visible"), Some(Value::Bool(false))) || self.boolean("collected")
    }
}

/// Something that happened, with optional named data (`Hit` carries `amount`,
/// `kind`, `height`, `side`). Which data an event may carry is declared up front
/// (`World::event_data`), like a contract for the event itself.
#[derive(Clone, Debug)]
pub struct Event {
    pub name: String,
    pub source: Option<EntityId>,
    pub target: Option<EntityId>,
    pub data: Vec<(String, Value)>,
}

impl Event {
    pub fn new(name: impl Into<String>, source: Option<EntityId>, target: Option<EntityId>) -> Self {
        Event { name: name.into(), source, target, data: Vec::new() }
    }
    pub fn with(mut self, key: &str, v: Value) -> Self {
        self.data.push((key.into(), v));
        self
    }
    pub fn get(&self, key: &str) -> Option<&Value> {
        self.data.iter().find(|(k, _)| k == key).map(|(_, v)| v)
    }
}

/// The type of one piece of event data.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum DataKind {
    Num,
    Bool,
    Text,
    Vec2,
}

impl DataKind {
    pub fn parse(s: &str) -> Option<DataKind> {
        Some(match s {
            "number" | "num" => DataKind::Num,
            "bool" => DataKind::Bool,
            "text" => DataKind::Text,
            "vec2" => DataKind::Vec2,
            _ => return None,
        })
    }
    pub fn name(self) -> &'static str {
        match self { DataKind::Num => "number", DataKind::Bool => "bool", DataKind::Text => "text", DataKind::Vec2 => "vec2" }
    }
    pub fn of(v: &Value) -> Option<DataKind> {
        Some(match v { Value::Num(_) => DataKind::Num, Value::Bool(_) => DataKind::Bool, Value::Text(_) => DataKind::Text, Value::Vec2(_) => DataKind::Vec2, Value::Ref(_) => return None })
    }
    /// What a declared piece of data reads as when the emitter didn't set it.
    pub fn zero(self) -> Value {
        match self { DataKind::Num => Value::Num(0.0), DataKind::Bool => Value::Bool(false), DataKind::Text => Value::Text(String::new()), DataKind::Vec2 => Value::Vec2(Vec2::ZERO) }
    }
}

/// Declared data per event name.
pub type EventData = HashMap<String, Vec<(String, DataKind)>>;

/// Data the kernel's own events carry (ENGINE.md, "Combat").
pub fn builtin_event_data() -> EventData {
    use DataKind::*;
    let hit = vec![("amount".to_string(), Num), ("kind".to_string(), Text), ("height".to_string(), Num), ("side".to_string(), Num)];
    HashMap::from([
        ("Hit".to_string(), hit.clone()),
        ("Stomped".to_string(), hit),
        ("Damage".to_string(), vec![("amount".to_string(), Num)]),
        ("Died".to_string(), vec![]),
    ])
}

#[derive(Clone, Debug)]
pub struct Fault {
    /// `scope` (an undeclared read/write/emit, delta dropped) or `checkpoint` (a condition broke).
    pub kind: &'static str,
    pub entity: EntityId,
    pub behavior: String,
    pub message: String,
    pub tick: u64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Level {
    /// The behavior is switched off until it is fixed.
    Error,
    /// The behavior runs, but probably not as intended.
    Warning,
}

/// A load-time finding about a behavior's contract (see `check.rs`).
#[derive(Clone, Debug)]
pub struct Diagnostic {
    pub level: Level,
    /// Stable machine-readable kind: `stale`, `unknown-field`, `two-writers`, `bad-rule`, `unknown-read`, `dead-trigger`, `new-field`.
    pub code: &'static str,
    /// First entity it was found on.
    pub entity: EntityId,
    pub behavior: String,
    pub message: String,
    /// How many entities share this finding (instances of the same class).
    pub count: usize,
}

#[derive(Clone, Debug)]
pub struct Stage {
    pub name: String,
    pub gravity: f32,
    pub terminal: f32,
    pub bounds: Vec2,
    pub background: [u8; 3],
}

#[derive(Clone, Debug)]
pub struct World {
    pub stage: Stage,
    pub entities: Vec<Entity>,
    pub bindings: HashMap<String, Vec<String>>,
    pub time: f32,
    pub tick: u64,
    /// Events to deliver on the next tick.
    pub pending: Vec<Event>,
    /// Pairs (a, b) where a overlaps b, from the end of the last tick.
    pub touches: Vec<(EntityId, EntityId)>,
    pub faults: Vec<Fault>,
    pub unimplemented: Vec<String>,
    pub diagnostics: Vec<Diagnostic>,
    /// Clip names per sprite sheet (`player` → idle, run, …), from the host's registered clips.
    pub clip_sets: HashMap<String, Vec<String>>,
    /// Data each event may carry: the kernel's own plus what the editor declares.
    pub event_data: EventData,
    /// Who holds what, power-ups running, arrows in flight (possession.rs).
    pub possessions: crate::possession::Possessions,
}

impl World {
    /// Is the tile at world point `p` solid (any colliding tilemap)?
    pub fn solid_at(&self, p: Vec2) -> bool {
        self.solid_cell(p.x.floor() as i32, p.y.floor() as i32)
    }

    /// The sprite sheet an entity draws from: its Sprite child's texture if that has clips, else its class sprite.
    pub fn sheet_of(&self, e: &Entity) -> Option<String> {
        let child = e.children.iter().map(|&c| &self.entities[c]).find(|c| c.is("Sprite")).map(|c| c.text("texture"));
        child.filter(|t| self.clip_sets.contains_key(t)).or_else(|| e.sprite.clone())
    }

    /// Clip names available to an entity (`animation is in clips`).
    pub fn clips_for(&self, e: &Entity) -> Vec<String> {
        self.sheet_of(e).and_then(|s| self.clip_sets.get(&s).cloned()).unwrap_or_default()
    }

    /// Every Collectible in the stage has been collected.
    pub fn all_collected(&self) -> bool {
        self.entities.iter().filter(|e| e.is("Collectible")).all(|e| e.boolean("collected"))
    }

    /// Does this entity's box overlap a solid tile (is it stuck inside a wall)?
    pub fn overlaps_solid(&self, e: &Entity) -> bool {
        let (min, max) = e.rect();
        if min == max { return self.solid_at(min); }
        const IN: f32 = 0.01;
        (((min.y + IN).floor() as i32)..=((max.y - IN).floor() as i32))
            .any(|y| (((min.x + IN).floor() as i32)..=((max.x - IN).floor() as i32)).any(|x| self.solid_cell(x, y)))
    }

    /// The block at a world cell, from the first colliding tilemap that has one there.
    pub fn cell(&self, cx: i32, cy: i32) -> Option<CellHit<'_>> {
        for e in &self.entities {
            let Some(t) = &e.tiles else { continue };
            if !t.collides || !matches!(t.layer, Layer::Solid | Layer::OneWay) || e.hidden() { continue; }
            let o = e.position();
            let local = (cx - o.x.floor() as i32, cy - o.y.floor() as i32);
            if let Some(block) = t.block(t.at(local.0, local.1)) {
                return Some(CellHit { map: e.id, local, block });
            }
        }
        None
    }

    /// How the block at a cell collides (a One-Way tilemap layer makes all its blocks one-way).
    pub fn collision_at(&self, cx: i32, cy: i32) -> Option<Collision> {
        let hit = self.cell(cx, cy)?;
        let one_way_layer = self.entities[hit.map].tiles.as_ref().is_some_and(|t| t.layer == Layer::OneWay);
        Some(match hit.block.collision {
            Collision::Solid if one_way_layer => Collision::OneWay,
            c => c,
        })
    }

    /// Blocks from every side (walls, ceilings, being stuck).
    pub fn solid_cell(&self, cx: i32, cy: i32) -> bool {
        self.collision_at(cx, cy) == Some(Collision::Solid)
    }

    /// Can be stood on (solid or one-way).
    pub fn floor_cell(&self, cx: i32, cy: i32) -> bool {
        matches!(self.collision_at(cx, cy), Some(Collision::Solid | Collision::OneWay))
    }
}
