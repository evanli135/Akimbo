# Game, lives and saves

Two globals hold what lasts longer than one stage: **Game** (this run) and **Save** (between sessions).

## Game: the run

| Field | Does |
|---|---|
| `score`, `coins` | Each Collectible adds its `value` |
| `lives` | Starts at `starting_lives` each new game (0 = unlimited) |
| `time` | Seconds since the run started |
| `time_scale` | 1 normal, 0.5 slow motion, 0 paused |
| `first_stage` | Where a new game starts |
| `on_game_over` | Restart game, or Restart stage |

The engine owns `score`, `coins`, `lives` and `time_scale`. Behaviors change them by **request**, sent to Game:

| To | Send |
|---|---|
| Spend 5 coins in a shop | `Change coins by -5` |
| Give an extra life | `Change lives by 1` |
| Pause | `Change time_scale to 0` |

Coins, lives and score never go below 0.

## Lives and game over

A body with **`uses_lives`** costs a life each time it dies (hurt, or fallen out of the stage). Game then sends `LifeLost`; when the last one goes, `GameOver`. The body's `on_death` decides what happens in between: Respawn at its respawn point, Restart stage, or Disappear.

**Checkpoints** move the respawn point by sending the player `Change spawn_x` / `spawn_y`. Any body has one.

## Moving between stages

A **Goal** ends a stage when the player reaches it, and moves on to its `next_stage` (empty ends the game). With `require_all`, it waits until every Collectible is collected. That's the condition on its trigger (`runs on touching Player, only if not require_all or all_collected`), so the engine checks it and the code only says "finish". Your own goal can use the same `all_collected` in any condition.

Game's values carry over to the next stage. So do a player's [forms](forms.md), with their time left.

## Save: between sessions

| Field | Does |
|---|---|
| `slot` | Separate save files, each with its own progress |
| `resume` | Play starts from the save's last stage, with its score and lives |
| `high_score`, `best_time`, `stages_cleared`, `last_stage` | Kept between runs |

Switch, name and copy saves from the save switcher in the top bar.

## See also

[Events](events.md) (requests) · [Stage](stage.md) · `Game` and `Save` in the class reference
