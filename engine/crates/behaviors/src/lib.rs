//! # Behavior implementations
//!
//! One function per contract, keyed `"<OwnerClass>.<Behavior>"`, each in its own
//! file under `nodes/<node>/<fn>.rs`. Node agents write those files; the Akimbo
//! orchestrator generates everything else (`nodes/mod.rs`, each node's `mod.rs`
//! and its signatures) from the editor's contracts. See GOVERNANCE.md.
//!
//! A behavior with no entry is reported by the kernel as *unimplemented*; one
//! whose signature no longer matches its contract is *stale*.
//!
//! Agent files are checked by the behavior gate (`gate.rs`, run by `build.rs`)
//! before this crate compiles, and nothing in it may use `unsafe`.
#![forbid(unsafe_code)]

use akimbo_kernel::api::*;

/// Declare a shipped behavior: its function, the hash of the contract it was
/// shipped for, its source file (hashed at compile time, so the engine knows
/// exactly which code it runs), and the contract shape. Order inside each list
/// doesn't matter. Generated; see GOVERNANCE.md, "Invariants".
macro_rules! ship {
    ($f:path, contract $c:literal, code $code:expr, $trigger:literal, reads [$($r:literal),*], writes [$($w:literal),*], emits [$($e:literal),*]) => {
        Shipped {
            run: $f,
            signature: Signature { trigger: $trigger, reads: &[$($r),*], writes: &[$($w),*], emits: &[$($e),*] },
            contract: $c,
            code: fnv64($code),
        }
    };
}

pub mod gate;
pub mod nodes;

/// Find the implementation for a behavior key.
pub fn lookup(key: &str) -> Option<Shipped> {
    nodes::ALL.iter().flat_map(|t| t.iter()).find(|(k, _)| *k == key).map(|(_, s)| *s)
}
