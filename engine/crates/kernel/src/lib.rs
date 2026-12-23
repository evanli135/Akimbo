//! # Akimbo kernel
//!
//! The hand-written core of the engine. Two public surfaces:
//! * [`api`]: what behavior implementations see (`Ctx`, `Me`, `Out`).
//! * [`host`]: what embedders use (`Engine`).
//!
//! Everything else is private, so behavior code cannot reach kernel internals.
//! See ENGINE.md at the repository root.

mod caps;
mod check;
mod combat;
mod expr;
mod font;
mod game;
mod input;
mod math;
mod possession;
mod render;
mod scene;
mod sim;
mod world;
mod wrap;

pub mod api;
pub mod host;
