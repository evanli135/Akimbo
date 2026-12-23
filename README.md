<p align="center">
  <img src="editor/build/icon.png" width="88" alt="">
</p>
<h1 align="center">Akimbo</h1>
<p align="center">
  A desktop editor and Rust engine for building 2D platformers.<br>
  Paint a level, tune the jump, and play it in the same window.
</p>
<p align="center">
  <a href="#install">Install</a> ·
  <a href="#your-first-edit">First edit</a> ·
  <a href="docs/README.md">Manual</a> ·
  <a href="#development">Development</a>
</p>

![Meadow Run in Akimbo, with the Player selected and its movement and jump settings open in the Inspector](docs/images/editor.png)

Akimbo starts with **Meadow Run**, a playable sample with two stages. Build on it with tile brushes, animated sprites, enemies, and power-ups. The editor runs the Rust engine through WebAssembly, so you can step through the game one tick at a time.

For custom mechanics, describe a behavior in a **contract**. Akimbo can ask Claude to implement it in Rust, then compile and test it in simulation. **No API key is needed to edit or play the sample.**

## Install

**[Download Akimbo v0.1.0](https://github.com/evanli135/Akimbo/releases/tag/v0.1.0)** · [All releases](https://github.com/evanli135/Akimbo/releases)

| Platform | Download | Install |
| --- | --- | --- |
| macOS · Apple silicon | [Disk image](https://github.com/evanli135/Akimbo/releases/download/v0.1.0/Akimbo-0.1.0-arm64.dmg) | Open the DMG and drag Akimbo into Applications. |
| Windows · x64 | [Installer](https://github.com/evanli135/Akimbo/releases/download/v0.1.0/Akimbo-0.1.0-x64.exe) | Run the installer, then open Akimbo from Start. |
| Linux · x64 | [AppImage](https://github.com/evanli135/Akimbo/releases/download/v0.1.0/Akimbo-0.1.0-x86_64.AppImage) | Mark the file executable in Properties, then open it. |

Windows and Linux builds are unsigned. The Mac app has an ad hoc signature for integrity only, without Developer ID signing or notarization. Your system may warn about an unverified publisher or block launch. The packaged editor includes the engine for editing and play. Building new Rust behaviors requires a Rust toolchain.

### Run from source

Install [Git](https://git-scm.com/downloads), [Node.js 22](https://nodejs.org/en/download) with npm, and [stable Rust](https://rustup.rs/) with Cargo. Follow the Rust installer’s instructions for native build tools, then open a new terminal.

```sh
git clone https://github.com/evanli135/Akimbo.git
cd Akimbo/editor
rustup target add wasm32-unknown-unknown
npm ci
npm run dev
```

The first launch compiles the engine and opens the desktop editor. On later launches, run `npm run dev` from `editor/`. If Cargo reports that it can't find the `core` crate, run the target installation command again with the active Rust toolchain.

## Your first edit

1. Press **Play** in the top bar. Use **←** and **→** to move and **Space** to jump. Try reaching the coins on the raised platform.
2. Press **Stop**, then select **Player** in the scene tree.
3. In **Inspector → Traits → Jump**, increase **Jump Height** from 3.5 to 5 tiles.
4. Press **Play** and try the same jump. Pause in midair and use **Step one tick** to see where the player starts falling.

Akimbo saves edits automatically. To experiment on a copy, click the project name and choose **Duplicate project**. **File → Export Project…** saves a shareable `.akimbo` project. **File → Open…** imports it as a new copy.

| Try next | Where to start |
| --- | --- |
| Build a platform | Press **B** to paint tiles, then **Q** to select. [Viewport tools](docs/editor.md#viewport-tools) |
| Animate a character | Open **New art…** in a sprite picker. [Animation](docs/animation.md) |
| Add a power-up | Open **Guide** with **F1** and try a finished example. [Power Lab](docs/power-lab.md) |
| Inspect a class | Right-click the class and choose **Open in Docs**. [Class browser](docs/browser.md) |

## Custom behaviors

Select **Player → Behaviors** to explore how movement works. A contract describes when a behavior runs, which state it can read or change, and what must hold afterward. For example, a jump can change vertical velocity while leaving horizontal movement alone.

**Ship** builds behavior code for the editor. It compiles the Rust, runs headless scenarios, and reports failures or behaviors the scenarios never exercised. Review the results and playtest your changes. To share a project, use **Export Project…**.

Claude generation uses paid API calls. Enter a key when prompted by **Ship** or set `ANTHROPIC_API_KEY` before starting the editor. Keep keys out of project files and source control.

[Behavior contracts](docs/behaviors.md) · [Akimbo Script](SCRIPT.md) · [How Ship works](docs/governance.md)

## Development

The [Electron and React editor](editor/) hosts the viewport and project tools. The [Rust workspace](engine/) builds both the WebAssembly runtime and the native simulator.

| Directory | Command | Purpose |
| --- | --- | --- |
| `editor/` | `npm run typecheck` | Check TypeScript |
| `editor/` | `npm test` | Run editor tests |
| `editor/` | `npm run build` | Build the engine and desktop editor |
| `editor/` | `npm run smoke` | Launch the build in a temporary profile and test playback |
| `engine/` | `cargo test --workspace --locked` | Run Rust tests |

See the [desktop build guide](editor/README.md) for packaging and updates, or the [engine reference](ENGINE.md) for runtime internals.
