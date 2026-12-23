//! Conditions and values: the evaluator for Akimbo Script's `Expr` trees.
//!
//! The editor parses English conditions (`velocity.y is at least -20`) into a
//! JSON tree (SCRIPT.md, `model/script/expr.ts`); this module reads that tree and
//! evaluates it against one entity. Used for clamp bounds and checkpoints.
//!
//! Evaluation is strict: an unknown name or a type mismatch is an error, never a
//! silent 0, so a typo'd rule is caught at load instead of quietly misbehaving.

use crate::math::Vec2;
use crate::world::{Entity, Event, Value, World};
use serde_json::Value as J;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Op { And, Or, Add, Sub, Mul, Div, Eq, Ne, Ge, Le, Gt, Lt }

#[derive(Clone, Debug, PartialEq)]
pub enum Expr {
    Num(f32),
    Bool(bool),
    Text(String),
    /// A field path (`velocity.x`) or runtime value (`grounded`, `air_time`).
    Name(String),
    Call(String, Vec<Expr>),
    Neg(Box<Expr>),
    Not(Box<Expr>),
    Bin(Op, Box<Expr>, Box<Expr>),
    /// a is between lo and hi (inclusive)
    Between(Box<Expr>, Box<Expr>, Box<Expr>),
    /// a is in set
    In(Box<Expr>, Box<Expr>),
    /// distance(a, b) <= d, stored as (a, d, b)
    Within(Box<Expr>, Box<Expr>, Box<Expr>),
    /// overlapping a node of this class
    Touching(String),
}

// ── JSON tree (from the editor) ──────────────────────────────────────────────

/// Read an `Expr` tree in the editor's JSON form (`{ "k": "ge", "a": …, "b": … }`).
pub fn from_json(j: &J) -> Result<Expr, String> {
    let k = j["k"].as_str().ok_or("expression node without `k`")?;
    let sub = |key: &str| from_json(&j[key]).map(Box::new);
    let text = |key: &str| j[key].as_str().map(String::from).ok_or_else(|| format!("`{k}` needs `{key}`"));
    let op = |o| Ok(Expr::Bin(o, sub("a")?, sub("b")?));
    match k {
        "num" => j["v"].as_f64().map(|v| Expr::Num(v as f32)).ok_or_else(|| "num without v".into()),
        "bool" => j["v"].as_bool().map(Expr::Bool).ok_or_else(|| "bool without v".into()),
        "text" => text("v").map(Expr::Text),
        "name" => text("path").map(Expr::Name),
        "touching" => text("cls").map(Expr::Touching),
        "call" => {
            let args = j["args"].as_array().ok_or("call without args")?.iter().map(from_json).collect::<Result<_, _>>()?;
            Ok(Expr::Call(text("fn")?, args))
        }
        "neg" => Ok(Expr::Neg(sub("a")?)),
        "not" => Ok(Expr::Not(sub("a")?)),
        "between" => Ok(Expr::Between(sub("a")?, sub("lo")?, sub("hi")?)),
        "in" => Ok(Expr::In(sub("a")?, sub("set")?)),
        "within" => Ok(Expr::Within(sub("a")?, sub("d")?, sub("b")?)),
        "and" => op(Op::And),
        "or" => op(Op::Or),
        "add" => op(Op::Add),
        "sub" => op(Op::Sub),
        "mul" => op(Op::Mul),
        "div" => op(Op::Div),
        "eq" => op(Op::Eq),
        "ne" => op(Op::Ne),
        "ge" => op(Op::Ge),
        "le" => op(Op::Le),
        "gt" => op(Op::Gt),
        "lt" => op(Op::Lt),
        other => Err(format!("unknown expression node `{other}`")),
    }
}

// ── Plain arithmetic text (clamp bounds written as strings) ──────────────────

/// Parse arithmetic like `-max_speed` or `speed * 0.5 + 1`. Hosts normally send
/// trees; this keeps hand-written scenes and tests readable.
pub fn parse_arith(src: &str) -> Option<Expr> {
    let toks = lex(src)?;
    let mut p = Arith { toks: &toks, i: 0 };
    let e = p.sum()?;
    (p.i == toks.len()).then_some(e)
}

#[derive(Debug, Clone, PartialEq)]
enum Tok { Num(f32), Id(String), Op(char) }

fn lex(s: &str) -> Option<Vec<Tok>> {
    let b = s.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < b.len() {
        let c = b[i] as char;
        if c.is_whitespace() { i += 1; continue; }
        if c.is_ascii_digit() || c == '.' {
            let st = i;
            while i < b.len() && ((b[i] as char).is_ascii_digit() || b[i] == b'.') { i += 1; }
            out.push(Tok::Num(s[st..i].parse().ok()?));
            continue;
        }
        if c.is_ascii_alphabetic() || c == '_' {
            let st = i;
            while i < b.len() && ((b[i] as char).is_ascii_alphanumeric() || b[i] == b'_' || b[i] == b'.') { i += 1; }
            out.push(Tok::Id(s[st..i].to_string()));
            continue;
        }
        if "+-*/()".contains(c) { out.push(Tok::Op(c)); i += 1; continue; }
        return None;
    }
    Some(out)
}

struct Arith<'a> { toks: &'a [Tok], i: usize }

impl Arith<'_> {
    fn op(&mut self, c: char) -> bool {
        if self.toks.get(self.i) == Some(&Tok::Op(c)) { self.i += 1; true } else { false }
    }
    fn sum(&mut self) -> Option<Expr> {
        let mut v = self.prod()?;
        loop {
            let o = if self.op('+') { Op::Add } else if self.op('-') { Op::Sub } else { return Some(v) };
            v = Expr::Bin(o, Box::new(v), Box::new(self.prod()?));
        }
    }
    fn prod(&mut self) -> Option<Expr> {
        let mut v = self.unary()?;
        loop {
            let o = if self.op('*') { Op::Mul } else if self.op('/') { Op::Div } else { return Some(v) };
            v = Expr::Bin(o, Box::new(v), Box::new(self.unary()?));
        }
    }
    fn unary(&mut self) -> Option<Expr> {
        if self.op('-') {
            return Some(match self.unary()? { Expr::Num(n) => Expr::Num(-n), e => Expr::Neg(Box::new(e)) });
        }
        if self.op('(') {
            let v = self.sum()?;
            return self.op(')').then_some(v);
        }
        let t = self.toks.get(self.i)?.clone();
        self.i += 1;
        match t {
            Tok::Num(n) => Some(Expr::Num(n)),
            Tok::Id(id) => Some(Expr::Name(id)),
            Tok::Op(_) => None,
        }
    }
}

// ── Evaluation ───────────────────────────────────────────────────────────────

/// A runtime value.
#[derive(Clone, Debug, PartialEq)]
pub enum V {
    Num(f32),
    Bool(bool),
    Text(String),
    Vec2(Vec2),
    List(Vec<String>),
}

impl V {
    fn kind(&self) -> &'static str {
        match self { V::Num(_) => "a number", V::Bool(_) => "true/false", V::Text(_) => "text", V::Vec2(_) => "a point", V::List(_) => "a list" }
    }
}

/// What a condition can see: the world, from one entity's point of view.
pub struct Scope<'a> {
    pub world: &'a World,
    pub me: &'a Entity,
    /// The event that fired the trigger (trigger conditions on event triggers): `event.amount`.
    pub event: Option<&'a Event>,
    /// The node being touched (trigger conditions on touch triggers): `other.position`, `other.health`.
    pub other: Option<&'a Entity>,
    /// Values a behavior remembered before it ran (`after running` checkpoints): `prev_health`.
    pub locals: &'a [(String, V)],
}

pub type Res<T> = Result<T, String>;

impl Scope<'_> {
    fn name(&self, path: &str) -> Res<V> {
        if let Some((_, v)) = self.locals.iter().find(|(n, _)| n == path) {
            return Ok(v.clone());
        }
        if path == "event" || path.starts_with("event.") {
            let Some(ev) = self.event else { return Err("`event` only exists in the condition of an event trigger".into()) };
            let key = path.strip_prefix("event.").unwrap_or("");
            // Who sent it and who it was sent to: `event.from_me`, `event.source.health`,
            // `"BigPlayer" is in event.source.classes`. Bare `event.source` is its position.
            match key {
                "from_me" => return Ok(V::Bool(ev.source == Some(self.me.id))),
                "to_me" => return Ok(V::Bool(ev.target == Some(self.me.id))),
                _ => {}
            }
            for (who, id) in [("source", ev.source), ("target", ev.target)] {
                if key == who || key.starts_with(&format!("{who}.")) {
                    let Some(id) = id else { return Err(format!("`{}` has no {who}", ev.name)) };
                    let e = &self.world.entities[id];
                    return match key.strip_prefix(&format!("{who}.")) {
                        None => Ok(V::Vec2(e.position())),
                        Some(sub) => (Scope { world: self.world, me: e, event: None, other: None, locals: &[] }).name(sub),
                    };
                }
            }
            if let Some(v) = ev.get(key) { return Ok(value(v.clone())); }
            // Declared but not sent: reads as zero / false / "".
            let declared = self.world.event_data.get(&ev.name).and_then(|d| d.iter().find(|(k, _)| k == key));
            return match declared {
                Some((_, kind)) => Ok(value(kind.zero())),
                None => Err(format!("`{}` carries no data `{key}`", ev.name)),
            };
        }
        if path == "other" || path.starts_with("other.") {
            let Some(o) = self.other else { return Err("`other` only exists in the condition of a touch trigger".into()) };
            return match path.strip_prefix("other.") {
                None => Ok(V::Vec2(o.position())),
                Some(sub) => (Scope { world: self.world, me: o, event: None, other: None, locals: &[] }).name(sub),
            };
        }
        let e = self.me;
        match path {
            "grounded" => return Ok(V::Bool(e.grounded)),
            "air_time" => return Ok(V::Num(e.air_time)),
            "time" => return Ok(V::Num(self.world.time)),
            "anim_time" => return Ok(V::Num(e.anim_time)),
            "spawn" => return Ok(V::Vec2(e.spawn)),
            "spawn.x" => return Ok(V::Num(e.spawn.x)),
            "spawn.y" => return Ok(V::Num(e.spawn.y)),
            "clips" => return Ok(V::List(self.world.clips_for(e))),
            "all_collected" => return Ok(V::Bool(self.world.all_collected())),
            "stuck" => return Ok(V::Bool(self.world.overlaps_solid(e))),
            "alive" => return Ok(V::Bool(!e.hidden() && e.num_or("health", 1.0) > 0.0)),
            "invincible" => return Ok(V::Bool(e.iframes > 0.0)),
            // Its classes, most derived first, as it is right now (a wrapped node includes its form).
            "classes" => return Ok(V::List(e.chain.clone())),
            _ => {}
        }
        // A reference field resolves to the entity it points at: `follow` is its
        // position, `follow.velocity` one of its fields.
        let (root, rest) = path.split_once('.').map_or((path, None), |(r, s)| (r, Some(s)));
        if let Some(Value::Ref(target)) = e.fields.get(root) {
            let Some(t) = target else { return Err(format!("`{root}` points at nothing")) };
            let t = &self.world.entities[*t];
            return match rest {
                None => Ok(V::Vec2(t.position())),
                Some(sub) => t.get(sub).map(value).ok_or_else(|| format!("`{root}` has no field `{sub}`")),
            };
        }
        e.get(path).map(value).ok_or_else(|| format!("unknown name `{path}`"))
    }

    fn num(&self, x: &Expr) -> Res<f32> {
        match self.eval(x)? { V::Num(n) => Ok(n), v => Err(format!("expected a number, got {}", v.kind())) }
    }
    fn truth(&self, x: &Expr) -> Res<bool> {
        match self.eval(x)? { V::Bool(b) => Ok(b), v => Err(format!("expected true/false, got {}", v.kind())) }
    }

    pub fn eval(&self, x: &Expr) -> Res<V> {
        Ok(match x {
            Expr::Num(n) => V::Num(*n),
            Expr::Bool(b) => V::Bool(*b),
            Expr::Text(t) => V::Text(t.clone()),
            Expr::Name(p) => self.name(p)?,
            Expr::Neg(a) => match self.eval(a)? {
                V::Num(n) => V::Num(-n),
                V::Vec2(v) => V::Vec2(Vec2::new(-v.x, -v.y)),
                v => return Err(format!("can't negate {}", v.kind())),
            },
            Expr::Not(a) => V::Bool(!self.truth(a)?),
            Expr::Bin(Op::And, a, b) => V::Bool(self.truth(a)? && self.truth(b)?),
            Expr::Bin(Op::Or, a, b) => V::Bool(self.truth(a)? || self.truth(b)?),
            Expr::Bin(op @ (Op::Add | Op::Sub | Op::Mul | Op::Div), a, b) => arith(*op, self.eval(a)?, self.eval(b)?)?,
            Expr::Bin(op @ (Op::Eq | Op::Ne), a, b) => {
                let (a, b) = (self.eval(a)?, self.eval(b)?);
                let same = match (&a, &b) {
                    (V::Num(x), V::Num(y)) => (x - y).abs() < 1e-4,
                    (V::Vec2(x), V::Vec2(y)) => x.dist(*y) < 1e-4,
                    _ if std::mem::discriminant(&a) == std::mem::discriminant(&b) => a == b,
                    _ => return Err(format!("can't compare {} with {}", a.kind(), b.kind())),
                };
                V::Bool(same == (*op == Op::Eq))
            }
            Expr::Bin(op, a, b) => {
                let (a, b) = (self.num(a)?, self.num(b)?);
                V::Bool(match op { Op::Ge => a >= b, Op::Le => a <= b, Op::Gt => a > b, _ => a < b })
            }
            Expr::Between(a, lo, hi) => {
                let v = self.num(a)?;
                V::Bool(v >= self.num(lo)? && v <= self.num(hi)?)
            }
            Expr::In(a, set) => match (self.eval(a)?, self.eval(set)?) {
                (V::Text(t), V::List(l)) => V::Bool(l.contains(&t)),
                (a, b) => return Err(format!("can't look for {} in {}", a.kind(), b.kind())),
            },
            Expr::Within(a, d, b) => V::Bool(self.distance(a, b)? <= self.num(d)?),
            Expr::Touching(cls) => V::Bool(self.world.touches.iter().any(|(x, y)| *x == self.me.id && self.world.entities[*y].is(cls))),
            Expr::Call(f, args) => self.call(f, args)?,
        })
    }

    fn distance(&self, a: &Expr, b: &Expr) -> Res<f32> {
        match (self.eval(a)?, self.eval(b)?) {
            (V::Vec2(p), V::Vec2(q)) => Ok(p.dist(q)),
            (V::Num(p), V::Num(q)) => Ok((p - q).abs()),
            (a, b) => Err(format!("no distance between {} and {}", a.kind(), b.kind())),
        }
    }

    fn call(&self, f: &str, args: &[Expr]) -> Res<V> {
        let n = |i: usize| self.num(&args[i]);
        match (f, args.len()) {
            ("abs", 1) => Ok(V::Num(n(0)?.abs())),
            ("min", 2) => Ok(V::Num(n(0)?.min(n(1)?))),
            ("max", 2) => Ok(V::Num(n(0)?.max(n(1)?))),
            ("distance", 2) => Ok(V::Num(self.distance(&args[0], &args[1])?)),
            ("solid", 1) => match self.eval(&args[0])? {
                V::Vec2(p) => Ok(V::Bool(self.world.solid_at(p))),
                v => Err(format!("`solid` takes a point, got {}", v.kind())),
            },
            ("all_collected", 0) => Ok(V::Bool(self.world.all_collected())),
            _ => Err(format!("unknown function `{f}` with {} arguments", args.len())),
        }
    }
}

fn value(v: Value) -> V {
    match v {
        Value::Num(n) => V::Num(n),
        Value::Bool(b) => V::Bool(b),
        Value::Vec2(p) => V::Vec2(p),
        Value::Text(t) => V::Text(t),
        Value::Ref(_) => V::Bool(false), // only reached for refs on other entities
        // A list in a condition is its length (`stock > 0`).
        Value::List(xs) => V::Num(xs.len() as f32),
    }
}

fn arith(op: Op, a: V, b: V) -> Res<V> {
    Ok(match (a, b) {
        (V::Num(x), V::Num(y)) => V::Num(match op { Op::Add => x + y, Op::Sub => x - y, Op::Mul => x * y, _ => x / y }),
        (V::Vec2(p), V::Vec2(q)) if matches!(op, Op::Add | Op::Sub) => V::Vec2(if op == Op::Add { p + q } else { p - q }),
        (V::Vec2(p), V::Num(s)) if matches!(op, Op::Mul | Op::Div) => V::Vec2(if op == Op::Mul { p * s } else { p * (1.0 / s) }),
        (a, b) => return Err(format!("can't do arithmetic on {} and {}", a.kind(), b.kind())),
    })
}

/// Evaluate a numeric expression (clamp bounds) on one entity.
pub fn eval_num(x: &Expr, world: &World, me: &Entity) -> Res<f32> {
    Scope { world, me, event: None, other: None, locals: &[] }.num(x)
}

/// Evaluate a trigger condition, with the event or touched node that fired it.
pub fn eval_when(x: &Expr, world: &World, me: &Entity, event: Option<&Event>, other: Option<&Entity>) -> Res<bool> {
    Scope { world, me, event, other, locals: &[] }.truth(x)
}

/// Evaluate a condition (checkpoints) on one entity.
pub fn eval_bool(x: &Expr, world: &World, me: &Entity) -> Res<bool> {
    Scope { world, me, event: None, other: None, locals: &[] }.truth(x)
}

/// Evaluate a checkpoint with values the behavior remembered before it ran.
pub fn eval_bool_with(x: &Expr, world: &World, me: &Entity, locals: &[(String, V)]) -> Res<bool> {
    Scope { world, me, event: None, other: None, locals }.truth(x)
}

/// Evaluate any expression to a value (a `remember` rule).
pub fn eval_value(x: &Expr, world: &World, me: &Entity) -> Res<V> {
    Scope { world, me, event: None, other: None, locals: &[] }.eval(x)
}
