//! Software renderer: pixel-perfect blits into a low-res RGBA framebuffer.
//! The host scales the frame up with nearest-neighbour sampling.

use crate::api::TILE_PX;
use crate::math::Vec2;
use crate::scene::parse_color;
use crate::world::*;
use std::collections::HashMap;

pub struct Sprite {
    pub w: usize,
    pub h: usize,
    pub rgba: Vec<u8>,
}

/// A named animation clip, `<sheet>@<clip>`, whose frames are sprites `<sheet>@<clip>#<i>`.
#[derive(Clone, Debug)]
pub struct Clip {
    pub fps: f32,
    pub frames: usize,
    pub looped: bool,
}

/// The sprite to draw for `sheet` playing `clip` at `t` seconds (falls back to idle, then the static sprite).
fn frame_name(sheet: &str, clip: &str, t: f32, speed: f32, clips: &HashMap<String, Clip>) -> String {
    for name in [clip, "idle"] {
        let key = format!("{sheet}@{name}");
        if let Some(c) = clips.get(&key) {
            if c.frames == 0 { continue; }
            let i = (t * c.fps * speed).floor().max(0.0) as usize;
            let i = if c.looped { i % c.frames } else { i.min(c.frames - 1) };
            return format!("{key}#{i}");
        }
    }
    sheet.to_string()
}

pub struct Frame {
    pub w: usize,
    pub h: usize,
    pub px: Vec<u8>,
}

impl Frame {
    pub fn new(w: usize, h: usize) -> Self {
        Frame { w, h, px: vec![0; w * h * 4] }
    }

    #[inline]
    fn put(&mut self, x: i32, y: i32, c: [u8; 3], a: u8) {
        if x < 0 || y < 0 || x as usize >= self.w || y as usize >= self.h || a == 0 { return; }
        let i = (y as usize * self.w + x as usize) * 4;
        if a == 255 {
            self.px[i..i + 3].copy_from_slice(&c);
        } else {
            for k in 0..3 {
                let d = self.px[i + k] as u32;
                self.px[i + k] = ((c[k] as u32 * a as u32 + d * (255 - a as u32)) / 255) as u8;
            }
        }
        self.px[i + 3] = 255;
    }

    fn fill_rect(&mut self, x0: i32, y0: i32, x1: i32, y1: i32, c: [u8; 3], a: u8) {
        for y in y0.max(0)..y1.min(self.h as i32) {
            for x in x0.max(0)..x1.min(self.w as i32) {
                self.put(x, y, c, a);
            }
        }
    }
}

/// World → framebuffer transform.
#[derive(Clone, Copy, Debug)]
pub struct View {
    pub center: Vec2,
    pub zoom: f32,
    /// Pixels per tile.
    pub scale: f32,
    /// Top-left of the frame in world pixels. Deliberately *not* rounded: every blit
    /// rounds `world_px - origin`, i.e. relative to the camera, so a sprite the camera
    /// is following stays perfectly still on screen while the world scrolls by whole
    /// pixels (rounding both separately makes the followed sprite shake by a pixel).
    pub origin: Vec2,
}

impl View {
    pub fn new(center: Vec2, zoom: f32, fb: &Frame) -> Self {
        let scale = TILE_PX * zoom.max(0.125);
        let origin = Vec2::new(center.x * scale - fb.w as f32 / 2.0, center.y * scale - fb.h as f32 / 2.0);
        View { center, zoom, scale, origin }
    }
    pub fn to_screen(&self, p: Vec2) -> (f32, f32) {
        (p.x * self.scale - self.origin.x, p.y * self.scale - self.origin.y)
    }
}

fn mix(a: [u8; 3], b: [u8; 3], t: f32) -> [u8; 3] {
    let m = |x: u8, y: u8| (x as f32 + (y as f32 - x as f32) * t).round().clamp(0.0, 255.0) as u8;
    [m(a[0], b[0]), m(a[1], b[1]), m(a[2], b[2])]
}

const LAVENDER: [u8; 3] = [0xcb, 0xbc, 0xff];
const INK: [u8; 3] = [0x0d, 0x10, 0x30];

/// Blit a sprite with its bottom-left at (x, y_bottom), scaled by `s` (frame px per art px).
fn blit(fb: &mut Frame, sp: &Sprite, x: f32, y_bottom: f32, s: f32, flip: bool, tint: [u8; 3], fade: ([u8; 3], f32)) {
    let dw = (sp.w as f32 * s).round() as i32;
    let dh = (sp.h as f32 * s).round() as i32;
    let x0 = x.round() as i32;
    let y0 = (y_bottom - sp.h as f32 * s).round() as i32;
    if x0 + dw < 0 || y0 + dh < 0 || x0 >= fb.w as i32 || y0 >= fb.h as i32 { return; }
    let tinted = tint != [255, 255, 255];
    for dy in 0..dh {
        let sy = ((dy as f32 + 0.5) / s) as usize;
        if sy >= sp.h { continue; }
        for dx in 0..dw {
            let mut sx = ((dx as f32 + 0.5) / s) as usize;
            if sx >= sp.w { continue; }
            if flip { sx = sp.w - 1 - sx; }
            let i = (sy * sp.w + sx) * 4;
            let a = sp.rgba[i + 3];
            if a == 0 { continue; }
            let mut c = [sp.rgba[i], sp.rgba[i + 1], sp.rgba[i + 2]];
            if tinted { for k in 0..3 { c[k] = ((c[k] as u32 * tint[k] as u32) / 255) as u8; } }
            if fade.1 > 0.0 { c = mix(c, fade.0, fade.1); }
            fb.put(x0 + dx, y0 + dy, c, a);
        }
    }
}

// ── Backdrops ────────────────────────────────────────────────────────────────
// Fantasy parallax scenery, drawn procedurally in screen space. Every color is
// mixed from the stage's `background`, so a stage's color still sets the mood.

const NIGHT: [u8; 3] = [0x0b, 0x09, 0x2a];
const VIOLET: [u8; 3] = [0x7a, 0x4f, 0xd0];
const ROSE: [u8; 3] = [0xff, 0x86, 0xb4];
const EMBER: [u8; 3] = [0xff, 0xc8, 0x7a];
const MOONLIGHT: [u8; 3] = [0xfb, 0xf3, 0xd6];
const PEAK: [u8; 3] = [0x2a, 0x1c, 0x6a];
const SNOW: [u8; 3] = [0xe9, 0xe0, 0xff];
const KEEP: [u8; 3] = [0x17, 0x0e, 0x3c];
const PINE: [u8; 3] = [0x12, 0x3a, 0x4e];
const CRYSTAL_A: [u8; 3] = [0x6e, 0xf0, 0xff];
const CRYSTAL_B: [u8; 3] = [0xff, 0x7a, 0xe0];
const CAVE_GLOW: [u8; 3] = [0x5a, 0x34, 0xb8];
const CAVE_ROCK: [u8; 3] = [0x1a, 0x12, 0x40];
const CAVE_TEAL: [u8; 3] = [0x2f, 0xb8, 0xc8];

/// Cheap integer hash for stable, scroll-locked scatter (stars, windows, trees).
fn hash(x: i32, y: i32) -> u32 {
    let mut h = (x as u32).wrapping_mul(0x27d4_eb2d) ^ (y as u32).wrapping_mul(0x1656_67b1);
    h ^= h >> 15;
    h = h.wrapping_mul(0x85eb_ca6b);
    h ^= h >> 13;
    h
}

/// Piecewise-linear gradient through `stops` (t in 0..1).
fn gradient(t: f32, stops: &[(f32, [u8; 3])]) -> [u8; 3] {
    let t = t.clamp(0.0, 1.0);
    for w in stops.windows(2) {
        let ((t0, c0), (t1, c1)) = (w[0], w[1]);
        if t <= t1 { return mix(c0, c1, (t - t0) / (t1 - t0).max(1e-6)); }
    }
    stops[stops.len() - 1].1
}

/// Triangle wave in 0..1 with period 1.
fn tri(x: f32) -> f32 {
    let f = x - x.floor();
    1.0 - (f * 2.0 - 1.0).abs()
}

/// Banded vertical gradient (3px bands read as pixel art, not a smooth blur).
fn fill_bands(fb: &mut Frame, stops: &[(f32, [u8; 3])]) {
    for y in 0..fb.h {
        let band = (y / 3 * 3) as f32 / fb.h as f32;
        let c = gradient(band, stops);
        for x in 0..fb.w { fb.put(x as i32, y as i32, c, 255); }
    }
}

/// Scroll offset of a parallax layer, in screen px.
fn layer_x(view: &View, par: f32) -> i32 { (view.origin.x * par).floor() as i32 }
fn layer_y(view: &View, par: f32) -> i32 { (view.origin.y * par * 0.15) as i32 }

/// The stage's scenery (`Auto` picks the cavern for a cave tileset). Parallax is
/// scaled by moving the camera the layers see; 0 makes the backdrop a still picture.
fn sky(fb: &mut Frame, view: &View, bg: [u8; 3], scenery: &Scenery, cave_tiles: bool) {
    let view = &View { origin: view.origin * scenery.parallax, ..*view };
    match scenery.style.as_str() {
        "None" => fill_bands(fb, &[(0.0, bg), (1.0, bg)]),
        "Cavern" => cavern(fb, view, bg, scenery),
        "Twilight" => night_meadow(fb, view, bg, scenery),
        _ if cave_tiles => cavern(fb, view, bg, scenery),
        _ => night_meadow(fb, view, bg, scenery),
    }
}

/// Starry twilight: moon, snowy peaks, hilltop castles, a pine forest, fireflies.
fn night_meadow(fb: &mut Frame, view: &View, bg: [u8; 3], sc: &Scenery) {
    let (w, h) = (fb.w as i32, fb.h as i32);
    fill_bands(fb, &[
        (0.0, mix(bg, NIGHT, 0.35)),
        (0.42, mix(bg, VIOLET, 0.5)),
        (0.7, mix(bg, ROSE, 0.62)),
        (0.86, mix(bg, EMBER, 0.6)),
    ]);

    // Stars, thinning toward the horizon; a few are four-point sparkles.
    let sx = layer_x(view, 0.03);
    for y in 0..if sc.shows("stars") { h * 6 / 10 } else { 0 } {
        for x in 0..w {
            let r = hash(x + sx, y);
            let fade = 1.0 - y as f32 / (h as f32 * 0.6);
            if r % 700 == 0 {
                fb.put(x, y, MOONLIGHT, (120.0 + 135.0 * fade) as u8);
            } else if r % 9000 == 1 {
                let c = mix(MOONLIGHT, CRYSTAL_A, 0.3);
                fb.put(x, y, c, 255);
                for (dx, dy) in [(-1, 0), (1, 0), (0, -1), (0, 1)] { fb.put(x + dx, y + dy, c, 150); }
            }
        }
    }

    // Moon with a soft halo and a few craters.
    let mr = (h as f32 * 0.085).max(5.0);
    let (mx, my) = (w as f32 * 0.78 - view.origin.x * 0.02, h as f32 * 0.2);
    let halo = mr * 2.2;
    for y in if sc.shows("moon") { (my - halo) as i32..=(my + halo) as i32 } else { 1..=0 } {
        for x in (mx - halo) as i32..=(mx + halo) as i32 {
            let d = ((x as f32 - mx).powi(2) + (y as f32 - my).powi(2)).sqrt();
            if d <= mr {
                let crater = hash(x / 2, y / 2) % 11 == 0 && d < mr - 1.5;
                fb.put(x, y, if crater { mix(MOONLIGHT, ROSE, 0.25) } else { MOONLIGHT }, 255);
            } else if d <= halo {
                // stepped halo rings
                let ring = ((halo - d) / (halo - mr) * 3.0).floor() / 3.0;
                fb.put(x, y, MOONLIGHT, (ring * 46.0) as u8);
            }
        }
    }

    // Far mountains: jagged violet peaks with snow caps.
    let (px, py) = (layer_x(view, 0.12), layer_y(view, 0.12));
    let peak = mix(bg, PEAK, 0.85);
    let snow = mix(peak, SNOW, 0.72);
    for x in 0..if sc.shows("mountains") { w } else { 0 } {
        let wx = (x + px) as f32;
        let ridge = tri(wx / 61.0) * 0.6 + tri(wx / 23.0 + 0.3) * 0.25 + tri(wx / 9.0) * 0.06;
        let top = (h as f32 * 0.58 - ridge * h as f32 * 0.32) as i32 - py;
        for y in top.max(0)..h {
            let snowy = ridge > 0.55 && y < top + 4 + (hash(x + px, 3) % 4) as i32;
            fb.put(x, y, if snowy { snow } else { peak }, 255);
        }
    }

    // Mid hills crowned with castles; lit windows.
    let (cx, cy) = (layer_x(view, 0.3), layer_y(view, 0.3));
    let keep = mix(bg, KEEP, 0.85);
    let mut windows: Vec<(i32, i32)> = Vec::new();
    for x in 0..if sc.shows("castles") { w } else { 0 } {
        let wx = x + cx;
        let fx = wx as f32;
        let hill = ((fx * 0.018).sin() * 0.5 + (fx * 0.007 + 1.3).sin()) * h as f32 * 0.05;
        let ground = (h as f32 * 0.7 - hill) as i32 / 2 * 2 - cy;
        let mut top = ground;
        let seg = wx.div_euclid(170);
        let lx = wx.rem_euclid(170);
        if hash(seg, 7) % 3 != 0 && (40..=100).contains(&lx) {
            let tower = |a: i32| (a..a + 9).contains(&lx);
            let wall = ground - 14 - if lx % 4 < 2 { 2 } else { 0 };
            top = top.min(wall);
            for (a, th) in [(40, 30), (68, 40), (92, 30)] {
                if tower(a) {
                    let t = ground - th;
                    let roof = 9 - (lx - (a + 4)).abs() * 2; // pointed spire
                    top = top.min(t - roof.max(0));
                    // windows: two lit slits per tower
                    if lx == a + 4 {
                        for wy in [t + 5, t + 12] {
                            if hash(seg * 3 + a, wy) % 4 != 0 { windows.push((x, wy)); }
                        }
                    }
                    if lx == a + 4 && a == 68 { fb.fill_rect(x, t - 13, x + 1, t - 9, keep, 255); } // flagpole
                    if a == 68 && (a + 5..a + 9).contains(&lx) { fb.fill_rect(x, t - 13, x + 1, t - 11, ROSE, 255); }
                }
            }
        }
        for y in top.max(0)..h { fb.put(x, y, keep, 255); }
    }
    for (x, y) in windows { fb.fill_rect(x, y, x + 1, y + 2, EMBER, 255); }

    // Near pine forest.
    let (fx0, fy) = (layer_x(view, 0.55), layer_y(view, 0.55));
    let pine = mix(bg, PINE, 0.75);
    for x in 0..if sc.shows("forest") { w } else { 0 } {
        let wx = x + fx0;
        let cell = wx.div_euclid(11);
        let lx = wx.rem_euclid(11) - 5;
        let tall = 16 + (hash(cell, 11) % 14) as i32;
        let base = (h as f32 * 0.86) as i32 - fy + ((wx as f32 * 0.05).sin() * 3.0) as i32;
        // tiered pine: width shrinks with height, with notches every 5px
        let mut top = base;
        for dy in 0..tall {
            let tier = dy % 6;
            let half = ((tall - dy) as f32 * 0.32) as i32 + if tier < 2 { 1 } else { 0 };
            if lx.abs() <= half { top = base - dy; }
        }
        for y in top.max(0)..h { fb.put(x, y, pine, 255); }
    }

    // Fireflies drifting above the trees.
    let ff = layer_x(view, 0.7);
    for y in (h * 6 / 10)..if sc.shows("fireflies") { h * 9 / 10 } else { 0 } {
        for x in 0..w {
            let r = hash(x + ff, y + 911);
            if r % 2600 == 0 {
                let c = if r % 3 == 0 { CRYSTAL_A } else { EMBER };
                fb.put(x, y, c, 255);
                for (dx, dy) in [(-1, 0), (1, 0), (0, -1), (0, 1)] { fb.put(x + dx, y + dy, c, 70); }
            }
        }
    }
}

/// Crystal cavern: hanging stalactites, rising stalagmites, glowing crystal veins.
fn cavern(fb: &mut Frame, view: &View, bg: [u8; 3], sc: &Scenery) {
    let (w, h) = (fb.w as i32, fb.h as i32);
    fill_bands(fb, &[
        (0.0, mix(bg, CAVE_GLOW, 0.35)),
        (0.45, mix(bg, CAVE_GLOW, 0.7)),
        (0.75, mix(bg, mix(CAVE_GLOW, CAVE_TEAL, 0.55), 0.65)),
        (1.0, mix(bg, CAVE_TEAL, 0.35)),
    ]);

    let rock_layers: &[(f32, f32, f32)] = if sc.shows("rocks") { &[(0.15, 0.45, 0.32), (0.4, 0.85, 0.24)] } else { &[] };
    for &(par, shade, reach) in rock_layers {
        let (ox, oy) = (layer_x(view, par), layer_y(view, par));
        let rock = mix(mix(bg, CAVE_GLOW, 0.3), CAVE_ROCK, shade);
        for x in 0..w {
            let wx = x + ox;
            let cell = wx.div_euclid(13);
            let lx = (wx.rem_euclid(13) - 6).abs();
            let len = (hash(cell, (par * 100.0) as i32) % 100) as f32 / 100.0;
            // stalactite from the ceiling
            let point = (h as f32 * reach * (0.35 + len)) as i32 - oy / 2;
            let down = (point + oy / 2 - lx * 4).max(2) - oy / 2;
            let tip = if len > 0.7 { if cell % 2 == 0 { CRYSTAL_A } else { CRYSTAL_B } } else { rock };
            for y in 0..down.min(h) { fb.put(x, y, if y >= point - 6 { tip } else { rock }, 255); }
            // stalagmite from the floor
            let up = ((h as f32 * reach * 0.7 * (1.0 - len * 0.6)) as i32 - lx * 3).max(3);
            let floor = h - up - oy / 2;
            for y in floor.max(0)..h { fb.put(x, y, rock, 255); }
        }
    }

    // Glowing crystal clusters with halos.
    let ox = layer_x(view, 0.4);
    for cell in if sc.shows("crystals") { (ox / 37 - 1)..=((ox + w) / 37 + 1) } else { 1..=0 } {
        let r = hash(cell, 77);
        if r % 2 == 0 { continue; }
        let x = cell * 37 + (r % 30) as i32 - ox;
        let y = h * 3 / 10 + (r / 7 % (h as u32 * 4 / 10)) as i32;
        let c = if r % 3 == 0 { CRYSTAL_B } else { CRYSTAL_A };
        for d in 1..12 { // stepped halo
            for dy in -d..=d { for dx in -d..=d { if dx * dx + dy * dy <= d * d && dx * dx + dy * dy > (d - 1) * (d - 1) { fb.put(x + dx, y - 4 + dy, c, (60 - (d / 3) * 14) as u8); } } }
        }
        let dark = mix(c, CAVE_ROCK, 0.45);
        for (dx, len) in [(-3, 4), (-1, 9), (1, 7), (3, 3)] { // shards: lit left face, shaded right
            for dy in 0..len {
                let top = dy == len - 1;
                fb.put(x + dx, y - dy, if top { MOONLIGHT } else { c }, 255);
                if !top { fb.put(x + dx + 1, y - dy, dark, 255); }
            }
        }
    }

    // Drifting motes.
    for y in 0..if sc.shows("motes") { h } else { 0 } {
        for x in 0..w {
            let r = hash(x + layer_x(view, 0.6), y + 404);
            if r % 1800 == 0 { fb.put(x, y, if r % 2 == 0 { CRYSTAL_A } else { CRYSTAL_B }, 200); }
        }
    }
}


fn tile_sprite(style: &str, exposed_top: bool) -> &'static str {
    match (style, exposed_top) {
        ("cave", true) => "tile_stone_top",
        ("cave", false) => "tile_stone",
        ("frost", true) => "tile_snow",
        ("frost", false) => "tile_ice",
        (_, true) => "tile_grass",
        (_, false) => "tile_dirt",
    }
}

fn draw_tilemap(fb: &mut Frame, view: &View, e: &Entity, t: &TileGrid, sprites: &HashMap<String, Sprite>, bg: [u8; 3]) {
    let o = e.position();
    let s = view.scale / TILE_PX;
    // Background layers fade into the sky so they read as distant.
    let fade = if t.layer == Layer::Background { (mix(bg, VIOLET, 0.3), 0.55) } else { (INK, 0.0) };
    // visible tile range
    let x0 = ((view.origin.x / view.scale) - o.x).floor().max(0.0) as i32;
    let y0 = ((view.origin.y / view.scale) - o.y).floor().max(0.0) as i32;
    let x1 = (x0 + (fb.w as f32 / view.scale) as i32 + 2).min(t.w as i32);
    let y1 = (y0 + (fb.h as f32 / view.scale) as i32 + 2).min(t.h as i32);
    for ty in y0..y1 {
        for tx in x0..x1 {
            let Some(block) = t.block(t.at(tx, ty)) else { continue };
            // A block with its own sprite draws it; plain terrain follows the tilemap's style.
            let name = match &block.sprite {
                Some(s) if sprites.contains_key(s) => s.as_str(),
                _ => tile_sprite(&t.style, t.at(tx, ty - 1) == 0),
            };
            let (sx, sy) = view.to_screen(Vec2::new(o.x + tx as f32, o.y + ty as f32 + 1.0));
            if let Some(sp) = sprites.get(name) {
                blit(fb, sp, sx, sy, s, false, [255, 255, 255], fade);
            } else {
                let c = if t.layer == Layer::Background { mix(LAVENDER, INK, 0.6) } else { LAVENDER };
                fb.fill_rect(sx as i32, (sy - view.scale) as i32, (sx + view.scale) as i32, sy as i32, c, 255);
            }
        }
    }
}

/// Atoms that never draw a body of their own. Anything else draws its Sprite
/// child, else its own `sprite`; one with neither (a zone, a text box, an
/// inventory: the editor sends no sprite for classes without game art) draws nothing.
fn is_scenery(_world: &World, e: &Entity) -> bool {
    ["Stage", "Camera", "Tilemap", "Sprite", "Keyboard", "Mouse"].iter().any(|c| e.is(c))
}

pub fn render(world: &World, sprites: &HashMap<String, Sprite>, clips: &HashMap<String, Clip>, fb: &mut Frame, view: &View) {
    let tilemaps: Vec<&Entity> = world.entities.iter().filter(|e| e.tiles.is_some() && !e.hidden()).collect();
    let cave = tilemaps.iter().any(|e| e.tiles.as_ref().is_some_and(|t| t.style == "cave"));
    sky(fb, view, world.stage.background, &world.stage.scenery, cave);
    let layer_of = |e: &&Entity| e.tiles.as_ref().unwrap().layer;
    for pass in [Layer::Background, Layer::Solid, Layer::OneWay] {
        for e in tilemaps.iter().filter(|e| layer_of(e) == pass) {
            draw_tilemap(fb, view, e, e.tiles.as_ref().unwrap(), sprites, world.stage.background);
        }
    }

    // Entities by z_index. A Sprite child, if present, supplies the image.
    let mut drawables: Vec<&Entity> = world.entities.iter().filter(|e| !is_scenery(world, e) && !e.hidden()).collect();
    drawables.sort_by(|a, b| a.num("z_index").total_cmp(&b.num("z_index")));
    let s = view.scale / TILE_PX;
    for e in drawables {
        let child = e.children.iter().map(|&c| &world.entities[c]).find(|c| c.is("Sprite") && !c.hidden());
        let (sheet, tint, flip, offset, speed) = match child {
            Some(c) => (Some(c.text("texture")), parse_color(&c.text("tint")), c.boolean("flip_x"), c.position(), c.num_or("anim_speed", 1.0)),
            None => (e.sprite.clone(), [255, 255, 255], false, Vec2::ZERO, 1.0),
        };
        let tint = if tint == [0x1d, 0x2a, 0x52] { [255, 255, 255] } else { tint }; // unparsable → none
        // Prefer the Sprite child's sheet; fall back to the class sprite if it isn't registered.
        let sheet = sheet.filter(|s| sprites.contains_key(s)).or_else(|| e.sprite.clone());
        let Some(sheet) = sheet else { continue };
        let name = frame_name(&sheet, &e.anim_clip, e.anim_time, speed, clips);
        let Some(sp) = sprites.get(&name).or_else(|| sprites.get(&sheet)) else { continue };
        // Attack swipe: the hitbox, briefly (combat.rs).
        if e.attack_flash > 0.0 {
            let (lo, hi) = crate::combat::attack_box(e);
            let (x0, y0) = view.to_screen(lo);
            let (x1, y1) = view.to_screen(hi);
            let a = (200.0 * e.attack_flash / crate::combat::ATTACK_FLASH) as u8;
            fb.fill_rect(x0.round() as i32, (y0 + (y1 - y0) * 0.25).round() as i32, x1.round() as i32, (y1 - (y1 - y0) * 0.2).round() as i32, [255, 255, 255], a / 2);
        }
        // Blink while invincible after a hit.
        if e.iframes > 0.0 && ((e.iframes / 0.07) as i32) % 2 == 1 { continue; }
        let p = e.position() + offset;
        let (sx, sy) = view.to_screen(p);
        blit(fb, sp, sx - sp.w as f32 * s / 2.0, sy, s, e.face_left ^ flip, tint, (INK, 0.0));
    }

    for e in tilemaps.iter().filter(|e| layer_of(e) == Layer::Foreground) {
        draw_tilemap(fb, view, e, e.tiles.as_ref().unwrap(), sprites, world.stage.background);
    }

    // Text last: world text (speech, labels) over everything, then on-screen text (HUD, dialogue) on top.
    let texts: Vec<&Entity> = world.entities.iter().filter(|e| !e.hidden() && !e.text("text").is_empty()).collect();
    for on_screen in [false, true] {
        let mut layer: Vec<&&Entity> = texts.iter().filter(|e| e.boolean("on_screen") == on_screen).collect();
        layer.sort_by(|a, b| a.num("z_index").total_cmp(&b.num("z_index")));
        for e in layer { draw_text(fb, view, e); }
    }
}

// ── Text ─────────────────────────────────────────────────────────────────────

/// Font pixels between glyphs and between lines.
const ADVANCE: i32 = crate::font::W + 1;
const LINE: i32 = crate::font::H + 2;

/// Split into lines on newlines (real or written `\n`), wrapping words at `max` characters (0 = no wrap).
fn wrap(text: &str, max: usize) -> Vec<String> {
    let mut out = Vec::new();
    for para in text.replace("\\n", "\n").split('\n') {
        if max == 0 || para.chars().count() <= max {
            out.push(para.to_string());
            continue;
        }
        let mut line = String::new();
        for word in para.split(' ') {
            let mut word = word.to_string();
            // A word longer than a line is broken where it has to be.
            while word.chars().count() > max {
                if !line.is_empty() { out.push(std::mem::take(&mut line)); }
                let head: String = word.chars().take(max).collect();
                word = word.chars().skip(max).collect();
                out.push(head);
            }
            let need = if line.is_empty() { word.chars().count() } else { line.chars().count() + 1 + word.chars().count() };
            if need > max && !line.is_empty() { out.push(std::mem::take(&mut line)); }
            if !line.is_empty() { line.push(' '); }
            line.push_str(&word);
        }
        out.push(line);
    }
    out
}

/// Draw an entity's `text` field (see ENGINE.md, "Text"). In the world, the text block
/// sits above the entity (above its box if it has one); on screen (`on_screen`), its
/// `position` is in screen tiles (16 frame pixels, so the screen is 20 × 11.25) from the
/// top-left corner, whatever the camera's zoom.
fn draw_text(fb: &mut Frame, view: &View, e: &Entity) {
    let on_screen = e.boolean("on_screen");
    // In the world, one font pixel is one art pixel at size 1 (text zooms with the art).
    // On screen, units ignore the camera's zoom: a tile is 16 frame pixels and size 1 is
    // one font pixel per frame pixel, so a HUD or dialogue box stays put. Whole pixels stay crisp.
    let unit = if on_screen { TILE_PX } else { view.scale };
    let k = ((unit / TILE_PX) * e.num_or("text_size", 1.0)).round().max(1.0) as i32;
    let width_tiles = e.num_or("text_width", 0.0);
    let max_chars = if width_tiles > 0.0 { ((width_tiles * unit) as i32 / (ADVANCE * k)).max(1) as usize } else { 0 };
    let lines = wrap(&e.text("text"), max_chars);
    let widest = lines.iter().map(|l| l.chars().count() as i32).max().unwrap_or(0);
    let (bw, bh) = (widest * ADVANCE * k - k, lines.len() as i32 * LINE * k - 2 * k);
    let align = e.text("text_align");
    let pad = 3 * k;

    let p = e.position();
    let (ax, ay) = if on_screen { (p.x * unit, p.y * unit) } else {
        // Above the entity's box, with a small gap; an entity without one (a TextBox) anchors at its position.
        let top = p.y - e.size().y;
        let (sx, sy) = view.to_screen(Vec2::new(p.x, top));
        (sx, sy - if e.size().y > 0.0 { 4.0 * k as f32 } else { 0.0 })
    };
    let (ax, ay) = (ax.round() as i32, ay.round() as i32);
    let x0 = match align.as_str() {
        "Left" => ax,
        "Right" => ax - bw,
        _ => ax - bw / 2,
    };
    // On screen, `position` is the top edge; in the world, the bottom edge (like a sprite).
    let y0 = if on_screen { ay } else { ay - bh };

    let panel = e.text("panel");
    if !panel.is_empty() {
        let a = (e.num_or("panel_opacity", 0.85).clamp(0.0, 1.0) * 255.0) as u8;
        fb.fill_rect(x0 - pad, y0 - pad, x0 + bw + pad, y0 + bh + pad, crate::scene::parse_color(&panel), a);
    }
    let color = { let c = e.text("text_color"); if c.is_empty() { [255, 255, 255] } else { crate::scene::parse_color(&c) } };
    for (li, line) in lines.iter().enumerate() {
        let n = line.chars().count() as i32;
        let lx = match align.as_str() {
            "Left" => x0,
            "Right" => x0 + bw - (n * ADVANCE * k - k),
            _ => x0 + (bw - (n * ADVANCE * k - k)) / 2,
        };
        let ly = y0 + li as i32 * LINE * k;
        for (ci, ch) in line.chars().enumerate() {
            let g = crate::font::glyph(ch);
            let gx = lx + ci as i32 * ADVANCE * k;
            for (ry, row) in g.iter().enumerate() {
                for rx in 0..crate::font::W {
                    if row & (1 << (crate::font::W - 1 - rx)) != 0 {
                        fb.fill_rect(gx + rx * k, ly + ry as i32 * k, gx + (rx + 1) * k, ly + (ry as i32 + 1) * k, color, 255);
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod text_tests {
    use super::wrap;

    #[test]
    fn symbols_measure_one_character_each() {
        // "♥♥♡" is 9 bytes but 3 characters: it fits a 3-wide line and wraps as 3.
        assert_eq!(wrap("♥♥♡", 3), vec!["♥♥♡"]);
        assert_eq!(wrap("♥♥♡ ★★", 4), vec!["♥♥♡", "★★"]);
        assert_eq!(wrap("♥♥♡", 0)[0].chars().count(), 3);
    }
}

