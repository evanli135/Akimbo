# Input

Behaviors never see raw keys. They see **named inputs** (`jump`, `left`, `attack`), and the **Keyboard** global maps each name to keys. Rebind a key and nothing else needs to change.

## The input map

Select **Keyboard** (under Globals in the Scene view) and edit **Bindings**:

| Input | Keys |
|---|---|
| `left` | ArrowLeft, A |
| `right` | ArrowRight, D |
| `jump` | Space, W |
| `down` | ArrowDown, S |
| `attack` | X, J |
| `pause` | Escape |

Add a row to make a new input: `dash → Shift`. It exists everywhere at once: in pickers, in conditions, and as events.

| Keyboard field | Does |
|---|---|
| `buffer` | How long a press is remembered, so a jump pressed just before landing still counts |
| `repeat_delay` | Hold time before a held input starts repeating |

## Reading input

| You want | Write |
|---|---|
| Run while a key is held | `runs every tick` + `reads Keyboard.left, Keyboard.right` |
| React once to a press | `runs when Keyboard.jump.pressed` |
| React to a release | `runs when Keyboard.jump.released` |
| Every tick it's down | `runs when Keyboard.jump.held` |

Inside the code: `ctx.input("jump")` (held), `ctx.pressed`, `ctx.released`, `ctx.axis("left", "right")` (−1, 0 or 1) and `ctx.press_age("jump")` (seconds since the last press, for jump buffering). Each needs the matching `reads Keyboard.<input>`.

Input events arrive the **same tick** they happen, unlike other events.

## Attacking

A body's `attack_input` names the input that makes it attack (the Player's is `attack`). Two players are two bodies with different `attack_input`s and different move inputs.

## Mouse

The **Mouse** global holds `position` (in stage tiles when `world_space` is on), `left` and `right`. Its events are `Mouse.click`, `Mouse.release`, `Mouse.alt_click` (right button) and `Mouse.move`. Code reads the pointer with `ctx.mouse()` and `reads Mouse.position`.

## While paused

Behaviors marked `keeps running while the game is paused` still see that tick's presses, so the pause input can unpause.

## See also

[Events](events.md) · `Keyboard` and `Mouse` in the class reference
