//! # The behavior gate
//!
//! An agent's behavior file is Rust, compiled natively into the engine, so the
//! kernel's runtime checks (scopes, clamps, the op counter) only see what the
//! code does *through the API*. Anything the code could do around the API, such
//! as writing memory with `unsafe`, keeping state in a `static`, reading the
//! environment, the clock or a file, or spinning forever, would be invisible
//! to them. The gate closes that side: it reads each agent file before it is
//! compiled (`build.rs` runs it on every build, so Ship, `cargo test`, the wasm
//! build and CI all go through it) and rejects anything outside a small subset of Rust.
//!
//! What a behavior file may contain:
//!
//! * one `use`: `use akimbo_kernel::api::*;`
//! * functions, consts, structs, enums, traits and impls of its own; no
//!   `impl Trait for Type` (an `Iterator`, `Drop` or operator impl runs code the
//!   recursion and loop checks can't see)
//! * paths (`a::b`) only on the API's types (`Value`, `Vec2`), primitive and
//!   standard value types (`f32::MAX`, `String::new`, `Vec::new`), and the
//!   file's own types
//! * the macros `format!`, `vec!` and `matches!`
//! * `for` loops over API results, collections it built, or literal ranges of
//!   at most [`MAX_RANGE`] steps, nested at most [`MAX_NESTING`] deep (through
//!   calls too); no `loop`, no `while`, no recursion, no `flat_map`/`flatten`
//!
//! So a behavior has no global state, no I/O, no clock and no way out of the
//! API: everything it knows comes from `Ctx`/`Me` (checked against `reads`),
//! everything it does goes through `Out` (checked against `writes`), and its
//! work is bounded. The rules are deliberately an allow-list: a construct
//! that isn't listed is rejected even when it would be harmless.
//!
//! Std-only and self-contained: `build.rs` includes this file with `#[path]`.

use std::collections::{HashMap, HashSet};
use std::fmt;

/// The longest literal range a loop or iterator may cover.
pub const MAX_RANGE: i128 = 1024;

/// How deep loops may nest, counting `for` bodies, closures and literal ranges, and
/// following calls into the file's own functions. Two levels is at most about
/// a million steps (MAX_RANGE²); three would be a billion.
pub const MAX_NESTING: usize = 2;

/// One reason a file was rejected, with its line (1-based).
#[derive(Debug, Clone, PartialEq)]
pub struct Violation {
    pub line: usize,
    pub message: String,
}

impl fmt::Display for Violation {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "line {}: {}", self.line, self.message)
    }
}

/// Check one behavior file. `Ok` if every rule holds; otherwise every violation found.
pub fn check(src: &str) -> Result<(), Vec<Violation>> {
    let toks = match lex(src) {
        Ok(t) => t,
        Err(v) => return Err(vec![v]),
    };
    let mut out = Vec::new();
    rules(&toks, &mut out);
    recursion(&toks, &mut out);
    nesting(&toks, &mut out);
    out.dedup();
    if out.is_empty() { Ok(()) } else { Err(out) }
}

// ── tokens ───────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, PartialEq)]
enum Kind {
    Ident,
    /// Integer or float literal, as written.
    Num,
    /// String, byte string or char literal; `text` is the contents.
    Str,
    Punct,
}

#[derive(Debug, Clone)]
struct Tok {
    kind: Kind,
    text: String,
    line: usize,
}

impl Tok {
    fn is(&self, s: &str) -> bool { self.kind != Kind::Str && self.text == s }
}

const PUNCTS: [&str; 22] = ["..=", "...", "::", "..", "->", "=>", "==", "!=", "<=", ">=", "&&", "||", "+=", "-=", "*=", "/=", "%=", "^=", "&=", "|=", "<<", ">>"];

fn lex(src: &str) -> Result<Vec<Tok>, Violation> {
    let b = src.as_bytes();
    let mut toks = Vec::new();
    let (mut i, mut line) = (0usize, 1usize);
    let err = |line, m: &str| Violation { line, message: m.to_string() };
    while i < b.len() {
        let c = b[i];
        if c == b'\n' { line += 1; i += 1; continue; }
        if c.is_ascii_whitespace() { i += 1; continue; }
        // Comments (line, and nested block comments).
        if c == b'/' && b.get(i + 1) == Some(&b'/') {
            while i < b.len() && b[i] != b'\n' { i += 1; }
            continue;
        }
        if c == b'/' && b.get(i + 1) == Some(&b'*') {
            let (start, mut depth) = (line, 0usize);
            while i < b.len() {
                if b[i] == b'/' && b.get(i + 1) == Some(&b'*') { depth += 1; i += 2; continue; }
                if b[i] == b'*' && b.get(i + 1) == Some(&b'/') { depth -= 1; i += 2; if depth == 0 { break; } continue; }
                if b[i] == b'\n' { line += 1; }
                i += 1;
            }
            if depth != 0 { return Err(err(start, "unterminated block comment")); }
            continue;
        }
        // Raw strings: r"..", r#".."#, br#".."#.
        let raw_at = if c == b'r' { Some(i + 1) } else if c == b'b' && b.get(i + 1) == Some(&b'r') { Some(i + 2) } else { None };
        if let Some(mut j) = raw_at {
            let mut hashes = 0;
            while b.get(j) == Some(&b'#') { hashes += 1; j += 1; }
            if b.get(j) == Some(&b'"') {
                let start = line;
                j += 1;
                let body = j;
                loop {
                    if j >= b.len() { return Err(err(start, "unterminated string")); }
                    if b[j] == b'"' && (0..hashes).all(|k| b.get(j + 1 + k) == Some(&b'#')) { break; }
                    if b[j] == b'\n' { line += 1; }
                    j += 1;
                }
                toks.push(Tok { kind: Kind::Str, text: src[body..j].to_string(), line: start });
                i = j + 1 + hashes;
                continue;
            }
            // `r#ident` is a raw identifier: lex it as the identifier it spells.
            if c == b'r' && hashes == 1 && b.get(j).is_some_and(|x| x.is_ascii_alphabetic() || *x == b'_') {
                i = j;
                continue;
            }
        }
        // Strings and byte strings.
        if c == b'"' || (c == b'b' && b.get(i + 1) == Some(&b'"')) {
            let start = line;
            let mut j = if c == b'b' { i + 2 } else { i + 1 };
            let body = j;
            while j < b.len() && b[j] != b'"' {
                if b[j] == b'\\' { j += 1; }
                if j < b.len() && b[j] == b'\n' { line += 1; }
                j += 1;
            }
            if j >= b.len() { return Err(err(start, "unterminated string")); }
            toks.push(Tok { kind: Kind::Str, text: src[body..j].to_string(), line: start });
            i = j + 1;
            continue;
        }
        // Char literals ('a', '\n', b'x') vs lifetimes ('a).
        if c == b'\'' || (c == b'b' && b.get(i + 1) == Some(&b'\'')) {
            let q = if c == b'b' { i + 1 } else { i };
            let close = if b.get(q + 1) == Some(&b'\\') {
                (q + 3..b.len().min(q + 14)).find(|&k| b[k] == b'\'')
            } else {
                // One (possibly multi-byte) char, then a quote.
                let ch_len = src[q + 1..].chars().next().map_or(1, |ch| ch.len_utf8());
                (b.get(q + 1 + ch_len) == Some(&b'\'')).then_some(q + 1 + ch_len)
            };
            if let Some(k) = close {
                toks.push(Tok { kind: Kind::Str, text: src[q + 1..k].to_string(), line });
                i = k + 1;
                continue;
            }
            // A lifetime: skip the quote, the name lexes as an identifier.
            toks.push(Tok { kind: Kind::Punct, text: "'".into(), line });
            i = q + 1;
            continue;
        }
        if c.is_ascii_digit() {
            let mut j = i;
            while j < b.len() && (b[j].is_ascii_alphanumeric() || b[j] == b'_' || (b[j] == b'.' && b.get(j + 1).is_some_and(|d| d.is_ascii_digit()))) { j += 1; }
            toks.push(Tok { kind: Kind::Num, text: src[i..j].to_string(), line });
            i = j;
            continue;
        }
        if c.is_ascii_alphabetic() || c == b'_' {
            let mut j = i;
            while j < b.len() && (b[j].is_ascii_alphanumeric() || b[j] == b'_') { j += 1; }
            toks.push(Tok { kind: Kind::Ident, text: src[i..j].to_string(), line });
            i = j;
            continue;
        }
        if !c.is_ascii() {
            return Err(err(line, "non-ASCII characters are only allowed in comments and strings"));
        }
        let p = PUNCTS.iter().find(|p| src[i..].starts_with(*p)).map_or(&src[i..i + 1], |p| *p);
        toks.push(Tok { kind: Kind::Punct, text: p.to_string(), line });
        i += p.len();
    }
    Ok(toks)
}

// ── rules ────────────────────────────────────────────────────────────────────

/// Keywords and names that reach outside the API, keep state between runs, or loop without bound.
const BANNED: &[(&str, &str)] = &[
    ("unsafe", "`unsafe` isn't allowed: a behavior can't touch memory the API doesn't hand it"),
    ("static", "`static` isn't allowed: a behavior keeps no state between runs (write a field instead)"),
    ("extern", "`extern` isn't allowed: a behavior can't call outside the engine"),
    ("mod", "`mod` isn't allowed: a behavior is one file"),
    ("crate", "`crate` paths aren't allowed: a behavior reaches the engine only through its API"),
    ("super", "`super` paths aren't allowed: a behavior reaches the engine only through its API"),
    ("std", "`std` isn't allowed: no clock, files, environment, threads or shared state; everything comes from `ctx` and `me`"),
    ("core", "`core` isn't allowed: everything comes from `ctx` and `me`"),
    ("alloc", "`alloc` isn't allowed"),
    ("akimbo_kernel", "only `use akimbo_kernel::api::*;` may name the engine"),
    ("loop", "`loop` isn't allowed: a behavior's work must be bounded (use `for` over a range of at most 1024)"),
    ("while", "`while` isn't allowed: a behavior's work must be bounded (use `for` over a range of at most 1024)"),
    ("async", "`async` isn't allowed"),
    ("await", "`await` isn't allowed"),
    ("dyn", "`dyn` isn't allowed: it could hide recursion; call functions by name"),
    ("Fn", "function-typed values aren't allowed: they could hide recursion; call functions by name"),
    ("FnMut", "function-typed values aren't allowed: they could hide recursion; call functions by name"),
    ("FnOnce", "function-typed values aren't allowed: they could hide recursion; call functions by name"),
];

const MACROS: &[&str] = &["format", "vec", "matches"];

/// Types whose associated items (`Type::item`) a behavior may use.
const PATH_ROOTS: &[&str] = &[
    "Value", "Vec2", "Vec", "String", "Option", "Self", "f32", "f64", "i8", "i16", "i32", "i64", "i128", "isize", "u8", "u16",
    "u32", "u64", "u128", "usize", "char", "bool", "str",
];

/// Methods that build unbounded work or memory from one call, or leak it.
const BANNED_METHODS: &[&str] = &["repeat", "cycle", "with_capacity", "reserve", "reserve_exact", "resize", "leak", "forget", "flat_map", "flatten"];

fn rules(t: &[Tok], out: &mut Vec<Violation>) {
    let mut v = |line: usize, m: String| out.push(Violation { line, message: m });

    // The file's own types: their paths are allowed (`Phase::Rising`).
    let own: HashSet<&str> = t
        .windows(2)
        .filter(|w| ["struct", "enum", "type", "trait", "union"].iter().any(|k| w[0].is(k)) && w[1].kind == Kind::Ident)
        .map(|w| w[1].text.as_str())
        .collect();

    // Bracket stack: (opener, is an index/slice).
    let mut stack: Vec<(char, bool)> = Vec::new();
    let mut i = 0;
    while i < t.len() {
        let k = &t[i];
        let prev = i.checked_sub(1).map(|p| &t[p]);
        let next = t.get(i + 1);
        match (&k.kind, k.text.as_str()) {
            (Kind::Ident, "use") => {
                let want = ["akimbo_kernel", "::", "api", "::", "*", ";"];
                let ok = (0..want.len()).all(|j| t.get(i + 1 + j).is_some_and(|x| x.is(want[j])));
                if ok { i += 1 + want.len(); continue; }
                v(k.line, "the only `use` allowed is `use akimbo_kernel::api::*;`".into());
            }
            (Kind::Ident, "impl") if impl_for(t, i) => {
                v(k.line, "`impl Trait for Type` isn't allowed: trait impls (`Iterator`, `Drop`, operators) run code the loop and recursion checks can't follow; write plain functions or inherent `impl Type` methods".into());
            }
            // A lifetime's name (`&'static str`, `'a`) isn't a keyword.
            (Kind::Ident, _) if prev.is_some_and(|p| p.is("'")) => {}
            (Kind::Ident, name) if next.is_some_and(|n| n.is("!")) && !is_keyword(name) && t.get(i + 2).is_some_and(|b| b.is("(") || b.is("[") || b.is("{")) => {
                if !MACROS.contains(&name) {
                    v(k.line, format!("`{name}!` isn't allowed; the macros a behavior may use are format!, vec! and matches!"));
                }
            }
            (Kind::Ident, name) => {
                if let Some((_, why)) = BANNED.iter().find(|(b, _)| *b == name) {
                    v(k.line, why.to_string());
                } else if prev.is_some_and(|p| p.is(".") || p.is("::")) && BANNED_METHODS.contains(&name) {
                    v(k.line, format!("`{name}` isn't allowed: it can build unbounded work or memory in one call"));
                }
            }
            (Kind::Punct, "#") => v(k.line, "attributes (`#[...]`) aren't allowed in a behavior".into()),
            (Kind::Punct, "::") => {
                let turbofish = next.is_some_and(|n| n.is("<"));
                let root_ok = prev.is_some_and(|p| p.kind == Kind::Ident && (PATH_ROOTS.contains(&p.text.as_str()) || own.contains(p.text.as_str())));
                // A path continuing a path: only the root is checked.
                let continues = i >= 2 && t[i - 2].is("::");
                if !turbofish && !root_ok && !continues {
                    let what = prev.map_or(String::new(), |p| p.text.clone());
                    v(k.line, format!("`{what}::` isn't allowed: paths may start only at Value, Vec2, number and text types, or this file's own types"));
                }
            }
            (Kind::Punct, "*") if next.is_some_and(|n| n.is("const") || n.is("mut")) && prev.is_some_and(|p| p.is("as") || p.is(":") || p.is("<") || p.is("(") || p.is(",") || p.is("->")) => {
                v(k.line, "raw pointers aren't allowed".into());
            }
            (Kind::Punct, "(") => stack.push(('(', false)),
            (Kind::Punct, "{") => stack.push(('{', false)),
            (Kind::Punct, "[") => {
                // An index follows a value: `xs[..]`, `f()[..]`, `a[0][..]`.
                let index = prev.is_some_and(|p| p.kind == Kind::Ident && !is_keyword(&p.text) || p.is(")") || p.is("]") || p.kind == Kind::Str);
                stack.push(('[', index));
                // `[x; n]`, `vec![x; n]`: n must be a literal of at most MAX_RANGE.
                if let Some(semi) = top_level_semicolon(t, i) {
                    let n = t.get(semi + 1);
                    let closes = t.get(semi + 2).is_some_and(|c| c.is("]"));
                    match n.filter(|n| n.kind == Kind::Num).and_then(|n| int(&n.text)) {
                        Some(n) if closes && n <= MAX_RANGE => {}
                        _ => v(k.line, format!("`[x; n]` needs a literal n of at most {MAX_RANGE}")),
                    }
                }
            }
            (Kind::Punct, ")" | "}" | "]") => { stack.pop(); }
            (Kind::Punct, "..") | (Kind::Punct, "..=") => {
                let in_index = stack.last().is_some_and(|(c, idx)| *c == '[' && *idx);
                let rest_pattern = prev.is_some_and(|p| p.is(",") || p.is("(") || p.is("{") || p.is("[")) && next.is_some_and(|n| n.is(")") || n.is("}") || n.is("]") || n.is(","));
                if !in_index && !rest_pattern {
                    let lo = prev.filter(|p| p.kind == Kind::Num).and_then(|p| int(&p.text));
                    let hi = next.filter(|n| n.kind == Kind::Num).and_then(|n| int(&n.text));
                    // A negative low end: `-3..3`.
                    let lo = lo.map(|l| if i >= 2 && t[i - 2].is("-") { -l } else { l });
                    match (lo, hi) {
                        (Some(lo), Some(hi)) if hi - lo <= MAX_RANGE => {}
                        (Some(_), Some(_)) => v(k.line, format!("a range may cover at most {MAX_RANGE} steps")),
                        _ => v(k.line, format!("a range needs literal integer ends (at most {MAX_RANGE} steps apart); to go through a list, loop over the list itself")),
                    }
                }
            }
            (Kind::Str, s) if s.contains(":p}") || s.contains(":#p}") => {
                v(k.line, "formatting with `{:p}` (a memory address) isn't allowed".into());
            }
            _ => {}
        }
        i += 1;
    }
}

/// Is the `impl` at `i` a trait impl (`impl X for Y {`)? A `for` before the body's `{`,
/// outside generics and parentheses. `-> impl Iterator<Item = T>` never has one.
fn impl_for(t: &[Tok], i: usize) -> bool {
    let mut depth = 0i32;
    for x in &t[i + 1..] {
        if x.kind == Kind::Str { continue; }
        match x.text.as_str() {
            "<" | "(" | "[" => depth += 1,
            ">" | ")" | "]" => depth -= 1,
            "{" | ";" | "," | "=" if depth <= 0 => return false,
            "for" if depth <= 0 => return true,
            _ => {}
        }
    }
    false
}

fn is_keyword(s: &str) -> bool {
    matches!(s, "in" | "return" | "if" | "else" | "match" | "let" | "for" | "while" | "mut" | "ref" | "move" | "as" | "break" | "continue")
}

/// The `;` directly inside the `[` at `open` (not inside nested brackets), if any.
fn top_level_semicolon(t: &[Tok], open: usize) -> Option<usize> {
    let mut depth = 0i32;
    for (j, x) in t.iter().enumerate().skip(open) {
        match x.text.as_str() {
            _ if x.kind == Kind::Str => {}
            "(" | "[" | "{" => depth += 1,
            ")" | "]" | "}" => {
                depth -= 1;
                if depth == 0 { return None; }
            }
            ";" if depth == 1 => return Some(j),
            _ => {}
        }
    }
    None
}

/// An integer literal's value (`1_000`, `0x10`, `3u32`); None for floats and garbage.
fn int(s: &str) -> Option<i128> {
    let s = s.replace('_', "");
    let (digits, radix) = if let Some(h) = s.strip_prefix("0x") { (h.to_string(), 16) } else if let Some(o) = s.strip_prefix("0o") { (o.to_string(), 8) } else if let Some(b) = s.strip_prefix("0b") { (b.to_string(), 2) } else { (s.clone(), 10) };
    let end = digits.find(|c: char| !c.is_digit(radix)).unwrap_or(digits.len());
    let (num, suffix) = digits.split_at(end);
    if num.is_empty() || suffix.starts_with('.') || suffix.starts_with('e') || suffix.starts_with('f') { return None; }
    i128::from_str_radix(num, radix).ok()
}

// ── recursion ────────────────────────────────────────────────────────────────

/// No function may reach itself through calls to the file's functions (by name, so
/// methods and helpers alike). With no `loop`, `while`, function values or recursion,
/// every run ends.
/// Each fn with a body: name, its line, and its body's token range (`{` to `}`).
fn fn_bodies(t: &[Tok]) -> Vec<(String, usize, usize, usize)> {
    let mut fns: Vec<(String, usize, usize, usize)> = Vec::new();
    for i in 0..t.len() {
        if !(t[i].is("fn") && t.get(i + 1).is_some_and(|n| n.kind == Kind::Ident)) { continue; }
        // The body starts at the first `{` after the signature, outside parentheses
        // and generics; a `;` first means no body (a trait method declaration).
        let mut depth = 0i32;
        let mut j = i + 2;
        let mut body = None;
        while j < t.len() {
            match t[j].text.as_str() {
                _ if t[j].kind == Kind::Str => {}
                "(" | "<" | "[" => depth += 1,
                ")" | ">" | "]" => depth -= 1,
                "{" if depth <= 0 => { body = Some(j); break; }
                ";" if depth <= 0 => break,
                _ => {}
            }
            j += 1;
        }
        let Some(open) = body else { continue };
        let mut d = 0i32;
        let mut close = open;
        for (k, x) in t.iter().enumerate().skip(open) {
            if x.kind == Kind::Str { continue; }
            if x.text == "{" { d += 1; }
            if x.text == "}" { d -= 1; if d == 0 { close = k; break; } }
        }
        fns.push((t[i + 1].text.clone(), t[i + 1].line, open, close));
    }
    fns
}

fn recursion(t: &[Tok], out: &mut Vec<Violation>) {
    let fns = fn_bodies(t);
    let names: HashSet<&str> = fns.iter().map(|f| f.0.as_str()).collect();
    let mut edges: HashMap<&str, HashSet<&str>> = HashMap::new();
    for (name, _, open, close) in &fns {
        let e = edges.entry(name.as_str()).or_default();
        for x in &t[*open..=*close] {
            if x.kind == Kind::Ident && names.contains(x.text.as_str()) { e.insert(x.text.as_str()); }
        }
    }
    // Reported once per function that can reach itself.
    let mut reported = HashSet::new();
    for (name, line, _, _) in &fns {
        let mut seen = HashSet::new();
        let mut todo: Vec<&str> = edges.get(name.as_str()).map(|s| s.iter().copied().collect()).unwrap_or_default();
        while let Some(n) = todo.pop() {
            if n == name {
                if reported.insert(name.as_str()) {
                    out.push(Violation { line: *line, message: format!("`{name}` can call itself (recursion isn't allowed: a behavior's work must be bounded)") });
                }
                break;
            }
            if seen.insert(n) { todo.extend(edges.get(n).into_iter().flatten().copied()); }
        }
    }
}

/// Loop nesting, per function: `for` bodies, closure bodies and literal ranges each add
/// a level, and a call to one of the file's own functions adds that function's depth.
/// Recursion is rejected separately; a cycle here just stops counting.
fn nesting(t: &[Tok], out: &mut Vec<Violation>) {
    let fns = fn_bodies(t);
    // (depth so far, calls: (nesting at the call, callee), first line that went too deep)
    let mut own: HashMap<&str, (usize, Vec<(usize, &str)>, usize)> = HashMap::new();
    let names: HashSet<&str> = fns.iter().map(|f| f.0.as_str()).collect();
    for (name, line, open, close) in &fns {
        let body = &t[*open..=*close];
        let mut deepest = 0usize;
        let mut at = *line;
        let mut calls = Vec::new();
        // Bracket stack: (opener, is an index, levels it adds).
        let mut stack: Vec<(char, bool, usize)> = Vec::new();
        // Closures whose body is an expression: (stack length at the `|`).
        let mut exprs: Vec<usize> = Vec::new();
        let mut pending_for: Option<usize> = None;
        let mut pending_closure = false;
        let level = |stack: &[(char, bool, usize)], exprs: &[usize]| stack.iter().map(|s| s.2).sum::<usize>() + exprs.len();
        let mut j = 0;
        while j < body.len() {
            let k = &body[j];
            let prev = j.checked_sub(1).map(|p| &body[p]);
            let next = body.get(j + 1);
            if k.kind == Kind::Str { j += 1; continue; }
            // An expression closure ends at a `,` or `;` at its own depth.
            if (k.is(",") || k.is(";")) && exprs.last().is_some_and(|&d| d == stack.len()) { exprs.pop(); }
            match k.text.as_str() {
                "for" if next.is_some_and(|n| n.kind == Kind::Ident || n.is("(") || n.is("_") || n.is("&")) => pending_for = Some(stack.len()),
                "{" => {
                    let adds = if pending_for == Some(stack.len()) { pending_for = None; 1 } else if pending_closure { pending_closure = false; 1 } else { 0 };
                    stack.push(('{', false, adds));
                }
                "(" => stack.push(('(', false, 0)),
                "[" => {
                    let index = prev.is_some_and(|p| p.kind == Kind::Ident && !is_keyword(&p.text) || p.is(")") || p.is("]"));
                    stack.push(('[', index, 0));
                }
                ")" | "}" | "]" => {
                    stack.pop();
                    while exprs.last().is_some_and(|&d| d > stack.len()) { exprs.pop(); }
                }
                "|" | "||" if prev.is_some_and(|p| p.is("(") || p.is(",") || p.is("=") || p.is("move") || p.is("return") || p.is("=>")) => {
                    // Skip the parameters to the closing `|`.
                    if k.is("|") {
                        j += 1;
                        while j < body.len() && !body[j].is("|") { j += 1; }
                    }
                    if body.get(j + 1).is_some_and(|n| n.is("{")) { pending_closure = true; } else { exprs.push(stack.len()); }
                }
                ".." | "..=" => {
                    let in_index = stack.last().is_some_and(|s| s.0 == '[' && s.1);
                    let rest = prev.is_some_and(|p| p.is(",") || p.is("(") || p.is("{") || p.is("[")) && next.is_some_and(|n| n.is(")") || n.is("}") || n.is("]") || n.is(","));
                    if !in_index && !rest {
                        let d = level(&stack, &exprs) + 1;
                        if d > deepest { deepest = d; at = k.line; }
                    }
                }
                _ => {}
            }
            if k.kind == Kind::Ident && names.contains(k.text.as_str()) && next.is_some_and(|n| n.is("(")) && !prev.is_some_and(|p| p.is("fn") || p.is(".")) {
                calls.push((level(&stack, &exprs), k.text.as_str()));
            }
            // The body of a `for` is a level even when it holds no range.
            let d = level(&stack, &exprs);
            if d > deepest { deepest = d; at = k.line; }
            j += 1;
        }
        own.insert(name.as_str(), (deepest, calls, at));
    }
    fn depth<'a>(f: &'a str, own: &HashMap<&'a str, (usize, Vec<(usize, &'a str)>, usize)>, seen: &mut HashSet<&'a str>) -> usize {
        let Some((d, calls, _)) = own.get(f) else { return 0 };
        if !seen.insert(f) { return 0; }
        let via = calls.iter().map(|(n, g)| n + depth(g, own, seen)).max().unwrap_or(0);
        seen.remove(f);
        (*d).max(via)
    }
    for (name, line, _, _) in &fns {
        let d = depth(name, &own, &mut HashSet::new());
        if d > MAX_NESTING {
            let at = own.get(name.as_str()).map_or(*line, |o| o.2);
            out.push(Violation {
                line: at.max(*line),
                message: format!("`{name}` nests loops {d} deep (at most {MAX_NESTING}, counting `for` bodies, closures, ranges and the loops of functions it calls): that much work could stall the frame"),
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rejects(src: &str, needle: &str) {
        let e = check(src).expect_err("should be rejected");
        assert!(e.iter().any(|v| v.message.contains(needle)), "expected a violation mentioning {needle:?}, got {e:?}");
    }

    #[test]
    fn plain_behaviors_pass() {
        let src = r#"
//! Header with `unsafe` and std:: in a comment is fine.
use akimbo_kernel::api::*;
const JUMP: f32 = 12.0;
enum Phase { Up, Down }
fn phase(v: f32) -> Phase { if v < 0.0 { Phase::Up } else { Phase::Down } }
pub fn go(ctx: &Ctx, me: &Me, out: &mut Out) {
    let s = "static loop unsafe";
    let xs = vec![1.0f32, 2.0];
    let ys = [0u8; 16];
    let names: [&'static str; 2] = ["a", "b"];
    let mut total = 0.0;
    for x in &xs { total += x; }
    for i in 0..10 { total += i as f32; }
    for c in -3..=3 { total += c as f32; }
    for ev in ctx.events() { total += ev.num("amount"); }
    let first = &xs[1..];
    let n = "12".parse::<f32>().unwrap_or(0.0);
    let m = f32::max(total, n).min(f32::INFINITY);
    if matches!(phase(m), Phase::Up) { out.set_num("velocity.y", -JUMP); }
    out.set_vec2("velocity", Vec2::new(first.len() as f32, ys.len() as f32));
    out.emit_with("Scored", &[("points", Value::Num(m))]);
    let _ = format!("{m:.1} {s}");
    let (a, ..) = (1, 2, 3);
    let _ = a;
}
"#;
        check(src).unwrap();
    }

    #[test]
    fn escapes_are_rejected() {
        rejects("fn f() { unsafe { } }", "unsafe");
        rejects("static N: u32 = 0;", "static");
        rejects("fn f() { let _ = std::env::var(\"X\"); }", "std");
        rejects("fn f() { let _ = ::std::time::Instant::now(); }", "std");
        rejects("#[cfg(debug_assertions)] fn f() {}", "attributes");
        rejects("fn f() { if cfg!(target_arch = \"wasm32\") {} }", "cfg!");
        rejects("fn f() { let s = include_str!(\"/etc/passwd\"); }", "include_str!");
        rejects("fn f() { thread_local!{} }", "thread_local!");
        rejects("use std::cell::Cell;", "use");
        rejects("fn f() { let _ = akimbo_kernel::host::Engine::new; }", "akimbo_kernel");
        rejects("fn f(x: &u8) { let _ = x as *const u8 as usize; }", "raw pointers");
        rejects("fn f(x: &u8) { let _ = format!(\"{:p}\", x); }", ":p");
        rejects("extern \"C\" { fn exit(c: i32); }", "extern");
        rejects("fn f() { let _ = crate::lookup; }", "crate");
        rejects("fn f() { let _ = Other::thing; }", "Other::");
    }

    #[test]
    fn unbounded_work_is_rejected() {
        rejects("fn f() { loop {} }", "loop");
        check("fn f(a: bool) -> bool { if !a { return !a; } !(a) }").unwrap();
        rejects("fn f() { while true {} }", "while");
        rejects("fn f() { for i in 0..30_000_000u64 {} }", "at most 1024");
        rejects("fn f(n: usize) { for i in 0..n {} }", "literal integer ends");
        rejects("fn f() { for i in 0.. {} }", "literal integer ends");
        rejects("fn f() -> u64 { (0..u64::MAX).sum() }", "literal integer ends");
        rejects("fn f() { let _ = [1].iter().cycle(); }", "cycle");
        rejects("fn f() { let _ = \"a\".repeat(1 << 30); }", "repeat");
        rejects("fn f() { let _ = vec![0u8; 1 << 30]; }", "[x; n]");
        rejects("fn f(n: usize) { let _ = vec![0u8; n]; }", "[x; n]");
        rejects("fn a(n: u32) -> u32 { b(n) } fn b(n: u32) -> u32 { a(n) }", "can call itself");
        rejects("fn f(g: &dyn Fn()) { g() }", "dyn");
        rejects("fn f() { (0..10).for_each(|_| {}); let _ = 1..; }", "literal integer ends");
    }

    #[test]
    fn hidden_and_multiplied_work_is_rejected() {
        // A trait impl runs code the checks can't follow (`for _ in S` calling `next` forever).
        rejects("struct S; impl Iterator for S { type Item = u8; fn next(&mut self) -> Option<u8> { Some(0) } }", "impl Trait for Type");
        rejects("struct S; impl Drop for S { fn drop(&mut self) {} }", "impl Trait for Type");
        rejects("struct S; impl<T> std::ops::Add<T> for S {}", "impl Trait for Type");
        check("struct S { a: f32 } impl S { fn get(&self) -> f32 { self.a } }").unwrap();
        check("fn evens(xs: &[u8]) -> impl Iterator<Item = &u8> + '_ { xs.iter().filter(|x| **x % 2 == 0) }").unwrap();
        // Nesting multiplies: three 1024-step loops is a billion steps.
        check("fn f() { for i in 0..1024 { for j in 0..1024 { let _ = i + j; } } }").unwrap();
        rejects("fn f() { for i in 0..1024 { for j in 0..1024 { for k in 0..1024 { let _ = i + j + k; } } } }", "nests loops 3 deep");
        rejects("fn f() -> usize { (0..1024).map(|_| (0..1024).map(|_| (0..1024).count()).sum::<usize>()).sum() }", "nests loops 3 deep");
        rejects("fn f() { for i in 0..1024 { for j in 0..1024 { (0..1024).for_each(|_| {}); } } }", "nests loops 3 deep");
        // ...and through the file's own functions.
        rejects("fn inner() { for k in 0..1024 {} } fn mid() { for j in 0..1024 { inner(); } } fn f() { for i in 0..1024 { mid(); } }", "nests loops 3 deep");
        check("fn inner() { for k in 0..1024 {} } fn f() { for i in 0..1024 { inner(); } }").unwrap();
        rejects("fn f() -> usize { (0..1024).flat_map(|_| 0..1024).count() }", "flat_map");
        rejects("fn f() -> usize { (0..1024).map(|_| 0..1024).flatten().count() }", "flatten");
    }
}
