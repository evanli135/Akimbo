// Typed wrapper over the engine's raw wasm exports (ENGINE.md, "Host API").

import wasmUrl from './akimbo.wasm?url';
import { rasterizeAll, rasterizeProject } from './sprites';
import type { ProjectArt } from '../model/art';

/** Host interface version this editor speaks (kernel `host::API_VERSION`). */
export const ENGINE_API = 4;

interface Exports {
  memory: WebAssembly.Memory;
  q_api_version?(): number;
  q_alloc(len: number): number;
  q_free(ptr: number, len: number): void;
  q_out_len(): number;
  q_last_error(): number;
  q_register_sprite(name: number, nameLen: number, w: number, h: number, rgba: number): void;
  q_register_clip(name: number, len: number, fps: number, frames: number, loop: number): void;
  q_animate(ticks: number): void;
  q_load_scene(json: number, len: number): number;
  q_set_mode(mode: number): void;
  q_set_key(name: number, len: number, down: number): void;
  q_step(ticks: number): void;
  q_set_view(x: number, y: number, zoom: number): void;
  q_render(): number;
  q_fb_width(): number;
  q_fb_height(): number;
  q_snapshot(): number;
  q_drain_events(): number;
}

export interface SnapshotEntity {
  id: string;
  position: [number, number];
  rect: [number, number, number, number];
  hidden: boolean;
  velocity?: [number, number];
  grounded?: boolean;
  health?: number;
  animation?: string;
  /** Every field's live value (long text left out). */
  fields?: Record<string, unknown>;
  /** While wrapped (ENGINE.md, "Wrapping"): the class it is now, and its wraps, innermost first (`left` null = until unwrapped). */
  class?: string;
  wraps?: { class: string; left: number | null }[];
}

export interface Snapshot {
  loaded: boolean;
  stage: string;
  mode: 'edit' | 'play';
  time: number;
  tick: number;
  view: { center: [number, number]; zoom: number; scale: number; origin: [number, number]; frame: [number, number] };
  entities: SnapshotEntity[];
  /** `scope`: an undeclared read/write/emit (delta dropped). `checkpoint`: a condition broke (reported only). */
  faults: { kind: 'scope' | 'checkpoint' | 'request'; entity: string; behavior: string; message: string; tick: number }[];
  unimplemented: string[];
  diagnostics: Diagnostic[];
}

/** A load-time contract finding (kernel check.rs). Errors switch the behavior off. */
export interface Diagnostic {
  level: 'error' | 'warning';
  code: 'stale' | 'unknown-field' | 'two-writers' | 'bad-rule' | 'new-field' | 'unknown-read' | 'dead-trigger' | string;
  entity: string;
  behavior: string;
  message: string;
  /** Instances sharing this finding. */
  count: number;
}

export interface EngineEvent {
  name: string;
  source: string | null;
  target: string | null;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export class AkimboEngine {
  private image: ImageData;

  private constructor(private ex: Exports) {
    this.image = new ImageData(ex.q_fb_width(), ex.q_fb_height());
    const art = rasterizeAll();
    for (const s of art.sprites) this.registerSprite(s.name, s.w, s.h, s.rgba);
    for (const c of art.clips) this.registerClip(c.name, c.fps, c.frames, c.loop);
  }

  /** From a URL (the bundled build), or from bytes (the installed app's own build after a ship). */
  static async load(from: string | BufferSource = wasmUrl): Promise<AkimboEngine> {
    const bytes = typeof from === 'string' ? await fetch(from, { cache: 'no-store' }).then((r) => r.arrayBuffer()) : from;
    const { instance } = await WebAssembly.instantiate(bytes, {});
    const ex = instance.exports as unknown as Exports;
    // Handshake: never drive an engine built for a different host interface.
    const api = ex.q_api_version?.() ?? 1;
    if (api !== ENGINE_API) {
      throw new Error(`Engine build is out of date (interface v${api}, editor expects v${ENGINE_API}). Run \`npm run engine\` and reload.`);
    }
    return new AkimboEngine(ex);
  }

  private mem(): Uint8Array {
    return new Uint8Array(this.ex.memory.buffer);
  }

  private withBytes<T>(bytes: Uint8Array, fn: (ptr: number, len: number) => T): T {
    const ptr = this.ex.q_alloc(bytes.length);
    this.mem().set(bytes, ptr);
    try {
      return fn(ptr, bytes.length);
    } finally {
      this.ex.q_free(ptr, bytes.length);
    }
  }

  private readOut(ptr: number): string {
    return dec.decode(this.mem().slice(ptr, ptr + this.ex.q_out_len()));
  }

  registerSprite(name: string, w: number, h: number, rgba: Uint8Array): void {
    const n = enc.encode(name);
    this.withBytes(n, (np, nl) => this.withBytes(rgba, (rp) => this.ex.q_register_sprite(np, nl, w, h, rp)));
  }

  private artSent: ProjectArt | undefined;

  /** Hand the engine the project's own sprite sheets (only when they changed). Call before loading a scene. */
  syncArt(art: ProjectArt | undefined): void {
    if (!art || art === this.artSent) return;
    this.artSent = art;
    const r = rasterizeProject(art);
    for (const s of r.sprites) this.registerSprite(s.name, s.w, s.h, s.rgba);
    for (const c of r.clips) this.registerClip(c.name, c.fps, c.frames, c.loop);
  }

  registerClip(name: string, fps: number, frames: number, loop: boolean): void {
    this.withBytes(enc.encode(name), (p, l) => this.ex.q_register_clip(p, l, fps, frames, loop ? 1 : 0));
  }

  /** Advance animation clocks without simulating (edit-mode previews). */
  animate(ticks: number): void {
    this.ex.q_animate(ticks);
  }

  /** Load a scene; returns an error message, or null on success. */
  loadScene(json: string): string | null {
    const ok = this.withBytes(enc.encode(json), (p, l) => this.ex.q_load_scene(p, l));
    return ok ? null : this.readOut(this.ex.q_last_error());
  }

  setMode(mode: 'edit' | 'play'): void {
    this.ex.q_set_mode(mode === 'play' ? 1 : 0);
  }

  setKey(key: string, down: boolean): void {
    this.withBytes(enc.encode(key), (p, l) => this.ex.q_set_key(p, l, down ? 1 : 0));
  }

  step(ticks: number): void {
    this.ex.q_step(ticks);
  }

  setView(x: number, y: number, zoom: number): void {
    this.ex.q_set_view(x, y, zoom);
  }

  /** Render a frame; the returned ImageData is reused between calls. */
  render(): ImageData {
    const ptr = this.ex.q_render();
    const n = this.image.width * this.image.height * 4;
    this.image.data.set(this.mem().subarray(ptr, ptr + n));
    return this.image;
  }

  snapshot(): Snapshot {
    return JSON.parse(this.readOut(this.ex.q_snapshot()));
  }

  drainEvents(): EngineEvent[] {
    return JSON.parse(this.readOut(this.ex.q_drain_events()));
  }
}

let ready: Promise<AkimboEngine> | null = null;
const swapListeners = new Set<(e: AkimboEngine) => void>();

/** The shared engine instance (loaded once, replaced when a new build arrives). */
export function engine(): Promise<AkimboEngine> {
  return (ready ??= userBuild().then((bytes) => (bytes ? AkimboEngine.load(bytes).catch(() => AkimboEngine.load()) : AkimboEngine.load())));
}

/** The installed app's own engine build, if a ship made one (main/governance: gov:wasm). */
function userBuild(): Promise<Uint8Array | null> {
  const g = (window as unknown as { akimbo?: { governance?: { wasm?: () => Promise<Uint8Array | null> } } }).akimbo?.governance;
  return g?.wasm ? g.wasm().catch(() => null) : Promise.resolve(null);
}

// The installed app has no dev server: after a ship the main process rebuilds the engine and
// says so; swap it in place, as the dev server's hot reload does.
{
  const g = (window as unknown as { akimbo?: { governance?: { onEngineBuilt?: (cb: () => void) => void } } }).akimbo?.governance;
  g?.onEngineBuilt?.(() => {
    void userBuild().then((bytes) => {
      if (!bytes) return;
      const next = AkimboEngine.load(bytes);
      next.then(
        (e) => {
          ready = next;
          swapListeners.forEach((cb) => cb(e));
        },
        () => undefined, // a build the editor can't drive: keep the running engine
      );
    });
  });
}

/** Called with the new engine whenever a rebuilt wasm replaces the running one. */
export function onEngineSwap(cb: (e: AkimboEngine) => void): () => void {
  swapListeners.add(cb);
  return () => swapListeners.delete(cb);
}

if (import.meta.hot) {
  // A rebuilt engine (the dev server recompiles it after every Rust change,
  // including a ship) is swapped in place: the project and editor state survive.
  import.meta.hot.accept('./akimbo.wasm?url', (mod) => {
    const url = (mod as { default?: string } | undefined)?.default ?? wasmUrl;
    const next = AkimboEngine.load(`${url}${url.includes('?') ? '&' : '?'}v=${Date.now()}`);
    next.then(
      (e) => {
        ready = next;
        swapListeners.forEach((cb) => cb(e));
      },
      () => location.reload(),
    );
  });
  // Changes to this file itself can't be swapped.
  import.meta.hot.accept(() => location.reload());
}
