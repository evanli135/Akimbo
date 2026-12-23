//! Scene JSON (host → kernel). See ENGINE.md for the format.

use crate::math::Vec2;
use crate::world::*;
use serde_json::Value as J;
use std::collections::HashMap;

fn num(j: &J, d: f32) -> f32 {
    j.as_f64().map(|v| v as f32).unwrap_or(d)
}

fn vec2(j: &J, d: Vec2) -> Vec2 {
    match j.as_array() {
        Some(a) if a.len() == 2 => Vec2::new(num(&a[0], 0.0), num(&a[1], 0.0)),
        _ => d,
    }
}

fn strings(j: &J) -> Vec<String> {
    j.as_array().map(|a| a.iter().filter_map(|s| s.as_str().map(String::from)).collect()).unwrap_or_default()
}

pub fn parse_color(s: &str) -> [u8; 3] {
    let h = s.trim_start_matches('#');
    if h.len() == 6 && h.is_ascii() {
        let p = |i: usize| u8::from_str_radix(&h[i..i + 2], 16).unwrap_or(0);
        return [p(0), p(2), p(4)];
    }
    [0x1d, 0x2a, 0x52]
}

/// Animation rules: `[{ "clip": "jump", "when": "not grounded", "when_expr": <tree> }]`.
fn anim_rules(j: &J) -> Vec<crate::world::AnimRule> {
    j.as_array().into_iter().flatten().filter_map(|r| {
        let clip = r["clip"].as_str()?.trim().to_string();
        if clip.is_empty() { return None; }
        let text = r["when"].as_str().unwrap_or("").trim().to_string();
        let when = if text.is_empty() { None } else { Some(crate::expr::from_json(&r["when_expr"])) };
        Some(crate::world::AnimRule { clip, text, when })
    }).collect()
}

fn trigger(j: &J) -> Trigger {
    match j["kind"].as_str().unwrap_or("tick") {
        "event" => Trigger::Event(j["event"].as_str().unwrap_or("").to_string()),
        "touch" => Trigger::Touch(j["target"].as_str().unwrap_or("").to_string()),
        "every" => Trigger::Every(num(&j["seconds"], 1.0).max(1.0 / 60.0)),
        "enter" => Trigger::Enter,
        _ => Trigger::Tick,
    }
}

/// Declared event data: `[{ "name": "Crit", "data": [{ "key": "amount", "type": "number" }] }]`,
/// merged over the kernel's own (which can't be redefined).
fn event_data(j: &J) -> EventData {
    let mut out = builtin_event_data();
    for ev in j.as_array().into_iter().flatten() {
        let Some(name) = ev["name"].as_str() else { continue };
        if out.contains_key(name) { continue; }
        let data = ev["data"].as_array().into_iter().flatten().filter_map(|d| Some((d["key"].as_str()?.to_string(), DataKind::parse(d["type"].as_str()?)?))).collect();
        out.insert(name.to_string(), data);
    }
    out
}

/// A clamp bound: the editor sends `min` (text) plus `min_expr` (tree); plain text is parsed as arithmetic.
/// `[{ field, min, max, min_expr?, max_expr? }]`: a behavior's Range rules, or a class's field limits.
fn clamps(j: &J) -> Vec<Clamp> {
    j.as_array()
        .map(|cs| cs.iter().map(|c| Clamp { field: c["field"].as_str().unwrap_or("").to_string(), min: bound(c, "min"), max: bound(c, "max") }).collect())
        .unwrap_or_default()
}

fn bound(c: &J, key: &str) -> Bound {
    let text = match &c[key] { J::String(s) => s.clone(), J::Number(n) => n.to_string(), _ => String::new() };
    let expr = match &c[format!("{key}_expr").as_str()] {
        J::Null => crate::expr::parse_arith(&text),
        tree => crate::expr::from_json(tree).ok(),
    };
    Bound { text, expr }
}

/// Checkpoints: `[{ "when": "always" | "on" | "after", "event"?, "text", "expr": tree }]`. Malformed ones are skipped.
fn checks(j: &J) -> Vec<Check> {
    let Some(list) = j.as_array() else { return Vec::new() };
    list.iter()
        .filter_map(|c| {
            let when = match c["when"].as_str()? {
                "always" => CheckWhen::Always,
                "after" => CheckWhen::After,
                "on" => CheckWhen::On(c["event"].as_str()?.to_string()),
                _ => return None,
            };
            let expr = crate::expr::from_json(&c["expr"]).ok()?;
            Some(Check { when, text: c["text"].as_str().unwrap_or("").to_string(), expr })
        })
        .collect()
}

fn layer(s: &str) -> Layer {
    match s {
        "Background" => Layer::Background,
        "One-Way" => Layer::OneWay,
        "Foreground" => Layer::Foreground,
        _ => Layer::Solid,
    }
}

pub fn load(src: &str) -> Result<World, String> {
    let root: J = serde_json::from_str(src).map_err(|e| format!("scene json: {e}"))?;
    let st = &root["stage"];
    let stage = Stage {
        name: st["name"].as_str().unwrap_or("Stage").to_string(),
        gravity: num(&st["gravity"], 30.0),
        terminal: num(&st["terminal_velocity"], 20.0),
        bounds: vec2(&st["bounds"], Vec2::new(120.0, 24.0)),
        background: parse_color(st["background"].as_str().unwrap_or("#1d2a52")),
        scenery: {
            let sc = &st["scenery"];
            let d = Scenery::default();
            Scenery {
                style: sc["style"].as_str().map_or(d.style, str::to_string),
                parallax: num(&sc["parallax"], d.parallax),
                hidden: strings(&sc["hidden"]),
            }
        },
    };

    let mut bindings = HashMap::new();
    if let Some(b) = root["bindings"].as_object() {
        for (k, v) in b { bindings.insert(k.clone(), strings(v)); }
    }

    let list = root["entities"].as_array().ok_or("scene: missing entities")?;
    let index: HashMap<String, EntityId> = list.iter().enumerate().filter_map(|(i, e)| e["id"].as_str().map(|s| (s.to_string(), i))).collect();

    let mut entities = Vec::with_capacity(list.len());
    for (i, e) in list.iter().enumerate() {
        let mut fields = HashMap::new();
        if let Some(f) = e["fields"].as_object() {
            for (k, v) in f {
                if let Some(val) = field_value(v, &index) { fields.insert(k.clone(), val); }
            }
        }

        let behaviors = specs(&e["behaviors"]);

        let tiles = e.get("tiles").filter(|t| t.is_object()).map(|t| {
            // Palette: one entry per block type, keyed by the character the cells use.
            let entries = t["palette"].as_array().cloned().unwrap_or_default();
            let chars: Vec<u8> = entries.iter().map(|p| p["char"].as_str().and_then(|s| s.bytes().next()).unwrap_or(b'#')).collect();
            let index_of = |c: u8| chars.iter().position(|&x| x == c).map(|i| (i + 1) as u8);
            let mut palette: Vec<BlockDef> = entries
                .iter()
                .map(|p| BlockDef {
                    name: p["name"].as_str().unwrap_or("Block").to_string(),
                    collision: match p["collision"].as_str().unwrap_or("Solid") {
                        "One-Way" => Collision::OneWay,
                        "Passable" => Collision::Passable,
                        _ => Collision::Solid,
                    },
                    friction: num(&p["friction"], 1.0),
                    bounce: num(&p["bounce"], 0.0),
                    damage: num(&p["damage"], 0.0),
                    breakable: p["breakable"].as_bool().unwrap_or(false),
                    becomes: p["becomes"].as_str().and_then(|s| s.bytes().next()).and_then(index_of).unwrap_or(0),
                    sprite: p["sprite"].as_str().filter(|s| !s.is_empty()).map(String::from),
                    lock: p["lock"].as_str().unwrap_or("").to_string(),
                    classes: p["classes"].as_array().map(|a| a.iter().filter_map(|c| c.as_str().map(String::from)).collect()).unwrap_or_default(),
                    fields: p["fields"].as_object().map(|o| o.iter().filter_map(|(k, v)| block_value(v).map(|v| (k.clone(), v))).collect()).unwrap_or_default(),
                })
                .collect();
            if palette.is_empty() { palette.push(BlockDef::ground()); }

            let rows: Vec<&str> = t["cells"].as_str().unwrap_or("").lines().collect();
            let w = rows.iter().map(|r| r.len()).max().unwrap_or(0);
            let h = rows.len();
            let mut cells = vec![0u8; w * h];
            for (y, r) in rows.iter().enumerate() {
                for (x, c) in r.bytes().enumerate() {
                    // Unknown characters are the first block (older scenes only had `#`).
                    if c != b'.' && c != b' ' { cells[y * w + x] = index_of(c).unwrap_or(1); }
                }
            }
            let mut drops = HashMap::new();
            for d in t["drops"].as_array().map(Vec::as_slice).unwrap_or(&[]) {
                let ids: Vec<EntityId> = d["ids"].as_array().map(Vec::as_slice).unwrap_or(&[]).iter().filter_map(|v| v.as_str().and_then(|s| index.get(s).copied())).collect();
                if !ids.is_empty() { drops.insert((num(&d["x"], 0.0) as i32, num(&d["y"], 0.0) as i32), ids); }
            }
            TileGrid {
                w,
                h,
                cells,
                layer: layer(t["layer"].as_str().unwrap_or("Solid")),
                collides: t["collides"].as_bool().unwrap_or(true),
                style: t["style"].as_str().unwrap_or("meadow").to_string(),
                palette,
                drops,
            }
        });

        let n = behaviors.len();
        let delays: Vec<f32> = behaviors.iter().map(|b| b.delay).collect();
        let holding = behaviors.iter().map(|b| vec![true; b.checks.len()]).collect();
        let ent = Entity {
            id: i,
            ext_id: e["id"].as_str().unwrap_or("").to_string(),
            name: e["name"].as_str().unwrap_or("").to_string(),
            chain: strings(&e["chain"]),
            parent: e["parent"].as_str().and_then(|p| index.get(p).copied()),
            children: Vec::new(),
            sprite: e["sprite"].as_str().map(String::from),
            fields,
            behaviors,
            tiles,
            timers: vec![0.0; n],
            cooldowns: delays,
            runs: vec![0; n],
            last_run: vec![0; n],
            grounded: false,
            air_time: 0.0,
            spawn: Vec2::ZERO,
            face_left: false,
            anim_clip: String::new(),
            anim_time: 0.0,
            holding,
            limits: clamps(&e["limits"]),
            anim_rules: anim_rules(&e["animate"]),
            slots: vec![None; n],
            iframes: 0.0,
            grace: 0.0,
            attack_cd: 0.0,
            attack_flash: 0.0,
            spawn_health: 0.0,
            last_vx: 0.0,
            // The editor marks pool members; older scenes only had these id shapes.
            pooled: e["pool"].as_bool().unwrap_or(false) || e["id"].as_str().is_some_and(|id| id.contains(":drop:") || id.contains(":shot:")),
            pool_owner: e["spawner"].as_str().and_then(|p| index.get(p).copied()),
            changeable: strings(&e["changeable"]),
            forms: e["forms"].as_array().into_iter().flatten().filter_map(|f| {
                let behaviors = specs(&f["behaviors"]);
                Some(Form {
                    class: f["class"].as_str()?.to_string(),
                    chain: strings(&f["chain"]),
                    sprite: f["sprite"].as_str().map(String::from),
                    fields: f["fields"].as_object().into_iter().flatten().filter_map(|(k, v)| Some((k.clone(), field_value(v, &index)?))).collect(),
                    slots: vec![None; behaviors.len()],
                    behaviors,
                    changeable: strings(&f["changeable"]),
                    limits: clamps(&f["limits"]),
                    anim_rules: anim_rules(&f["animate"]),
                })
            }).collect(),
            wraps: Vec::new(),
        };
        entities.push(ent);
    }

    for i in 0..entities.len() {
        entities[i].spawn = entities[i].position();
        entities[i].spawn_health = entities[i].num_or("health", 1.0);
        entities[i].face_left = entities[i].text("facing") == "Left";
        if let Some(p) = entities[i].parent { entities[p].children.push(i); }
    }

    let mut world = World { stage, entities, bindings, time: 0.0, tick: 0, pending: Vec::new(), touches: Vec::new(), faults: Vec::new(), unimplemented: Vec::new(), diagnostics: Vec::new(), clip_sets: HashMap::new(), event_data: event_data(&root["events"]), possessions: Default::default(), time_debt: 0.0, carried: Vec::new(), held_events: Vec::new(), held_damage: Vec::new(), remembered: HashMap::new(), ran: HashMap::new() };
    // `"wrapped": [{ "class": "FirePlayer", "left": 6 }]`, innermost first; no `left` = until unwrapped.
    for (i, e) in list.iter().enumerate() {
        for w in e["wrapped"].as_array().into_iter().flatten() {
            let Some(class) = w["class"].as_str() else { continue };
            let left = w["left"].as_f64().map_or(f32::INFINITY, |n| n as f32);
            world.carried.push((i, class.to_string(), if left > 0.0 { left } else { f32::INFINITY }));
        }
    }

    // Cameras start on their target instead of swooping in from the origin.
    for i in 0..world.entities.len() {
        if !world.entities[i].is("Camera") { continue; }
        if let Some(Value::Ref(Some(t))) = world.entities[i].get("follow") {
            let p = world.entities[t].position() - Vec2::new(0.0, 2.0);
            world.entities[i].set("position", Value::Vec2(p));
        }
    }
    Ok(world)
}

/// One field value from the scene (`{"ref": id}` and `{"list": [...]}` are tagged). None = unusable.
fn field_value(v: &J, index: &HashMap<String, EntityId>) -> Option<Value> {
    Some(match v {
        J::Number(n) => Value::Num(n.as_f64().unwrap_or(0.0) as f32),
        J::Bool(b) => Value::Bool(*b),
        J::String(s) => Value::Text(s.clone()),
        J::Array(a) if a.len() == 2 => Value::Vec2(vec2(v, Vec2::ZERO)),
        J::Object(o) if o.contains_key("ref") => Value::Ref(o["ref"].as_str().and_then(|r| index.get(r).copied())),
        // Lists are tagged so a two-item list isn't mistaken for a vec2.
        J::Object(o) if o.contains_key("list") => Value::List(
            o["list"].as_array().map(|a| a.iter().filter_map(|x| match x {
                J::Number(n) => Some(Value::Num(n.as_f64().unwrap_or(0.0) as f32)),
                J::String(s) => Some(Value::Text(s.clone())),
                J::Bool(b) => Some(Value::Num(if *b { 1.0 } else { 0.0 })),
                _ => None,
            }).collect()).unwrap_or_default(),
        ),
        _ => return None,
    })
}

/// `"self" | "touched" | "sender" | "field:door" | "class:Door"`.
fn recipient(s: &str) -> Option<Recipient> {
    Some(match s {
        "self" => Recipient::Itself,
        "touched" => Recipient::Touched,
        "sender" => Recipient::Sender,
        _ => match s.split_once(':')? {
            ("field", f) if !f.is_empty() => Recipient::Field(f.to_string()),
            ("class", c) if !c.is_empty() => Recipient::Class(c.to_string()),
            _ => return None,
        },
    })
}

/// A behavior list (an entity's, or one of its forms').
fn specs(list: &J) -> Vec<BehaviorSpec> {
    list
    .as_array()
    .map(|bs| {
        bs.iter()
            .map(|b| BehaviorSpec {
                key: b["key"].as_str().unwrap_or("").to_string(),
                trigger: trigger(&b["trigger"]),
                reads: strings(&b["reads"]),
                writes: strings(&b["writes"]),
                emits: strings(&b["emits"]),
                unpausable: b["unpausable"].as_bool().unwrap_or(false),
                wraps: strings(&b["wraps"]),
                sends: b["sends"]
                    .as_array()
                    .map(|a| a.iter().filter_map(|x| Some((x["event"].as_str()?.to_string(), recipient(x["to"].as_str()?)?))).collect())
                    .unwrap_or_default(),
                spawns: b["spawns"]
                    .as_array()
                    .map(|a| a.iter().filter_map(|x| Some((x["class"].as_str()?.to_string(), x["max"].as_u64().unwrap_or(4) as u32))).collect())
                    .unwrap_or_default(),
                clamps: clamps(&b["clamps"]),
                remembers: b["remembers"]
                    .as_array()
                    .map(|a| a.iter().filter_map(|r| Some((r["name"].as_str()?.to_string(), bound(r, "expr")))).collect())
                    .unwrap_or_default(),
                rates: b["rates"]
                    .as_array()
                    .map(|rs| rs.iter().map(|r| Rate { field: r["field"].as_str().unwrap_or("").to_string(), amount: bound(r, "amount") }).collect())
                    .unwrap_or_default(),
                cooldown: num(&b["cooldown"], 0.0),
                delay: num(&b["delay"], 0.0).max(0.0),
                limit: b["limit"].as_f64().filter(|n| *n >= 1.0).map(|n| n as u32),
                when: b["trigger"]["where"].as_str().filter(|t| !t.trim().is_empty()).map(|_| bound(&b["trigger"], "where")),
                budget: b["budget"].as_f64().filter(|n| *n >= 0.0).map(|n| n as u32),
                contract: b["contract"].as_str().unwrap_or("").to_string(),
                verified_code: b["verified_code"].as_str().map(str::to_string),
                checks: checks(&b["checks"]),
            })
            .collect()
    })
    .unwrap_or_default()
}

/// A developer-added block field's value (blocks hold plain values: no vectors or references).
fn block_value(v: &J) -> Option<Value> {
    match v {
        J::Number(n) => n.as_f64().map(|n| Value::Num(n as f32)),
        J::Bool(b) => Some(Value::Bool(*b)),
        J::String(s) => Some(Value::Text(s.clone())),
        _ => None,
    }
}
