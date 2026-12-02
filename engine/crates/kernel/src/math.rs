//! Small, dependency-free 2D math for behaviors and the kernel.

use std::ops::{Add, AddAssign, Div, Mul, Neg, Sub, SubAssign};

/// A 2D vector in world units (tiles). y points down.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Vec2 {
    pub x: f32,
    pub y: f32,
}

impl Vec2 {
    pub const ZERO: Vec2 = Vec2 { x: 0.0, y: 0.0 };

    pub const fn new(x: f32, y: f32) -> Self {
        Vec2 { x, y }
    }
    /// Length of the vector.
    pub fn len(self) -> f32 {
        (self.x * self.x + self.y * self.y).sqrt()
    }
    /// Unit vector in the same direction, or zero.
    pub fn norm(self) -> Vec2 {
        let l = self.len();
        if l > 1e-6 { self / l } else { Vec2::ZERO }
    }
    pub fn dot(self, o: Vec2) -> f32 {
        self.x * o.x + self.y * o.y
    }
    /// Distance to another point.
    pub fn dist(self, o: Vec2) -> f32 {
        (self - o).len()
    }
}

impl Add for Vec2 { type Output = Vec2; fn add(self, o: Vec2) -> Vec2 { Vec2::new(self.x + o.x, self.y + o.y) } }
impl Sub for Vec2 { type Output = Vec2; fn sub(self, o: Vec2) -> Vec2 { Vec2::new(self.x - o.x, self.y - o.y) } }
impl Mul<f32> for Vec2 { type Output = Vec2; fn mul(self, s: f32) -> Vec2 { Vec2::new(self.x * s, self.y * s) } }
impl Div<f32> for Vec2 { type Output = Vec2; fn div(self, s: f32) -> Vec2 { Vec2::new(self.x / s, self.y / s) } }
impl Neg for Vec2 { type Output = Vec2; fn neg(self) -> Vec2 { Vec2::new(-self.x, -self.y) } }
impl AddAssign for Vec2 { fn add_assign(&mut self, o: Vec2) { self.x += o.x; self.y += o.y; } }
impl SubAssign for Vec2 { fn sub_assign(&mut self, o: Vec2) { self.x -= o.x; self.y -= o.y; } }

/// Move `cur` toward `target` by at most `step`.
pub fn approach(cur: f32, target: f32, step: f32) -> f32 {
    if cur < target { (cur + step).min(target) } else { (cur - step).max(target) }
}

/// Linear interpolation from `a` to `b` by `t`.
pub fn lerp(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}

pub fn clamp(v: f32, lo: f32, hi: f32) -> f32 {
    if lo > hi { return v; }
    v.max(lo).min(hi)
}

/// -1, 0 or 1.
pub fn sign(v: f32) -> f32 {
    if v > 0.0 { 1.0 } else if v < 0.0 { -1.0 } else { 0.0 }
}
