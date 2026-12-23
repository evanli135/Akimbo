# Events

Behaviors never call each other. They talk through **events**: one behavior sends, others react.

```
Coin.Collect   emits Scored {points: 10}
                        │
                        ▼
HUD.Tally      runs when Scored  →  reads event.points
```

An event sent this tick is delivered **next tick**. A behavior triggered by an event runs once per tick and sees every matching event (`ctx.events()`), so two hits in one tick aren't lost.

## Where events come from

| Source | Examples | Data |
|---|---|---|
| **Input** | `Keyboard.jump.pressed` / `.released` / `.held`, `Mouse.click` | — |
| **Engine** | `Hit`, `Stomped`, `Died`, `PickedUp`, `PoweredUp`, `Spawned`, `Unlocked`, `Bumped`, `Broken`, `Dropped` | `Hit` carries `amount`, `kind`, `height` (0 feet … 1 head), `side`; `PoweredUp` (sent to whoever picked the power-up up) carries `power` and `duration` |
| **Yours** | `Scored`, `Parried`, `DoorOpened` | Whatever you declare |

Keyboard events follow the input map on the Keyboard global: add a binding `dash → Shift` and `Keyboard.dash.pressed` exists.

## Declaring your own

Select a class → **Events** → **Add event**. Name it, describe it, and list its data (`points: number`, `who: text`).

- New events start as **drafts**: the engine and agents don't see them until you **Publish**.
- A behavior may send it only if its contract says `emits Scored`.
- `sends Change to itself` (or `to Game`) both allows the event and aims it. Don't also write `emits Change`: emits lets it go anywhere, so the `sends` target is ignored. The editor warns when both name the same event.
- Data is checked by the engine. Sending a key the event doesn't declare, or the wrong type, is a fault and the whole tick's changes from that behavior are dropped. Declared keys left out read as 0 / false / "".

## Editing the library's events

The events a library class declares (`PoweredUp`, `Collected`, `PickedUp`) are editable in the same tab, on any class that has them:

- **Description**: write your own. Agents read it, so say what the event means in your game. **Reset** goes back to the library's.
- **More data**: **+ data** adds keys after the ones it already carries. The engine and library behaviors that send it leave them out, so they read as 0 / false / ""; your own behaviors that emit it can fill them.
- **Its own data is locked** (🔒): the engine or a library behavior sends it.
- **Engine events** whose data the engine defines (`Hit`, `Stomped`, `Died`, `Damage`, `Attack`, `Change`, `Spawned`, `Wrap`, `Unwrap`, `Wrapped`, `Unwrapped`) take a description only. To carry more, declare your own event.

An edit applies to the event everywhere in the project (event names are project-wide), and behaviors that read its data are sent back for a re-ship, like any change to what they rely on. It's saved as `eventEdits` in the project.

## Reacting

```
runs when Scored
runs when Hit, only if event.kind is "stomp"
runs on touching Player, only if other.health is above 0
```

`event.<key>` reads the firing event's data. `other.<field>` reads the node being touched.

## Requests: events the engine acts on

Behaviors only write their own fields. To reach further, send the engine a request:

| Request | Does |
|---|---|
| `Damage {amount}` | Takes health from a body directly |
| `Change {field, by \| to}` | Adjusts a number the engine keeps: Game `coins`/`score`/`lives`/`time_scale`, a body's `health`, a weapon's `ammo`, a respawn point |
| `Attack` | Sent to yourself: swing or fire whatever you hold |

A shop is `Change coins by -price` to Game. A pause menu is `Change time_scale to 0`. A checkpoint is `Change spawn_x` to the player.

## Seeing who's connected

The Events tab highlights the script lines that send or react to each event. At Ship time, every agent is told who emits what it listens to, and who (if anyone) listens to what it sends. A trigger nothing can fire shows as a `dead-trigger` warning.
