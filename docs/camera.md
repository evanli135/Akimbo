# Camera, screen and text

## The screen

The game draws at **320 × 180** pixels and the editor scales it up with sharp, square pixels. A tile is 16 px, so at zoom 1 the screen shows **20 × 11.25 tiles**. Sprites snap to whole pixels relative to the camera, so whatever the camera follows stays perfectly still while the world scrolls.

## Camera

Place one **Camera** per stage and set its `follow`.

| Field | Does |
|---|---|
| `follow` | The body it tracks |
| `deadzone` | How far the target can move before the camera does |
| `lookahead` | How far ahead of a moving target it looks |
| `smoothing` | 0 locks on; closer to 1 lags behind |
| `zoom` | 2 shows half as much, twice as big |
| `clamp_to_stage` | Keeps the view inside the stage bounds |

The Camera's own **Track** behavior does the following. Override it like any behavior, for a fixed-screen camera or one that pans on a trigger.

With no Camera, the view follows the first body with `uses_lives`.

In Edit mode, the viewport camera is free (pan and zoom). Press `F` to go back to the stage camera's view.

## Scenery

The backdrop is painted by the engine, set on the Stage:

| Field | Does |
|---|---|
| `scenery` | Twilight (moon, mountains, castles), Cavern (rocks, crystals), None, or Auto (Cavern when a map uses the cave tileset) |
| `background` | The tint every scenery colour is mixed from |
| `scenery_layers` | Switch individual layers off |
| `scenery_parallax` | How much it scrolls; 0 is a still picture |

## Text

Any node with a non-empty `text` field draws it. A **TextBox** has one, and so can your own class.

| Field | Does |
|---|---|
| `text` | What it says. `\n` starts a new line. Besides ASCII the font has ♥ ♡ ● ○ ★ ☆ ← → ↑ ↓ (others show as `?`) |
| `on_screen` | Off: drawn in the world above the node. On: `position` is in screen tiles from the top-left, whatever the camera does |
| `text_color`, `text_size` | Colour, and font pixels per art pixel |
| `text_align` | Left, Center or Right around `position.x` |
| `text_width` | Wrap at this many tiles; 0 never wraps |
| `panel`, `panel_opacity` | A box behind the text |

A HUD is an on-screen TextBox with a behavior that writes its `text`:

```
behavior HUD.Show
  runs every tick
  reads Game
  writes text
  intent: Show "♥ lives   ● coins   score" from Game.
```

Show and hide text by writing `visible`. The font is a 5 × 7 pixel font (ASCII).

## See also

[Stage](stage.md) · [Sprites and animation](animation.md) · `Camera` and `TextBox` in the class reference
