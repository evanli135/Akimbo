# Editor

The Akimbo editor is a desktop app (Electron + React) with the real engine running inside it.

```
┌─ Top bar ─── stage tabs · ▶ play / step / stop · agents · Ship ──────────┐
├──────────────────────────────────────────┬───────────────────────────────┤
│                                          │                               │
│  Viewport (the stage, running live)      │  Inspector                    │
│                                          │   Traits · Behaviors ·        │
├──────────────────────────────────────────┤   Events · Instances          │
│  Browser                                 │   ── Script / Engine code ──  │
│   Scene · Classes · Library              │                               │
│                                          ├───────────────────────────────┤
│                                          │  Orchestrator (agent activity)│
├──────────────────────────────────────────┴───────────────────────────────┤
│ Status bar                                                               │
└──────────────────────────────────────────────────────────────────────────┘
```

| Panel | What it's for | Doc |
|---|---|---|
| **Top bar** | Switch stages, play the game, open Ship | [Stage](stage.md), [Governance](governance.md) |
| **Viewport** | See and edit the stage: place nodes, paint tiles, play | [Stage](stage.md) |
| **Browser** | Find things: what's in this stage, your classes, the library | [Browser](browser.md) |
| **Inspector** | Edit whatever's selected | [Traits](traits.md), [Behaviors](behaviors.md), [Events](events.md) |
| **Script / Engine code** | Bottom of the Inspector: the class as text, and its Rust | [Engine Code](engine-code.md) |
| **Orchestrator** | Live progress while agents ship | [Governance](governance.md) |

Both splitters drag. The project saves itself as you work.

## Projects

Each project is one file, `<id>.akimbo.json`, in the app's data folder (`projects/`). The project name at the top left opens the project menu: switch projects, **New project** (a copy of the sample), **Duplicate project**, **Rename project…**, and **Show project files**. The last project open opens next time. A project saved by an older editor (in browser storage) becomes a file the first time it opens. Ship keeps each project's behaviors apart ([Governance](governance.md)).

To share a project, use **File ▸ Export Project…**: it saves a `.akimbo` file. Double-click one (or use **File ▸ Open…**, which also takes `.akimbo.json`) to open a copy under a fresh name. The file and your other projects are left as they were.

## Viewport tools

| Key | Tool | Does |
|---|---|---|
| `Q` | Select | Click a node or a tile to inspect it |
| `W` | Move | Drag nodes, or drag a block to another cell |
| `B` | Paint tiles | Paint blocks into a tilemap (`⌥` erases) |
| `P` | Pan | Drag to look around |

Scroll zooms, right-drag pans, `G` toggles the grid, `S` toggles snapping, `F` returns to the stage camera.

## Art Studio

Your own sprites and animations (`⌘⇧A`, or **New art…** in any sprite picker). A sprite is a picture plus clips (`idle`, `run`, `jump`…), each a list of frames at one size, painted pixel by pixel or imported from a PNG strip. Pick it for a class or a Sprite like built-in art; an Animate behavior chooses which clip plays. The art is saved in the project, and every stroke is one undo step. The in-app Guide (`F1`) walks through it.

## Guide and Docs

Two buttons in the top bar:

- **Guide** (`F1`): task-first walkthroughs for a first game: animation, enemies, power-ups, recipes.
- **Docs** (`⇧F1`): this manual, plus a **class reference** generated from the classes themselves: every field with its type, default and what the engine does with it, every event and its data, and the behaviors a class ships with. Your own classes are listed too. Right-click any class → **Open in Docs** to jump to its page. `⌘F` searches, `⌘[` / `⌘]` go back and forward.

## Visual modes

The picker in the top bar (next to Docs) switches the editor's look; the sun/moon button beside it switches light and dark. Pure chrome: nothing in the project or the game changes.

| Mode | Light | Dark |
|---|---|---|
| Akimbo 95 | Standard: silver bevels, navy title bars | Storm: the same bevels in slate |
| Akimbo XP | Meadow: soft leaf-green glass | Dusk: sage glass under an early-evening sky |
| Akimbo Linux | Sand: CDE/Motif, warm bevels | Charcoal: CDE's dark palette |
| Nintendo | Pastel: retro plastic shells, pixel labels, keys with travel | Dracula Soft: the same shells in Dracula's soft palette |
| PS4 | Light Owl | Night Owl: waves, hairline glass |

Each mode is one stylesheet (`editor/src/renderer/src/theme-*.css`) that re-points the shared tokens; its dark shade is a block under `html[data-shade='dark']`.

## Handy shortcuts

| Key | Action |
|---|---|
| `Space` / `.` / `Esc` | Play–pause / step one tick / stop |
| `A` | Deploy a node into the stage |
| `C` | Open the selected node's class |
| `⌘⇧N` | New subclass of the selected class |
| `⌘D` / `F2` / `H` | Duplicate / rename / hide–show |
| `⌘1` `⌘2` `⌘3` | Browser: Scene / Classes / Library |
| `⌘Z` / `⌘⇧Z` | Undo / redo |
| `?` | All shortcuts |

Right-click works almost everywhere and shows the same actions.

## Running it

```sh
cd editor
npm run dev                    # builds the wasm engine, opens the editor
AKIMBO_AGENT=stub npm run dev  # same, but Ship uses no AI (free, for trying the flow)
npm test                       # editor tests
```

Editing Rust under `engine/crates` while `npm run dev` runs rebuilds the engine and swaps it in.
