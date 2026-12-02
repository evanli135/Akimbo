//! # Host API as WebAssembly exports
//!
//! Raw `extern "C"` functions over a single engine instance. Strings and byte
//! blobs cross the boundary as `(ptr, len)` in linear memory; the host
//! allocates input buffers with `q_alloc`. String results are returned as a
//! pointer, with their length available from `q_out_len`. See ENGINE.md.

use akimbo_kernel::host::{Engine, Mode, API_VERSION};
use std::cell::RefCell;

thread_local! {
    static ENGINE: RefCell<Engine> = RefCell::new(Engine::new(akimbo_behaviors::lookup));
    static OUT: RefCell<String> = const { RefCell::new(String::new()) };
}

fn with<R>(f: impl FnOnce(&mut Engine) -> R) -> R {
    ENGINE.with(|e| f(&mut e.borrow_mut()))
}

/// SAFETY: the host passes a pointer/length pair it allocated with `q_alloc`.
unsafe fn bytes<'a>(ptr: *const u8, len: usize) -> &'a [u8] {
    if ptr.is_null() || len == 0 { &[] } else { std::slice::from_raw_parts(ptr, len) }
}

unsafe fn text<'a>(ptr: *const u8, len: usize) -> &'a str {
    std::str::from_utf8(bytes(ptr, len)).unwrap_or("")
}

fn give(s: String) -> *const u8 {
    OUT.with(|o| {
        *o.borrow_mut() = s;
        o.borrow().as_ptr()
    })
}

/// Host interface version; the editor refuses an engine built for another version.
#[no_mangle]
pub extern "C" fn q_api_version() -> u32 {
    API_VERSION
}

#[no_mangle]
pub extern "C" fn q_alloc(len: usize) -> *mut u8 {
    let mut v = Vec::<u8>::with_capacity(len.max(1));
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}

/// # Safety
/// `ptr` must come from `q_alloc(len)`.
#[no_mangle]
pub unsafe extern "C" fn q_free(ptr: *mut u8, len: usize) {
    if !ptr.is_null() { drop(Vec::from_raw_parts(ptr, 0, len.max(1))); }
}

#[no_mangle]
pub extern "C" fn q_out_len() -> usize {
    OUT.with(|o| o.borrow().len())
}

/// # Safety
/// Pointers must reference `name_len` bytes of UTF-8 and `w*h*4` bytes of RGBA.
#[no_mangle]
pub unsafe extern "C" fn q_register_sprite(name: *const u8, name_len: usize, w: u32, h: u32, rgba: *const u8) {
    let name = text(name, name_len);
    let px = bytes(rgba, (w * h * 4) as usize);
    with(|e| e.register_sprite(name, w as usize, h as usize, px));
}

/// Register an animation clip; its frames must already be registered as `<name>#<i>`.
/// # Safety
/// `name` must reference `len` bytes of UTF-8.
#[no_mangle]
pub unsafe extern "C" fn q_register_clip(name: *const u8, len: usize, fps: f32, frames: u32, looped: u32) {
    let n = text(name, len);
    with(|e| e.register_clip(n, fps, frames as usize, looped != 0));
}

/// Advance animation clocks without simulating (edit mode).
#[no_mangle]
pub extern "C" fn q_animate(ticks: u32) {
    with(|e| e.animate(ticks));
}

/// Returns 1 on success, 0 on failure (the error is available via `q_out_len` + last pointer).
/// # Safety
/// `json` must reference `len` bytes of UTF-8.
#[no_mangle]
pub unsafe extern "C" fn q_load_scene(json: *const u8, len: usize) -> u32 {
    let src = text(json, len);
    match with(|e| e.load_scene(src)) {
        Ok(()) => 1,
        Err(msg) => {
            give(msg);
            0
        }
    }
}

#[no_mangle]
pub extern "C" fn q_last_error() -> *const u8 {
    OUT.with(|o| o.borrow().as_ptr())
}

#[no_mangle]
pub extern "C" fn q_set_mode(mode: u32) {
    with(|e| e.set_mode(if mode == 1 { Mode::Play } else { Mode::Edit }));
}

/// # Safety
/// `name` must reference `len` bytes of UTF-8.
#[no_mangle]
pub unsafe extern "C" fn q_set_key(name: *const u8, len: usize, down: u32) {
    let k = text(name, len);
    with(|e| e.set_key(k, down != 0));
}

#[no_mangle]
pub extern "C" fn q_step(ticks: u32) {
    with(|e| e.step(ticks));
}

#[no_mangle]
pub extern "C" fn q_set_view(x: f32, y: f32, zoom: f32) {
    with(|e| e.set_view(x, y, zoom));
}

#[no_mangle]
pub extern "C" fn q_render() -> *const u8 {
    with(|e| e.render().as_ptr())
}

#[no_mangle]
pub extern "C" fn q_fb_width() -> u32 {
    with(|e| e.frame_size().0 as u32)
}

#[no_mangle]
pub extern "C" fn q_fb_height() -> u32 {
    with(|e| e.frame_size().1 as u32)
}

#[no_mangle]
pub extern "C" fn q_snapshot() -> *const u8 {
    give(with(|e| e.snapshot()))
}

#[no_mangle]
pub extern "C" fn q_drain_events() -> *const u8 {
    give(with(|e| e.drain_events()))
}
