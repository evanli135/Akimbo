//! The engine is Turing complete (ENGINE.md, "Computation").
//!
//! Each behavior run is bounded (`budget`, no loops or recursion in shipped code), so power
//! has to come from state that persists across ticks and can grow without bound: list fields
//! with `list_push_*` / `list_pop` / `list_set_*`, each one op however long the list is.
//!
//! The proof: a *counter machine* (Minsky), a universal model. Its registers are list fields
//! (a register's value is the list's length), its program is two list fields, and one
//! behavior runs one instruction per tick. It multiplies, with a result past 1024 and every
//! run under a 12-op budget.

use akimbo_kernel::api::*;
use akimbo_kernel::host::{Engine, Mode};
use serde_json::Value as J;

const INC: f32 = 0.0;
const JZDEC: f32 = 1.0; // if the register is 0, jump to `arg`; else decrement and go on
const HALT: f32 = 2.0;

const REGS: [&str; 5] = ["r0", "r1", "r2", "r3", "r4"];

/// One instruction per tick: `pc` points into `ops`, `regs` and `args`.
fn step(_: &Ctx, me: &Me, out: &mut Out) {
    let pc = me.num("pc") as usize;
    if me.bool("halted") { return; }
    let (op, reg, arg) = (me.list_num("ops", pc), me.list_num("regs", pc) as usize, me.list_num("args", pc));
    let name = REGS[reg.min(4)];
    out.set_num("steps", me.num("steps") + 1.0);
    if op == INC {
        out.list_push_num(name, 1.0);
        out.set_num("pc", pc as f32 + 1.0);
    } else if op == JZDEC {
        if me.list_len(name) == 0 {
            out.set_num("pc", arg);
        } else {
            out.list_pop(name);
            out.set_num("pc", pc as f32 + 1.0);
        }
    } else {
        out.set_bool("halted", true);
    }
}

fn lookup(key: &str) -> Option<Shipped> {
    (key == "Machine.Step").then_some(Shipped {
        run: step,
        signature: Signature { trigger: "tick", reads: &[], writes: &["pc", "halted", "steps", "r0", "r1", "r2", "r3", "r4"], emits: &[] },
        contract: "",
        code: 0,
    })
}

/// r2 = r0 × r1, with r3 as scratch and r4 always empty (`JZDEC r4, t` is "jump to t").
const PROGRAM: [(f32, f32, f32); 9] = [
    (JZDEC, 0.0, 8.0), // 0: while r0: r0--
    (JZDEC, 1.0, 5.0), // 1:   while r1: r1--, r2++, r3++
    (INC, 2.0, 0.0),   // 2
    (INC, 3.0, 0.0),   // 3
    (JZDEC, 4.0, 1.0), // 4:
    (JZDEC, 3.0, 0.0), // 5:   while r3: r3--, r1++   (restore r1)
    (INC, 1.0, 0.0),   // 6
    (JZDEC, 4.0, 5.0), // 7
    (HALT, 0.0, 0.0),  // 8
];

fn unary(n: usize) -> String { format!("[{}]", vec!["1"; n].join(",")) }

fn run(a: usize, b: usize, ticks: u32, budget: &str) -> (J, J) {
    let col = |i: usize| PROGRAM.iter().map(|p| [p.0, p.1, p.2][i].to_string()).collect::<Vec<_>>().join(",");
    let src = format!(
        r##"{{ "stage": {{ "name": "T", "gravity": 0, "terminal_velocity": 20, "bounds": [20, 10], "background": "#000" }},
  "bindings": {{}}, "entities": [{{ "id": "m", "name": "Machine", "chain": ["Machine","Node2D"],
    "fields": {{ "position": [3,3], "pc": 0, "halted": false, "steps": 0,
      "ops": {{ "list": [{ops}] }}, "regs": {{ "list": [{regs}] }}, "args": {{ "list": [{args}] }},
      "r0": {{ "list": {r0} }}, "r1": {{ "list": {r1} }}, "r2": {{ "list": [] }}, "r3": {{ "list": [] }}, "r4": {{ "list": [] }} }},
    "behaviors": [{{ "key": "Machine.Step", "trigger": {{"kind":"tick"}}, "reads": [],
      "writes": ["pc","halted","steps","r0","r1","r2","r3","r4"], "emits": []{budget} }}] }}] }}"##,
        ops = col(0), regs = col(1), args = col(2), r0 = unary(a), r1 = unary(b),
    );
    let mut e = Engine::new(lookup);
    e.load_scene(&src).expect("scene loads");
    e.set_mode(Mode::Play);
    e.step(ticks);
    let snap: J = serde_json::from_str(&e.snapshot()).unwrap();
    let f = snap["entities"].as_array().unwrap().iter().find(|x| x["id"] == "m").unwrap()["fields"].clone();
    (f, snap)
}

fn len(f: &J, reg: &str) -> usize { f[reg]["list"].as_array().unwrap().len() }

#[test]
fn a_counter_machine_multiplies_past_what_one_run_could_hold() {
    // 40 × 30 = 1200 items in r2: more than the 1024 a shipped behavior may loop over,
    // so no single run could have built it. Every run costs well under 12 ops.
    let (f, snap) = run(40, 30, 40_000, r#", "budget": 12"#);
    assert_eq!(f["halted"], true, "the program reached HALT: {f}");
    assert_eq!(len(&f, "r2"), 1200, "40 × 30");
    assert_eq!((len(&f, "r0"), len(&f, "r1"), len(&f, "r3")), (0, 30, 0), "the others end as the program leaves them");
    assert_eq!(snap["faults"], J::Array(vec![]), "no run went over its budget: {}", snap["faults"]);
}

#[test]
fn the_machine_branches_on_its_data() {
    for (a, b) in [(0, 5), (5, 0), (1, 1), (3, 4), (7, 6)] {
        let (f, _) = run(a, b, 5_000, "");
        assert_eq!(f["halted"], true, "{a} × {b} halts");
        assert_eq!(len(&f, "r2"), a * b, "{a} × {b}");
    }
}

#[test]
fn a_list_edit_is_held_to_the_contract_like_any_write() {
    // `writes` omits r2, so the very first INC r2 is a scope fault and drops that run.
    let src = r##"{ "stage": { "name": "T", "gravity": 0, "terminal_velocity": 20, "bounds": [20, 10], "background": "#000" },
      "bindings": {}, "entities": [{ "id": "m", "name": "Machine", "chain": ["Machine","Node2D"],
        "fields": { "position": [3,3], "pc": 2, "halted": false, "steps": 0,
          "ops": { "list": [0,0,0] }, "regs": { "list": [0,0,2] }, "args": { "list": [0,0,0] },
          "r0": { "list": [] }, "r1": { "list": [] }, "r2": { "list": [] }, "r3": { "list": [] }, "r4": { "list": [] } },
        "behaviors": [{ "key": "Machine.Step", "trigger": {"kind":"tick"}, "reads": [], "writes": ["pc","halted","steps","r0"], "emits": [] }] }] }"##;
    // The shipped code is the same, but its signature matches this narrower contract.
    fn narrow(key: &str) -> Option<Shipped> {
        (key == "Machine.Step").then_some(Shipped { run: step, signature: Signature { trigger: "tick", reads: &[], writes: &["pc", "halted", "steps", "r0"], emits: &[] }, contract: "", code: 0 })
    }
    let mut e = Engine::new(narrow);
    e.load_scene(src).expect("scene loads");
    e.set_mode(Mode::Play);
    e.step(3);
    let snap: J = serde_json::from_str(&e.snapshot()).unwrap();
    let f = snap["entities"].as_array().unwrap().iter().find(|x| x["id"] == "m").unwrap()["fields"].clone();
    assert_eq!(len(&f, "r2"), 0, "the undeclared push changed nothing");
    assert!(snap["faults"].as_array().unwrap().iter().any(|x| x["message"].as_str().unwrap().contains("`r2`")), "{}", snap["faults"]);
}
