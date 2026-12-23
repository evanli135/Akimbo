//! The Guide's seven how-tos (docs/guide), each played with the shipped behavior code.
//!
//! Every scene is built by the editor from a new project, exactly as its how-to page says
//! (editor/test/howto.test.ts writes fixtures/howto_<slug>.json). Here the real engine runs
//! it: we hold keys, step ticks and read the snapshot, the way a player would find out
//! whether the feature works. Level: ground top at y 20, the player starts at (3, 20), a
//! row of ground at y 16 over x 10..16, how-to blocks on row 17; a Slime patrols near x 21.

use akimbo_kernel::host::{Engine, Mode};
use serde_json::Value as J;

/// Every built-in clip the editor registers (shared with the Power Lab test).
const CLIPS: &str = include_str!("fixtures/powerlab_clips.json");

struct Play {
    e: Engine,
    scene: J,
    ticks: u32,
}

impl Play {
    fn new(json: &str) -> Self {
        let mut e = Engine::new(akimbo_behaviors::lookup);
        // The editor registers every built-in clip, plus the chest art's two (drawn in the Art Studio).
        for c in serde_json::from_str::<Vec<String>>(CLIPS).unwrap() { e.register_clip(&c, 8.0, 1, true); }
        e.register_clip("chest@idle", 1.0, 1, true);
        e.register_clip("chest@open", 1.0, 1, false);
        e.load_scene(json).expect("the how-to scene loads");
        e.set_mode(Mode::Play);
        let p = Play { e, scene: serde_json::from_str(json).unwrap(), ticks: 0 };
        let errors: Vec<_> = p.snap()["diagnostics"].as_array().into_iter().flatten().filter(|d| d["level"] == "error").cloned().collect();
        assert!(errors.is_empty(), "load diagnostics: {errors:?}");
        let s = p.snap();
        assert!(s["unimplemented"].as_array().map_or(true, |u| u.is_empty()), "every behavior has shipped code: {}", s["unimplemented"]);
        p
    }
    fn snap(&self) -> J { serde_json::from_str(&self.e.snapshot()).unwrap() }
    fn step(&mut self, n: u32) {
        for _ in 0..n {
            self.e.step(1);
            self.ticks += 1;
        }
        let faults = self.snap()["faults"].clone();
        assert!(faults.as_array().map_or(true, |f| f.is_empty()), "faults: {faults}");
    }
    /// Events emitted since the last call, by name.
    fn events(&mut self) -> Vec<J> { serde_json::from_str(&self.e.drain_events()).unwrap() }
    fn named(evs: &[J], name: &str) -> Vec<J> { evs.iter().filter(|e| e["name"] == name).cloned().collect() }
    /// The placed (not pooled) entity of this class.
    fn id(&self, class: &str) -> String {
        self.scene["entities"].as_array().unwrap().iter().find(|e| e["chain"][0] == class && e["pool"] != true).unwrap_or_else(|| panic!("no {class}"))["id"].as_str().unwrap().to_string()
    }
    fn pool(&self, class: &str) -> Vec<String> {
        self.scene["entities"].as_array().unwrap().iter().filter(|e| e["chain"][0] == class && e["pool"] == true).map(|e| e["id"].as_str().unwrap().to_string()).collect()
    }
    fn ent(&self, id: &str) -> J { self.snap()["entities"].as_array().unwrap().iter().find(|e| e["id"] == id).unwrap_or_else(|| panic!("no entity {id}")).clone() }
    fn x(&self, id: &str) -> f64 { self.ent(id)["position"][0].as_f64().unwrap() }
    fn y(&self, id: &str) -> f64 { self.ent(id)["position"][1].as_f64().unwrap() }
    fn vy(&self, id: &str) -> f64 { self.ent(id)["velocity"][1].as_f64().unwrap() }
    fn field(&self, id: &str, f: &str) -> J { self.ent(id)["fields"][f].clone() }
    fn num(&self, id: &str, f: &str) -> f64 { self.field(id, f).as_f64().unwrap_or_else(|| panic!("{id}.{f} is not a number: {}", self.field(id, f))) }
    fn hidden(&self, id: &str) -> bool { self.ent(id)["hidden"] == true }
    fn health(&self, id: &str) -> f64 { self.ent(id)["health"].as_f64().unwrap() }
    fn class_of(&self, id: &str) -> String { self.ent(id)["class"].as_str().map(String::from).unwrap_or_else(|| self.scene["entities"].as_array().unwrap().iter().find(|e| e["id"] == id).unwrap()["chain"][0].as_str().unwrap().to_string()) }
    fn key(&mut self, k: &str, down: bool) { self.e.set_key(k, down); }
    /// Press and release: down for 2 ticks, then up.
    fn tap(&mut self, k: &str) {
        self.key(k, true);
        self.step(2);
        self.key(k, false);
    }
    /// Walk until within 0.12 of `x`, then let it come to rest on the ground.
    fn walk_to(&mut self, who: &str, x: f64) {
        for _ in 0..900 {
            let hx = self.x(who);
            if (hx - x).abs() < 0.12 { break; }
            let (go, stop) = if hx < x { ("ArrowRight", "ArrowLeft") } else { ("ArrowLeft", "ArrowRight") };
            self.key(stop, false);
            self.key(go, true);
            self.step(1);
        }
        self.key("ArrowRight", false);
        self.key("ArrowLeft", false);
        self.settle(who);
    }
    fn settle(&mut self, who: &str) {
        for _ in 0..300 {
            self.step(1);
            if self.ent(who)["grounded"] == true { break; }
        }
        self.step(20);
    }
    /// Hold jump for `hold` ticks (25 is a full jump), then let go.
    fn jump(&mut self, hold: u32) {
        self.key("Space", true);
        self.step(hold);
        self.key("Space", false);
    }
    /// Jump from rest; the ticks spent off the ground until landing again.
    fn air_time(&mut self, who: &str) -> u32 {
        self.key("Space", true);
        let mut air = 0;
        for t in 0..600 {
            self.step(1);
            if t == 25 { self.key("Space", false); }
            if self.ent(who)["grounded"] == false { air += 1; } else if air > 0 { break; }
        }
        self.key("Space", false);
        air
    }
}

const TREASURE: &str = include_str!("fixtures/howto_treasure_block.json");
const FIRE_SLIME: &str = include_str!("fixtures/howto_fire_slime.json");
const HAMMER: &str = include_str!("fixtures/howto_hammer_umbrella.json");
const FLOWER: &str = include_str!("fixtures/howto_fire_flower.json");
const CHEST: &str = include_str!("fixtures/howto_chest.json");
const HEART: &str = include_str!("fixtures/howto_extra_heart.json");
const NPC: &str = include_str!("fixtures/howto_npc.json");

// ── 1. Treasure Block ───────────────────────────────────────────────────────

#[test]
fn treasure_block_pops_a_coin_once_then_is_used() {
    let mut p = Play::new(TREASURE);
    let pl = p.id("Player");
    p.step(20);
    let coins = p.pool("Coin");
    let coin = |x: i32, n: usize| -> String { coins.iter().find(|c| c.ends_with(&format!(":drop:{x},17:{n}"))).unwrap().clone() };
    let c6 = coin(5, 0);
    assert!(p.hidden(&c6), "the block's coin waits hidden");

    // Under the CoinBlock at (5,17), jump.
    p.walk_to(&pl, 5.5);
    p.events();
    p.key("Space", true);
    let mut ys = Vec::new();
    let mut bumped_at = None;
    for t in 0..60 {
        p.step(1);
        if t == 25 { p.key("Space", false); }
        let ev = p.events();
        if bumped_at.is_none() {
            let d = Play::named(&ev, "Dropped");
            if !d.is_empty() {
                assert_eq!(d[0]["target"], c6.as_str(), "the block drops its own coin");
                assert_eq!(Play::named(&ev, "Bumped")[0]["data"]["block"], "CoinBlock");
                bumped_at = Some(t);
            }
        }
        if bumped_at.is_some() && !p.hidden(&c6) { ys.push(p.y(&c6)); }
    }
    let bumped_at = bumped_at.expect("jumping under the block bumped it and dropped a coin");
    eprintln!("treasure: bumped {bumped_at} ticks after jump; coin y over time {:?}", &ys[..ys.len().min(30)]);
    assert!(!p.hidden(&c6), "the coin is out");
    // The kernel sets it on top of the block; PopStart (on Dropped) then rises it from inside.
    let (low, last) = (ys.iter().cloned().fold(0.0, f64::max), *ys.last().unwrap());
    let rising: Vec<f64> = ys.iter().cloned().skip_while(|&y| y < low).collect();
    assert!(low > last + 0.9, "it rose: y {low} -> {last}");
    assert!(rising.windows(2).all(|w| w[1] <= w[0]), "steadily up: {rising:?}");
    assert!((last - 17.0).abs() < 0.05, "and rests on top of the block: {last}");
    assert!((p.x(&c6) - 5.5).abs() < 0.01);

    // Hit it again: it's a UsedBlock now and gives nothing.
    p.walk_to(&pl, 5.5);
    p.events();
    p.jump(25);
    p.step(40);
    let ev = p.events();
    let b = Play::named(&ev, "Bumped");
    eprintln!("treasure: second bump {:?}", b.iter().map(|e| e["data"].clone()).collect::<Vec<_>>());
    assert_eq!(b.len(), 1, "bumped again");
    assert_eq!(b[0]["data"]["block"], "UsedBlock", "the block became a UsedBlock");
    assert!(Play::named(&ev, "Dropped").is_empty(), "and drops nothing more");

    // Jump up beside the block to grab the coin sitting on it.
    let got = grab_from_the_side(&mut p, &pl, &c6, 4.2).unwrap_or_else(|| panic!("the player touched the coin and collected it: coin {} player {}", p.ent(&c6), p.ent(&pl)));
    let ev = p.events();
    eprintln!("treasure: collected {got} ticks into the jump, Collected events {}", Play::named(&ev, "Collected").len());
    assert_eq!(Play::named(&ev, "Collected").len(), 1);
    p.step(2);
    assert!(p.hidden(&c6), "a collected coin disappears");

    // The MultiCoinBlock at (7,17): a coin per hit, three in all, then used.
    let mut drops = Vec::new();
    let mut last_block = String::new();
    for _ in 0..4 {
        p.walk_to(&pl, 7.5);
        p.events();
        p.jump(25);
        p.step(40);
        let ev = p.events();
        last_block = Play::named(&ev, "Bumped").first().map(|b| b["data"]["block"].as_str().unwrap().to_string()).unwrap_or_default();
        drops.extend(Play::named(&ev, "Dropped").into_iter().map(|d| d["target"].as_str().unwrap().to_string()));
    }
    eprintln!("treasure: multi-coin drops {drops:?}, fourth bump hit {last_block}");
    assert_eq!(drops, vec![coin(7, 0), coin(7, 1), coin(7, 2)], "three hits, three coins");
    assert_eq!(last_block, "UsedBlock", "the fourth hit finds a used block");
}


/// Jump up beside a block whose coin rests on top of it, and grab the coin.
fn grab_from_the_side(p: &mut Play, pl: &str, coin: &str, from_x: f64) -> Option<u32> {
    p.walk_to(pl, from_x);
    p.events();
    p.key("ArrowRight", true);
    p.key("Space", true);
    let mut got = None;
    for t in 0..90 {
        p.step(1);
        if t == 25 { p.key("Space", false); }
        if p.field(coin, "collected") == true { got = Some(t); break; }
    }
    p.key("ArrowRight", false);
    p.key("Space", false);
    got
}

fn bump_out(p: &mut Play, pl: &str, x: f64) {
    p.walk_to(pl, x);
    p.jump(25);
    p.step(40);
}

// ── 2. Fire Slime ───────────────────────────────────────────────────────────

#[test]
fn fire_slime_spits_embers_within_8_tiles() {
    let mut p = Play::new(FIRE_SLIME);
    let pl = p.id("Player");
    let slime = p.id("FireSlime");
    let embers = p.pool("Ember");
    assert_eq!(embers.len(), 3);

    // Out of range: the slime patrols x 11..17; from x 2 it's always 9+ tiles away.
    p.walk_to(&pl, 2.0);
    let mut nearest = f64::MAX;
    let (mut lo, mut hi) = (f64::MAX, f64::MIN);
    for _ in 0..300 {
        p.step(1);
        let sx = p.x(&slime);
        lo = lo.min(sx);
        hi = hi.max(sx);
        nearest = nearest.min((sx - p.x(&pl)).abs());
        assert!(embers.iter().all(|e| p.hidden(e)), "no ember while the player is {:.2} tiles away", (sx - p.x(&pl)).abs());
    }
    eprintln!("fire slime: patrols x {lo:.2}..{hi:.2}; 5 s with the player at least {nearest:.2} tiles away, no embers");
    assert_eq!(p.health(&pl), 3.0);

    // In range: stand at x 6 and wait for a fresh spit (any ember already out goes away first).
    p.walk_to(&pl, 6.0);
    for _ in 0..240 {
        if embers.iter().all(|e| p.hidden(e)) { break; }
        p.step(1);
    }
    let mut first = None;
    for _ in 0..130 {
        p.step(1);
        if let Some(e) = embers.iter().find(|e| !p.hidden(e)) {
            first = Some((e.clone(), p.ticks, p.x(e), p.x(&slime), p.x(&pl)));
            break;
        }
    }
    let (ember, spat, x0, sx, px) = first.expect("an ember was spat within 2 s of the player coming in range");
    let before = p.health(&pl);
    p.events();
    p.step(1);
    let v = p.ent(&ember)["velocity"].clone();
    eprintln!("fire slime: player at x {px:.2}, slime at {sx:.2} ({:.2} away); ember appears at x {x0:.2}, velocity {v}", sx - px);
    assert!((v[0].as_f64().unwrap().abs() - 6.0).abs() < 0.05 && v[1].as_f64().unwrap().abs() < 0.05, "flies level at the Ember's speed 6: {v}");
    assert!((v[0].as_f64().unwrap() < 0.0) == (px < sx), "toward the player");
    let mut hit = None;
    for _ in 0..120 {
        let ev = { p.step(1); p.events() };
        if let Some(h) = Play::named(&ev, "Hit").into_iter().find(|h| h["target"] == pl.as_str()) {
            hit = Some((p.ticks - spat, h));
            break;
        }
    }
    let (ht, h) = hit.expect("the ember hit the player");
    eprintln!("fire slime: hit the player {ht} ticks after the spit (source {}); health {before} -> {}", h["source"], p.health(&pl));
    assert_eq!(h["source"], ember.as_str(), "the ember did it");
    assert_eq!(p.health(&pl), before - 1.0, "one heart lost");
    p.step(2);
    assert!(p.hidden(&ember), "the ember is spent on hitting");

}

#[test]
fn fire_slime_spits_every_2_s() {
    let mut p = Play::new(FIRE_SLIME);
    let pl = p.id("Player");
    let embers = p.pool("Ember");
    p.walk_to(&pl, 9.0);
    let mut spits = Vec::new();
    let mut out: Vec<String> = Vec::new();
    for _ in 0..400 {
        p.step(1);
        for e in &embers {
            let vis = !p.hidden(e);
            if vis && !out.contains(e) { out.push(e.clone()); spits.push(p.ticks); }
            if !vis { out.retain(|o| o != e); }
        }
        if spits.len() == 3 { break; }
    }
    let gaps: Vec<u32> = spits.windows(2).map(|w| w[1] - w[0]).collect();
    eprintln!("fire slime: spits at ticks {spits:?}, gaps {gaps:?}");
    assert!(!gaps.is_empty() && gaps.iter().all(|g| g % 120 == 0), "every 2 s: {gaps:?}");
}

#[test]
fn fire_slime_takes_two_stomps() {
    let mut p = Play::new(FIRE_SLIME);
    let pl = p.id("Player");
    let slime = p.id("FireSlime");
    p.step(10);
    p.events();
    let mut stomps = Vec::new();
    for _ in 0..40 {
        if p.hidden(&slime) || p.health(&pl) <= 1.0 { break; }
        // Line up a little to one side of the slime, then jump onto it.
        let sx = p.x(&slime);
        let from = if p.x(&pl) < sx { sx - 1.6 } else { sx + 1.6 };
        p.walk_to(&pl, from);
        p.key("Space", true);
        for t in 0..70 {
            p.step(1);
            if t == 25 { p.key("Space", false); }
            let dx = p.x(&slime) - p.x(&pl);
            let want = if dx > 0.1 { Some("ArrowRight") } else if dx < -0.1 { Some("ArrowLeft") } else { None };
            p.key("ArrowRight", want == Some("ArrowRight") && t > 4);
            p.key("ArrowLeft", want == Some("ArrowLeft") && t > 4);
            let ev = p.events();
            for s in Play::named(&ev, "Stomped") {
                if s["target"] == slime.as_str() { stomps.push((p.ticks, p.ent(&slime)["health"].clone())); }
            }
            if p.ent(&pl)["grounded"] == true && t > 10 { break; }
        }
        p.key("ArrowRight", false);
        p.key("ArrowLeft", false);
        p.key("Space", false);
        p.step(30);
    }
    eprintln!("fire slime: stomps {stomps:?}; slime hidden {} player health {}", p.hidden(&slime), p.health(&pl));
    assert!(stomps.len() >= 2, "stomped twice: {stomps:?}");
    assert_eq!(stomps[0].1, 1.0, "the first stomp leaves it at 1");
    assert!(p.hidden(&slime), "the second kills it");
}

// ── 3. Hammer and Umbrella ──────────────────────────────────────────────────

#[test]
fn hammer_then_umbrella() {
    let mut p = Play::new(HAMMER);
    let pl = p.id("Player");
    let hammer = p.id("Hammer");
    let umbrella = p.id("Umbrella");
    let thrown = p.pool("ThrownHammer");
    assert_eq!(thrown.len(), 2);
    p.step(10);
    assert_eq!(p.class_of(&pl), "Player");

    // Walk onto the Hammer.
    p.events();
    p.key("ArrowRight", true);
    let mut at = None;
    for _ in 0..200 {
        p.step(1);
        if p.class_of(&pl) == "HammerPlayer" { at = Some(p.x(&pl)); break; }
    }
    p.key("ArrowRight", false);
    let at = at.expect("walking onto the hammer made a HammerPlayer");
    let ev = p.events();
    let pu = Play::named(&ev, "PoweredUp");
    let left = p.ent(&pl)["wraps"][0]["left"].as_f64().unwrap();
    eprintln!("hammer: became HammerPlayer at x {at:.2}; PoweredUp {:?}; {left:.2} s left", pu.iter().map(|e| e["data"].clone()).collect::<Vec<_>>());
    assert_eq!(pu.len(), 1);
    assert_eq!(pu[0]["data"]["power"], "Hammer");
    assert!((left - 10.0).abs() < 0.05, "for the Hammer's 10 s");
    assert!(p.hidden(&hammer), "the pickup is used up");

    // Back out in the open, facing left, throw.
    p.walk_to(&pl, 4.0);
    p.tap("X");
    let h = thrown.iter().find(|h| !p.hidden(h)).expect("attack threw a hammer").clone();
    assert!(thrown.iter().filter(|h| !p.hidden(h)).count() == 1, "one press, one hammer");
    let v0 = p.ent(&h)["velocity"].clone();
    let mut arc = vec![(p.x(&h), p.y(&h), p.vy(&h))];
    let mut turned = None;
    for t in 0..120 {
        p.step(1);
        if p.hidden(&h) { break; }
        arc.push((p.x(&h), p.y(&h), p.vy(&h)));
        if turned.is_none() && p.vy(&h) > 0.0 { turned = Some(t); }
    }
    let apex = arc.iter().map(|a| a.1).fold(f64::MAX, f64::min);
    let samples: Vec<String> = arc.iter().step_by(10).map(|(x, y, vy)| format!("({x:.2},{y:.2},vy {vy:.2})")).collect();
    eprintln!("hammer: thrown with velocity {v0}; from y {:.2} up to {apex:.2}; starts falling after {:?} ticks; in flight {} ticks; samples {}", arc[0].1, turned, arc.len(), samples.join(" "));
    assert!(v0[0].as_f64().unwrap() < -4.9 && v0[1].as_f64().unwrap() < -9.0, "forward (left) and up: {v0}");
    assert!(turned.is_some(), "then it comes down: an arc");
    assert!(arc.last().unwrap().0 < arc[0].0 - 2.0, "travelling forward");

    // Jump under a brick as a HammerPlayer: it breaks (a plain Player only bonks it, below).
    assert_eq!(p.field(&pl, "breaks_blocks"), true, "the hammer form breaks blocks");
    p.walk_to(&pl, 9.5);
    p.events();
    p.jump(25);
    p.step(40);
    let ev = p.events();
    let br = Play::named(&ev, "Broken");
    eprintln!("hammer: bump under (9,17) as HammerPlayer -> {:?}", br.iter().map(|e| e["data"].clone()).collect::<Vec<_>>());
    assert_eq!(br.len(), 1, "the brick broke");
    assert_eq!(br[0]["data"]["block"], "Brick");

    // Onto the Umbrella: the hammer form is swapped for the umbrella one.
    p.key("ArrowRight", true);
    let mut ok = false;
    for _ in 0..300 {
        p.step(1);
        if p.class_of(&pl) == "UmbrellaPlayer" { ok = true; break; }
    }
    p.key("ArrowRight", false);
    assert!(ok, "walking onto the umbrella made an UmbrellaPlayer: {}", p.ent(&pl));
    let wraps = p.ent(&pl)["wraps"].clone();
    eprintln!("umbrella: wraps now {wraps}; gravity_scale {}", p.field(&pl, "gravity_scale"));
    assert_eq!(wraps.as_array().unwrap().len(), 1, "swapped, not stacked: {wraps}");
    assert!(p.hidden(&umbrella));
    assert!((p.num(&pl, "gravity_scale") - 0.3).abs() < 1e-6);

    // A full jump in the open, against a plain Player's in a fresh scene.
    p.walk_to(&pl, 4.0);
    let y0 = p.y(&pl);
    let floaty = p.air_time(&pl);
    let mut q = Play::new(HAMMER);
    let qp = q.id("Player");
    q.walk_to(&qp, 4.0);
    let plain = q.air_time(&qp);
    eprintln!("umbrella: air time {floaty} ticks ({:.2} s) vs plain {plain} ticks ({:.2} s), from y {y0}", floaty as f64 / 60.0, plain as f64 / 60.0);
    assert!(floaty as f64 > plain as f64 * 1.5, "floats: {floaty} vs {plain}");
}

/// Control: the same scene with the Hammer moved out of the way, so the player stays plain.
/// A plain Player (`breaks_blocks` off) only bonks a brick; a HammerPlayer breaks it.
#[test]
fn plain_player_only_bonks_bricks() {
    let mut scene: J = serde_json::from_str(HAMMER).unwrap();
    for e in scene["entities"].as_array_mut().unwrap() {
        if e["chain"][0] == "Hammer" { e["fields"]["position"] = serde_json::json!([40, 20]); }
    }
    let json = scene.to_string();
    let mut p = Play::new(&json);
    let pl = p.id("Player");
    assert_eq!(p.field(&pl, "breaks_blocks"), false, "a plain Player doesn't break blocks");
    p.walk_to(&pl, 9.5);
    assert_eq!(p.class_of(&pl), "Player");
    let mut bonks = 0;
    for _ in 0..2 {
        p.walk_to(&pl, 9.5);
        p.events();
        p.jump(25);
        p.step(40);
        let ev = p.events();
        let b = Play::named(&ev, "Bumped");
        assert_eq!(b.len(), 1, "bumped it");
        assert_eq!(b[0]["data"]["block"], "Brick", "still a brick");
        assert!(Play::named(&ev, "Broken").is_empty(), "a bonk, not a break");
        bonks += 1;
    }
    eprintln!("plain: {bonks} bumps under (9,17) as a plain Player: Bumped Brick each time, never Broken");
}

// ── 4. Fire Flower ──────────────────────────────────────────────────────────

/// Bump the FlowerBlock at (6,17), then jump up beside it until the player is a
/// FirePlayer. Returns (the flower's resting y, whether it was grabbed).
fn flower_from_block(p: &mut Play, pl: &str) -> (f64, bool) {
    let flower = p.pool("FireFlower")[0].clone();
    p.step(20);
    p.events();
    bump_out(p, pl, 6.5);
    let ev = p.events();
    assert_eq!(Play::named(&ev, "Dropped").first().map(|d| d["target"].clone()), Some(J::String(flower.clone())), "the block drops the flower");
    assert!(!p.hidden(&flower), "the flower is out");
    let rest = p.y(&flower);
    p.walk_to(pl, 5.2);
    p.key("ArrowRight", true);
    p.key("Space", true);
    let mut got = false;
    for t in 0..90 {
        p.step(1);
        if t == 25 { p.key("Space", false); }
        if p.class_of(pl) == "FirePlayer" { got = true; break; }
    }
    p.key("ArrowRight", false);
    p.key("Space", false);
    (rest, got)
}

#[test]
fn fire_flower_fireballs_and_douse() {
    let mut p = Play::new(FLOWER);
    let pl = p.id("Player");
    let slime = p.id("Slime");
    let balls = p.pool("Fireball");
    assert_eq!(balls.len(), 2);
    let (rest, got) = flower_from_block(&mut p, &pl);
    assert!(got, "touching the flower made a FirePlayer: {}", p.ent(&pl));
    let w = p.ent(&pl)["wraps"].clone();
    eprintln!("fire flower: flower rested at y {rest}; player now {w}");
    assert!(w[0]["left"].is_null(), "duration 0: no time limit: {w}");
    p.step(600);
    assert_eq!(p.class_of(&pl), "FirePlayer", "still a FirePlayer 10 s later");

    // Face the Slime (patrolling x 18..24) from x 12 and throw.
    p.walk_to(&pl, 12.0);
    let sx = p.x(&slime);
    p.events();
    p.tap("X");
    let ball = balls.iter().find(|b| !p.hidden(b)).expect("attack threw a fireball").clone();
    assert_eq!(balls.iter().filter(|b| !p.hidden(b)).count(), 1, "one press, one fireball");
    let (bx, by) = (p.x(&ball), p.y(&ball));
    p.step(1);
    let v = p.ent(&ball)["velocity"].clone();
    eprintln!("fire flower: fireball from ({bx:.2},{by:.2}) velocity {v}; slime at x {sx:.2}, health {}", p.health(&slime));
    assert!((v[0].as_f64().unwrap() - 11.0).abs() < 0.05 && v[1].as_f64().unwrap().abs() < 0.05, "straight ahead at 11: {v}");
    let mut killed = None;
    let mut path = Vec::new();
    for t in 0..120 {
        p.step(1);
        if !p.hidden(&ball) { path.push(p.x(&ball)); }
        let ev = p.events();
        if Play::named(&ev, "Died").iter().any(|d| d["source"] == slime.as_str()) || p.hidden(&slime) { killed = Some((t, Play::named(&ev, "Hit"))); break; }
    }
    let (kt, hits) = killed.unwrap_or_else(|| panic!("the fireball killed the slime: slime {} last ball x {:?}", p.ent(&slime), path.last()));
    eprintln!("fire flower: slime died {kt} ticks after the throw at x {:.2}; hits {:?}", p.x(&slime), hits.iter().map(|h| (h["source"].clone(), h["target"].clone())).collect::<Vec<_>>());
    p.step(2);
    assert!(p.hidden(&slime), "the slime is gone");

    // Get hit: walk into the Cinder Slime near x 36. The fire goes out.
    p.events();
    p.key("ArrowRight", true);
    let mut doused = None;
    let mut hold = 0;
    for _ in 0..900 {
        // Hop over whatever stops us (the wall at x 26).
        let e = p.ent(&pl);
        if hold == 0 && e["grounded"] == true && e["velocity"][0].as_f64().unwrap().abs() < 0.5 && p.ticks > 0 { hold = 25; p.key("Space", true); }
        p.step(1);
        if hold > 0 { hold -= 1; if hold == 0 { p.key("Space", false); } }
        let ev = p.events();
        if let Some(h) = Play::named(&ev, "Hit").into_iter().find(|h| h["target"] == pl.as_str()) {
            doused = Some(h);
            break;
        }
    }
    p.key("Space", false);
    p.key("ArrowRight", false);
    let h = doused.expect("the player walked into the cinder slime and was hit");
    p.step(2);
    eprintln!("fire flower: hit by {} at x {:.2}; class now {}, wraps {}, health {}", h["source"], p.x(&pl), p.class_of(&pl), p.ent(&pl)["wraps"], p.health(&pl));
    assert_eq!(p.class_of(&pl), "Player", "Douse unwrapped it");
    assert!(p.ent(&pl)["wraps"].is_null());
    // A plain Player's attack no longer throws.
    p.walk_to(&pl, p.x(&pl) - 3.0);
    p.tap("X");
    p.step(2);
    assert!(balls.iter().all(|b| p.hidden(b)), "no fireballs once doused");
}

// ── 5. Chest ────────────────────────────────────────────────────────────────

#[test]
fn chest_opens_with_e_once_and_gives_a_sword() {
    let mut p = Play::new(CHEST);
    let pl = p.id("Player");
    let chest = p.id("Chest");
    let slime = p.id("Slime");
    let sword = p.pool("Sword");
    assert_eq!(sword.len(), 1, "one sword inside");
    let sword = sword[0].clone();
    p.step(10);
    assert_eq!(p.field(&chest, "opened"), false);
    assert_eq!(p.ent(&chest)["animation"], "idle");

    // E away from the chest: nothing.
    p.walk_to(&pl, 6.0);
    p.tap("E");
    p.step(10);
    assert_eq!(p.field(&chest, "opened"), false, "E from 3 tiles away does nothing");
    assert!(p.hidden(&sword));

    // Stand in it and press E.
    p.walk_to(&pl, 9.0);
    assert_eq!(p.field(&chest, "opened"), false, "walking in doesn't open it");
    let dmg0 = p.num(&pl, "attack_damage");
    p.events();
    p.tap("E");
    p.step(3);
    let ev = p.events();
    let opened = p.field(&chest, "opened");
    let anim = p.ent(&chest)["animation"].clone();
    let owner = p.field(&sword, "owner");
    let picked = Play::named(&ev, "PickedUp");
    eprintln!("chest: opened {opened}, animation {anim}, sword owner {owner}, PickedUp {:?}, attack_damage {dmg0} -> {}, sword damage {}", picked.iter().map(|e| (e["source"].clone(), e["target"].clone())).collect::<Vec<_>>(), p.num(&pl, "attack_damage"), p.num(&sword, "damage"));
    assert_eq!(opened, true);
    assert_eq!(anim, "open", "the animation rule plays open");
    assert_eq!(owner["ref"], pl.as_str(), "the player picked the sword up");
    assert_eq!(picked.len(), 1);
    assert_eq!(picked[0]["target"], sword.as_str());
    assert!(p.hidden(&sword), "held, so not drawn in the world");
    assert_eq!(dmg0, 1.0, "bare hands hit for 1");
    assert_eq!(p.num(&sword, "damage"), 2.0);
    assert_eq!(p.num(&pl, "attack_damage"), 2.0, "the sword sets the player's attack damage to its own");
    assert!((p.num(&pl, "attack_range") - 1.5).abs() < 1e-6, "and its range");

    // E again: still open, no second sword (and the only one is held).
    p.tap("E");
    p.step(10);
    let ev = p.events();
    assert!(Play::named(&ev, "PickedUp").is_empty() && Play::named(&ev, "Spawned").is_empty(), "nothing more comes out: {ev:?}");
    assert_eq!(p.field(&chest, "opened"), true);

    // Swing it at the Slime.
    let mut killed = None;
    for _ in 0..600 {
        let dx = p.x(&slime) - p.x(&pl);
        if dx.abs() < 1.1 {
            p.key("ArrowRight", false);
            p.key("ArrowLeft", false);
            p.tap("X");
            p.step(2);
            if p.hidden(&slime) { killed = Some(dx); break; }
            continue;
        }
        p.key("ArrowRight", dx > 0.0);
        p.key("ArrowLeft", dx < 0.0);
        p.step(1);
    }
    p.key("ArrowRight", false);
    p.key("ArrowLeft", false);
    let dx = killed.expect("the sword swing killed the slime");
    eprintln!("chest: swung at the slime from {dx:.2} tiles; slime gone; player health {}", p.health(&pl));
}

// ── 6. Extra Heart ──────────────────────────────────────────────────────────

fn hud(p: &Play) -> String { p.field(&p.id("HeartsHUD"), "text").as_str().unwrap().to_string() }

#[test]
fn extra_heart_raises_max_health() { extra_heart_full(HEART) }

#[test]
fn extra_heart_when_hurt() { extra_heart_hurt(HEART) }

fn extra_heart_full(json: &str) {
    let mut p = Play::new(json);
    let pl = p.id("Player");
    let heart = p.id("Heart");
    p.step(5);
    let before = hud(&p);
    assert_eq!(before, "♥♥♥");
    assert_eq!((p.num(&pl, "max_health"), p.health(&pl)), (3.0, 3.0));
    p.events();
    p.walk_to(&pl, 8.0);
    let ev = p.events();
    let pu = Play::named(&ev, "PoweredUp");
    p.step(2);
    let after = hud(&p);
    eprintln!("extra heart: PoweredUp {:?}; max_health {} health {}; HUD {before:?} -> {after:?}", pu.iter().map(|e| e["data"].clone()).collect::<Vec<_>>(), p.num(&pl, "max_health"), p.health(&pl));
    assert_eq!(pu.len(), 1);
    assert_eq!(pu[0]["data"]["power"], "Heart");
    assert!(p.hidden(&heart));
    assert_eq!((p.num(&pl, "max_health"), p.health(&pl)), (4.0, 4.0), "one more heart, and it's full");
    assert_eq!(after, "♥♥♥♥");
}

fn extra_heart_hurt(json: &str) {
    let mut p = Play::new(json);
    let pl = p.id("Player");
    let heart = p.id("Heart");
    let slime = p.id("Slime");
    p.step(5);
    // Jump over the heart (x 8) on the way to the Slime.
    p.walk_to(&pl, 5.5);
    p.key("ArrowRight", true);
    p.key("Space", true);
    p.step(25);
    p.key("Space", false);
    p.settle(&pl);
    assert!(!p.hidden(&heart), "jumped clear over the heart (player at x {:.2})", p.x(&pl));
    // Walk into the Slime once.
    p.events();
    let mut hurt = false;
    for _ in 0..600 {
        p.step(1);
        let ev = p.events();
        if Play::named(&ev, "Hit").iter().any(|h| h["target"] == pl.as_str() && h["source"] == slime.as_str()) { hurt = true; break; }
    }
    p.key("ArrowRight", false);
    assert!(hurt, "the slime hit the player");
    p.step(2);
    assert_eq!(p.health(&pl), 2.0);
    let hurt_hud = hud(&p);
    assert_eq!(hurt_hud, "♥♥♡");
    // Back to the heart (back over open ground; the hit's knockback already moved us left).
    p.walk_to(&pl, 8.0);
    p.step(2);
    let after = hud(&p);
    eprintln!("extra heart (hurt): HUD {hurt_hud:?} -> {after:?}; max_health {} health {}", p.num(&pl, "max_health"), p.health(&pl));
    assert!(p.hidden(&heart), "picked up");
    assert_eq!((p.num(&pl, "max_health"), p.health(&pl)), (4.0, 3.0), "one more heart, healed by one");
    assert_eq!(after, "♥♥♥♡");
}

// ── 7. Friendly NPC ─────────────────────────────────────────────────────────

#[test]
fn npc_talks_and_pauses_the_game() {
    let mut p = Play::new(NPC);
    let pl = p.id("Player");
    let villager = p.id("Villager");
    let bx = p.id("DialogueBox");
    let game = p.id("Game");
    let slime = p.id("Slime");
    p.step(10);
    let shown = |p: &Play| (p.field(&bx, "visible") == true, p.field(&bx, "text").as_str().unwrap_or("").to_string(), p.num(&game, "time_scale"));
    assert_eq!(shown(&p), (false, String::new(), 1.0));

    // E from too far away: nothing.
    p.walk_to(&pl, 6.0);
    let far = (p.x(&villager) - p.x(&pl)).abs();
    p.tap("E");
    p.step(5);
    assert_eq!(shown(&p), (false, String::new(), 1.0), "E from {far:.2} tiles does nothing");

    // Next to the villager.
    p.walk_to(&pl, 8.2);
    let near = (p.x(&villager) - p.x(&pl)).abs();
    p.tap("E");
    p.step(5);
    let s1 = shown(&p);
    eprintln!("npc: E at {far:.2} tiles: nothing; at {near:.2} tiles -> {s1:?}");
    assert_eq!(s1, (true, "Hello, traveller!".to_string(), 0.0), "the first line, and the game pauses");

    // Paused: the slime holds still.
    let sx = p.x(&slime);
    p.step(60);
    assert_eq!(p.x(&slime), sx, "the world is frozen while talking");
    // So does the player, even holding a key.
    let px = p.x(&pl);
    p.key("ArrowRight", true);
    p.step(30);
    p.key("ArrowRight", false);
    assert_eq!(p.x(&pl), px, "the player can't walk away mid-conversation");

    p.tap("E");
    p.step(5);
    let s2 = shown(&p);
    p.tap("E");
    p.step(5);
    let s3 = shown(&p);
    p.tap("E");
    p.step(5);
    let s4 = shown(&p);
    eprintln!("npc: then {s2:?}, {s3:?}, {s4:?}; slime at {sx:.2} held still for 1.5 s");
    assert_eq!(s2, (true, "Slimes past the wall. Stomp them!".to_string(), 0.0));
    assert_eq!(s3, (true, "Good luck.".to_string(), 0.0));
    assert_eq!(s4, (false, String::new(), 1.0), "closed, and the game runs again");
    let mut moved: f64 = 0.0;
    for _ in 0..60 { p.step(1); moved = moved.max((p.x(&slime) - sx).abs()); }
    eprintln!("npc: after closing, the slime moves up to {moved:.2} tiles in 1 s");
    assert!(moved > 0.5, "the slime moves again");
    assert_eq!(p.num(&villager, "line"), 0.0, "the talk starts over");
}
