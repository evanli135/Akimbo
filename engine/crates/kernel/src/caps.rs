//! Capabilities: how the kernel decides what an entity can do.
//!
//! The kernel only asks what class an entity is for the **atoms** below, the
//! classes it is made of. Everything else in the library (Player, Enemy, Coin,
//! Potion, MovingPlatform…) is a composition, and the kernel recognizes what it
//! can do by its **fields**, never by its name. A developer's own class that sets
//! the same fields gets the same treatment. That is the whole point:
//! docs/atoms.md, PHILOSOPHY.md.
//!
//! Adding a kernel system? Give it a key field here, document it in
//! docs/atoms.md, and set that field in the library class that wants it.
//! `tests::no_library_class_names` fails if kernel code names anything else.

use crate::world::{Entity, Value};

/// The classes the kernel may name. Each needs kernel code that no composition
/// could replace (see docs/atoms.md).
#[allow(dead_code)] // read by the guard test below
pub const ATOMS: &[&str] = &["Node2D", "Stage", "Body", "Tilemap", "Block", "Sprite", "Camera", "Keyboard", "Mouse", "Game"];

fn has(e: &Entity, key: &str) -> bool {
    e.fields.contains_key(key)
}

// ── Bodies: switches on any Body ─────────────────────────────────────────────

/// The input that makes it attack (`attack` for the Player). Empty = only when a behavior emits `Attack`.
pub fn attack_input(e: &Entity) -> String {
    if e.is("Body") { e.text("attack_input") } else { String::new() }
}

/// Breaks breakable blocks it bumps from below (the Player has it; a "small" form can switch it off).
pub fn breaks_blocks(e: &Entity) -> bool {
    e.is("Body") && e.boolean("breaks_blocks")
}

/// Takes no damage while on (a star's powered-up form sets it).
pub fn invulnerable(e: &Entity) -> bool {
    e.is("Body") && e.boolean("invulnerable")
}

/// Picks up possessions it touches.
pub fn collects(e: &Entity) -> bool {
    e.is("Body") && e.boolean("collects")
}

/// Hitting a block from below bumps it (drops, breaks, `becomes`).
pub fn bumps_blocks(e: &Entity) -> bool {
    e.is("Body") && e.boolean("bumps_blocks")
}

/// Its death costs the Game a life.
pub fn uses_lives(e: &Entity) -> bool {
    e.is("Body") && e.boolean("uses_lives")
}

/// Other bodies can stand on its top edge and ride it.
pub fn platform(e: &Entity) -> bool {
    e.is("Body") && e.boolean("platform")
}

/// Moved by the kernel along a path: `spawn` → `spawn + travel` and back every `period`.
pub fn on_path(e: &Entity) -> bool {
    e.is("Body") && matches!(e.fields.get("travel"), Some(Value::Vec2(_)))
}

/// Flies straight at `speed` until a wall, its `lifetime`, or `pierce` hits.
pub fn projectile(e: &Entity) -> bool {
    e.is("Body") && has(e, "lifetime")
}

// ── Possessions: switched on by their key field ──────────────────────────────

/// Can be picked up and carried.
pub fn holdable(e: &Entity) -> bool {
    has(e, "pickup_radius") && !container(e)
}

/// Holds items in `slots` for whoever it belongs to.
pub fn container(e: &Entity) -> bool {
    has(e, "slots")
}

/// Takes an inventory slot, `stack` to a slot.
pub fn stacks(e: &Entity) -> bool {
    has(e, "stack")
}

/// Drunk when its holder is hurt, restoring `heals`.
pub fn heals(e: &Entity) -> bool {
    has(e, "heals")
}

/// Opens lock blocks whose `lock` matches its `opens`.
pub fn opens(e: &Entity) -> bool {
    has(e, "opens")
}

/// A power-up: used when picked up; its holder hears `PoweredUp` (`power`, `duration`).
pub fn power(e: &Entity) -> bool {
    has(e, "power")
}

/// Equipped by its holder; `attack` is Swing, Thrust or Shoot.
pub fn weapon(e: &Entity) -> bool {
    matches!(e.fields.get("attack"), Some(Value::Text(_)))
}

/// Counts toward `all_collected`.
pub fn countable(e: &Entity) -> bool {
    has(e, "collected")
}

#[cfg(test)]
mod tests {
    use super::ATOMS;

    /// The kernel names only atoms. A library class name in kernel code means a
    /// feature was tailored to one class, and a developer's own class can't do it.
    #[test]
    fn no_library_class_names() {
        let files: &[(&str, &str)] = &[
            ("api.rs", include_str!("api.rs")),
            ("caps.rs", include_str!("caps.rs")),
            ("check.rs", include_str!("check.rs")),
            ("combat.rs", include_str!("combat.rs")),
            ("expr.rs", include_str!("expr.rs")),
            ("game.rs", include_str!("game.rs")),
            ("host.rs", include_str!("host.rs")),
            ("input.rs", include_str!("input.rs")),
            ("possession.rs", include_str!("possession.rs")),
            ("render.rs", include_str!("render.rs")),
            ("scene.rs", include_str!("scene.rs")),
            ("sim.rs", include_str!("sim.rs")),
            ("world.rs", include_str!("world.rs")),
        ];
        let mut bad = Vec::new();
        for (file, src) in files {
            for (n, line) in src.lines().enumerate() {
                let code = line.split("//").next().unwrap_or("");
                for pat in [".is(\"", "is_a(\""] {
                    let mut rest = code;
                    while let Some(i) = rest.find(pat) {
                        let after = &rest[i + pat.len()..];
                        let name: String = after.chars().take_while(|c| c.is_alphanumeric() || *c == '_').collect();
                        if !ATOMS.contains(&name.as_str()) { bad.push(format!("{file}:{}: {name}", n + 1)); }
                        rest = after;
                    }
                }
                // Team names are data the developer picks, not something the kernel knows.
                for lit in ["\"Player\"", "\"Enemy\""] {
                    if code.contains(lit) && !file.starts_with("caps") { bad.push(format!("{file}:{}: {lit}", n + 1)); }
                }
            }
        }
        assert!(bad.is_empty(), "kernel code names library classes (use a capability field, see caps.rs):\n{}", bad.join("\n"));
    }
}
