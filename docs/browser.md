# Browser

The panel under the viewport. It has three views, one per layer of the project:

| View | Key | Shows | `+` does |
|---|---|---|---|
| **Scene** | `⌘1` | The nodes placed in *this* stage, as a tree | Deploy an instance |
| **Classes** | `⌘2` | Every class this project uses, as an inheritance tree | New subclass |
| **Library** | `⌘3` | Every class Akimbo ships | — (register instead) |

```
Library  ──register──▶  Classes  ──deploy──▶  Scene
(read-only,             (yours to edit,       (instances in
 every project)          this project)         one stage)
```

The filter box at the top searches whichever view is open.

## Scene

- The tree is parent → child. Deploying with a node selected puts the new one inside it.
- A **Global** section is pinned on top: Keyboard, Mouse, Game and other one-per-project nodes, shared by every stage.
- Right-click a row for rename, duplicate, hide, appearance, open class.

## Classes

- Each row is a class; children are its subclasses. `×3` means three instances use it.
- Names in ALL CAPS (`BODY`, `TERRAIN`) are **abstract**: they organise the tree and can be extended, not placed.
- You can delete a class only if it's yours, unused and has no subclasses.

## Library

Classes come grouped in packs: Core, World, Blocks, Characters, Bestiary, Combat, Logic, Possessions, Effects, Interface, System.

- **Register** a class to copy it into the project. Its ancestors (and anything it needs, e.g. Tilemap → Ground) come along.
- The library copy never changes. Edit the registered copy freely; **Reset** puts it back to the library default.
- **Unregister** removes it (it asks first if you'd changed it). Core classes (Stage, Node2D, Keyboard, Mouse) can't be removed.
- Filter by *All*, *In project* or *Available*.

Why a library at all: it keeps the Classes view, deploy menu and every picker short. A project only sees what it uses.
