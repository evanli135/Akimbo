//! The MVP's talking NPC, chest and shop, end to end: the scene is the one the editor exports
//! for them (editor/test/mvp.test.ts writes `fixtures/mvp_scene.json` from classes, fields,
//! events and contracts made through the editor's own actions), and the code below is the kind
//! an agent writes for those contracts, using only the public behavior API. None of it is a
//! Shop, Chest or Dialogue feature of the kernel.

use akimbo_kernel::api::*;
use akimbo_kernel::host::{Engine, Mode};
use serde_json::Value as J;

const SCENE: &str = include_str!("fixtures/mvp_scene.json");

fn ship(run: BehaviorFn, trigger: &'static str, reads: &'static [&'static str], writes: &'static [&'static str], emits: &'static [&'static str]) -> Shipped {
    Shipped { run, signature: Signature { trigger, reads, writes, emits }, contract: "", code: 0 }
}

// ── What the agents write ──

/// Player.Move (as shipped for the sample): run from the left/right input.
fn walk(ctx: &Ctx, me: &Me, out: &mut Out) {
    out.set_num("velocity.x", ctx.axis("left", "right") * me.num("max_speed"));
}

/// DialogueBox.Show: show what was said; hide when it's empty.
fn show(ctx: &Ctx, _: &Me, out: &mut Out) {
    let text = ctx.event().map(|e| e.text("text")).unwrap_or_default();
    out.set_bool("visible", !text.is_empty());
    out.set_text("text", &text);
}

fn say(out: &mut Out, text: &str) {
    out.emit_with("Say", &[("text", Value::Text(text.into()))]);
}
fn time_scale(out: &mut Out, game: EntityId, to: f32) {
    out.emit_to_with("Change", game, &[("field", Value::Text("time_scale".into())), ("to", Value::Num(to))]);
}

/// Villager.Talk: within reach, say the next line (pausing on the first); after the last, close.
fn talk(ctx: &Ctx, me: &Me, out: &mut Out) {
    let (Some(player), Some(game)) = (ctx.nearest("Player"), ctx.nearest("Game")) else { return };
    let line = me.num("line") as usize;
    if line == 0 && player.position().dist(me.position()) > me.num("reach") { return; }
    if line < me.list_len("lines") {
        if line == 0 { time_scale(out, game.id(), 0.0); }
        say(out, &me.list_text("lines", line));
        out.set_num("line", (line + 1) as f32);
    } else {
        say(out, "");
        time_scale(out, game.id(), 1.0);
        out.set_num("line", 0.0);
    }
}

/// Chest.Open: the player inside it opens it, once, and a Potion appears in it (where the
/// player stands, so they pick it up).
fn open(ctx: &Ctx, me: &Me, out: &mut Out) {
    let Some(player) = ctx.nearest("Player") else { return };
    let half = me.vec2("size") * 0.5;
    let d = player.position() - me.position();
    if me.bool("opened") || d.x.abs() > half.x + 0.4 || d.y.abs() > half.y + 0.5 { return; }
    out.set_bool("opened", true);
    out.spawn("Potion", me.position(), &[]);
}

/// Merchant.Trade: interact nearby opens the menu (and pauses); up/down picks; interact buys
/// what the player can afford: the coins are taken and the item appears at the player.
fn trade(ctx: &Ctx, me: &Me, out: &mut Out) {
    let (Some(player), Some(game)) = (ctx.nearest("Player"), ctx.nearest("Game")) else { return };
    let n = me.list_len("stock");
    let menu = |choice: usize| -> String {
        (0..n).map(|i| format!("{} {}  {}", if i == choice { ">" } else { " " }, me.list_text("stock", i), me.list_num("prices", i))).collect::<Vec<_>>().join("\n")
    };
    if !me.bool("open") {
        if n > 0 && ctx.pressed("interact") && player.position().dist(me.position()) <= 1.5 {
            out.set_bool("open", true);
            out.set_num("choice", 0.0);
            time_scale(out, game.id(), 0.0);
            say(out, &menu(0));
        }
        return;
    }
    let choice = me.num("choice") as usize;
    if ctx.pressed("up") || ctx.pressed("down") {
        let next = if ctx.pressed("up") { (choice + n - 1) % n } else { (choice + 1) % n };
        out.set_num("choice", next as f32);
        say(out, &menu(next));
    } else if ctx.pressed("interact") {
        let price = me.list_num("prices", choice);
        if game.num("coins") >= price {
            out.emit_to_with("Change", game.id(), &[("field", Value::Text("coins".into())), ("by", Value::Num(-price))]);
            out.spawn(&me.list_text("stock", choice), player.position(), &[]);
        }
        out.set_bool("open", false);
        time_scale(out, game.id(), 1.0);
        say(out, "");
    }
}

/// Gunner.Shoot: a Spit straight at the player (the kernel flies it and does the hurting).
fn gunner_shoot(ctx: &Ctx, me: &Me, out: &mut Out) {
    let Some(player) = ctx.nearest("Player") else { return };
    let aim = (player.position() - me.position()).norm();
    out.spawn("Spit", me.position() + aim * 0.8, &[("velocity", Value::Vec2(aim))]);
}

/// Player.Shoot (only while `can_shoot`, the trigger's condition): a Fireball the way it faces.
fn player_shoot(_: &Ctx, me: &Me, out: &mut Out) {
    let dir = if me.text("facing") == "Left" { -1.0 } else { 1.0 };
    out.spawn("Fireball", me.position() + Vec2::new(dir * 0.7, 0.0), &[("velocity", Value::Vec2(Vec2::new(dir, 0.0)))]);
}

/// Player.PowerUp (on PoweredUp, only if the power is "FireFlower"): become a FirePlayer for
/// as long as the power lasts. FirePlayer turns `can_shoot` on; unwrapping turns it back off.
fn player_power_up(ctx: &Ctx, _: &Me, out: &mut Out) {
    let Some(ev) = ctx.event() else { return };
    out.emit_with("Wrap", &[("class", Value::Text("FirePlayer".into())), ("seconds", Value::Num(ev.num("duration")))]);
}

fn registry(key: &str) -> Option<Shipped> {
    Some(match key {
        "Player.Move" => ship(walk, "tick", &["Keyboard.left", "Keyboard.right"], &["velocity.x"], &[]),
        "DialogueBox.Show" => ship(show, "event:Say", &[], &["text", "visible"], &[]),
        "Villager.Talk" => ship(talk, "event:Keyboard.interact.pressed", &["Player", "Game"], &["line"], &["Say", "Change"]),
        "Chest.Open" => ship(open, "event:Keyboard.interact.pressed", &["Player"], &["opened", "animation"], &[]),
        "Merchant.Trade" => ship(trade, "tick", &["Keyboard.interact", "Keyboard.up", "Keyboard.down", "Player", "Game"], &["choice", "open"], &["Say", "Change"]),
        "Gunner.Shoot" => ship(gunner_shoot, "every", &["Player"], &[], &[]),
        "Player.Shoot" => ship(player_shoot, "event:Keyboard.attack.pressed", &[], &[], &[]),
        "Player.PowerUp" => ship(player_power_up, "event:PoweredUp", &[], &[], &["Wrap"]),
        _ => return None,
    })
}

const COMBAT: &str = include_str!("fixtures/mvp_combat_scene.json");

// ── Playing it ──

struct Game {
    e: Engine,
    scene: J,
}

impl Game {
    /// The editor's scene with the player standing at `x`.
    fn start(x: f32) -> Game { Game::start_in(SCENE, x) }
    fn start_in(src: &str, x: f32) -> Game {
        let mut scene: J = serde_json::from_str(src).unwrap();
        for ent in scene["entities"].as_array_mut().unwrap() {
            if ent["chain"][0] == "Player" { ent["fields"]["position"] = serde_json::json!([x, 19.5]); }
        }
        let mut e = Engine::new(registry);
        e.load_scene(&scene.to_string()).expect("the editor's scene loads");
        e.set_mode(Mode::Play);
        let mut g = Game { e, scene };
        let snap = g.snap();
        let errors: Vec<&J> = snap["diagnostics"].as_array().unwrap().iter().filter(|d| d["level"] == "error").collect();
        assert!(errors.is_empty(), "load errors: {errors:?}");
        g.e.step(20); // settle onto the ground
        g
    }
    fn snap(&self) -> J { serde_json::from_str(&self.e.snapshot()).unwrap() }
    /// The class of each entity id, and whether it's a pool member (from the scene).
    fn class_of(&self, id: &str) -> (String, bool) {
        let s = self.scene["entities"].as_array().unwrap().iter().find(|s| s["id"] == id).cloned().unwrap_or(J::Null);
        (s["chain"][0].as_str().unwrap_or("").to_string(), s["pool"] == true)
    }
    /// Every entity of `class` in the snapshot (pool members included).
    fn all(&self, class: &str) -> Vec<J> {
        self.snap()["entities"].as_array().unwrap().iter().filter(|x| self.class_of(x["id"].as_str().unwrap()).0 == class).cloned().collect()
    }
    /// The placed (not pooled) entity of `class`.
    fn of(&self, class: &str) -> J {
        self.all(class).into_iter().find(|x| !self.class_of(x["id"].as_str().unwrap()).1).unwrap_or_else(|| panic!("no {class}"))
    }
    fn field(&self, class: &str, key: &str) -> J { self.of(class)["fields"][key].clone() }
    fn tap(&mut self, key: &str) {
        self.e.set_key(key, true);
        self.e.step(1);
        self.e.set_key(key, false);
        self.e.step(3);
    }
    fn faults(&self) -> Vec<J> { self.snap()["faults"].as_array().unwrap().clone() }
}

#[test]
fn an_npc_says_its_lines_with_the_game_paused() {
    let mut g = Game::start(32.0); // just right of the Villager at 31
    g.tap("E");
    assert_eq!(g.field("DialogueBox", "text"), "Hello, traveller!");
    assert_eq!(g.field("DialogueBox", "visible"), true);
    assert_eq!(g.field("Game", "time_scale"), 0.0, "talking pauses the game");
    g.tap("E");
    assert_eq!(g.field("DialogueBox", "text"), "The bridge is out.", "keyboard events and unpausable behaviors keep going while paused");
    g.tap("E");
    assert_eq!(g.field("DialogueBox", "text"), "Take care.");
    g.tap("E");
    assert_eq!(g.field("DialogueBox", "visible"), false, "after the last line the box closes");
    assert_eq!(g.field("Game", "time_scale"), 1.0, "and the game runs again");
    assert_eq!(g.faults(), Vec::<J>::new());
}

#[test]
fn a_chest_opens_once_and_what_pops_out_is_picked_up() {
    let mut g = Game::start(32.0);
    // Pressing interact away from the chest (talking to the Villager) must not use up its one run.
    for _ in 0..4 { g.tap("E"); }
    assert_eq!(g.field("Chest", "opened"), false);
    // Walk right into the chest at 35.
    g.e.set_key("ArrowRight", true);
    for _ in 0..120 {
        g.e.step(1);
        if g.of("Player")["position"][0].as_f64().unwrap() >= 34.9 { break; }
    }
    g.e.set_key("ArrowRight", false);
    g.e.step(10);
    let x = g.of("Player")["position"][0].as_f64().unwrap();
    assert!((34.0..36.0).contains(&x), "walked to the chest (x = {x})");
    g.tap("E");
    assert_eq!(g.field("Chest", "opened"), true);
    // A Potion appeared in the chest, and the player standing there picked it up.
    g.e.step(10);
    let potions = g.all("Potion");
    let player_id = g.of("Player")["id"].clone();
    assert!(potions.iter().any(|p| p["fields"]["owner"]["ref"] == player_id), "the player holds the potion: {potions:?}");
    // A second press does nothing: it's open.
    g.tap("E");
    assert_eq!(g.all("Potion").iter().filter(|p| p["fields"]["owner"]["ref"] == player_id).count(), 1);
    assert_eq!(g.faults(), Vec::<J>::new());
}

#[test]
fn a_shop_sells_what_the_player_can_afford() {
    let mut g = Game::start(39.0); // next to the Merchant at 40
    assert_eq!(g.field("Game", "coins"), 10.0);
    g.tap("E");
    assert_eq!(g.field("Merchant", "open"), true);
    assert_eq!(g.field("DialogueBox", "text"), "> Potion  3\n  Key  8");
    assert_eq!(g.field("Game", "time_scale"), 0.0);
    g.tap("ArrowDown");
    assert_eq!(g.field("DialogueBox", "text"), "  Potion  3\n> Key  8");
    g.tap("E");
    assert_eq!(g.field("Game", "coins"), 2.0, "the Key cost 8");
    assert_eq!(g.field("Game", "time_scale"), 1.0);
    assert_eq!(g.field("DialogueBox", "visible"), false);
    g.e.step(10);
    let player_id = g.of("Player")["id"].clone();
    let keys = g.all("Key");
    assert!(keys.iter().any(|k| k["fields"]["owner"]["ref"] == player_id), "the player holds the Key: {keys:?}");
    // 2 coins left: the 3-coin Potion is too dear, so buying it takes nothing and gives nothing.
    g.tap("E");
    g.tap("E");
    assert_eq!(g.field("Game", "coins"), 2.0);
    assert!(g.all("Potion").iter().all(|p| p["hidden"] == true), "no Potion handed out");
    assert_eq!(g.faults(), Vec::<J>::new());
}

#[test]
fn an_enemy_shoots_projectiles_that_hurt_and_come_back_to_be_fired_again() {
    let mut g = Game::start_in(COMBAT, 29.0); // 12 tiles from the Gunner at 41
    let health = |g: &Game| g.of("Player")["health"].as_f64().unwrap();
    assert_eq!(health(&g), 50.0);
    // 8 seconds: 8 shots from a pool of 3, so spent ones must return to be fired again.
    g.e.step(8 * 60);
    let hits = 50.0 - health(&g);
    assert!(hits >= 5.0, "the player was hit {hits} times");
    assert!(g.all("Spit").iter().filter(|s| s["hidden"] == false).count() <= 2, "spent shots don't linger");
    assert_eq!(g.faults(), Vec::<J>::new());
}

#[test]
fn a_power_up_lets_the_player_shoot_until_it_wears_off() {
    let mut g = Game::start_in(COMBAT, 32.0); // 2 tiles left of the Fire Flower at 34
    let gunner = |g: &Game| g.of("Gunner")["health"].as_f64().unwrap();
    let start = gunner(&g);
    // Without the power, the attack key throws nothing.
    g.tap("X");
    assert!(g.all("Fireball").iter().all(|f| f["hidden"] == true));
    // Walk into the flower: the Player hears PoweredUp and becomes a FirePlayer (can_shoot on).
    assert_eq!(g.field("Player", "can_shoot"), false);
    g.e.set_key("ArrowRight", true);
    g.e.step(16);
    g.e.set_key("ArrowRight", false);
    g.e.step(4);
    assert_eq!(g.field("Player", "can_shoot"), true, "the Player wrapped into FirePlayer, which shoots");
    // Now X throws a Fireball that flies right, into the Gunner.
    g.tap("X");
    assert!(g.all("Fireball").iter().any(|f| f["hidden"] == false), "a Fireball is in flight");
    g.e.step(60);
    assert!(gunner(&g) < start, "the Fireball hurt the Gunner ({} → {})", start, gunner(&g));
    // After 5 s the power wears off, and X does nothing again.
    g.e.step(5 * 60);
    assert_eq!(g.field("Player", "can_shoot"), false, "the wrap ran out: a Player again");
    g.tap("X");
    assert!(g.all("Fireball").iter().all(|f| f["hidden"] == true));
}
