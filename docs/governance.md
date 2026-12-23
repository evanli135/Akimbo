# Agentic Governance

Governance is what happens when you press **Ship**: contracts go in, verified Rust comes out. Agents write the code; **code and simulation**, never an AI, decide if it's good.

```
 contracts ─▶ Plan ─▶ Agents ─▶ Build ─▶ Verify ─▶ Commit ─▶ engine swaps in
                       ▲          │         │
                       └── fix ◀──┴─────────┘   (up to 2 rounds)
```

## Who does what

| Role | Job |
|---|---|
| **Orchestrator** | Plans, hands out work, builds, verifies, commits. One per ship |
| **Node agent** | One per class with work. Writes that class's behavior functions. Sees only its own class |
| **Engine** | Enforces the rules at runtime and checks signatures at load |

Agents never see each other. Anything they need to know about other classes (who sends the event I run on, what fields the thing I touch has) comes from the orchestrator.

## The steps

1. **Plan.** Each behavior's contract hash is compared with the lockfile. Only changed ones get work.
   | Op | When |
   |---|---|
   | `implement` | Never shipped |
   | `reimplement` | Contract changed, or something it relies on did (a field's type, an event's data, the parent class) |
   | `retry` | Last ship didn't verify |
   | `move` | Class renamed: code moves over, no agent |
   | `keep` / `retire` | Up to date / deleted from the project |
2. **Agents.** Each gets a brief: its class as [Akimbo Script](engine-code.md#akimbo-script), field list, the behavior API, cross-class links.
3. **Build.** Code goes into a staging copy of the engine. The orchestrator writes every function **signature** from the contract, so an agent can't claim permissions it wasn't given. Compile errors go back to the agent that owns the file.
4. **Verify.** Every stage is played headlessly with your own key bindings: idle, each input held while the others are tapped, each tapped alone, and two random mashes. Faults and broken checkpoints go back to their owner. A behavior no script made run (say, one that waits for an event nothing sends) is marked **never ran**: it compiled, nothing more was tested. Before giving up, verification also plays each node wrapped in each of its forms, and sends a behavior's event straight to it with the data its `only if` asks for (a `PoweredUp` with power "FireFlower"). The ship log says when it had to send the event itself.
5. **Commit.** Passing code replaces the real code, the lockfile is updated, and the editor hot-swaps the engine without losing your place.

**Failing code never ships.** Code that still doesn't compile, faults or breaks a checkpoint after the fix rounds is dropped (the rest ships). If an earlier version of it was verified, that version keeps running, and the behavior shows **Failing** with the report and a note that the last verified version still runs.

**A stopped ship doesn't waste what you paid for.** If Ship stops before it can verify (a stage that won't load, say), the agents' code is kept. Ship again with the same contracts and it's reused, with no new model call.

**Contract problems are yours, not the agent's.** A trigger condition that doesn't evaluate, or a checkpoint that can't be, is a mistake in the contract, so no agent is asked to fix it. Ship won't start while a contract has an error and lists what to fix.

## What makes it trustworthy

| Guarantee | How |
|---|---|
| Code can't exceed its contract | The engine enforces every rule at runtime: scope, clamps, cooldowns, op budget |
| Code matches its contract | Each compiled function carries its contract hash; a mismatch is caught at load (`stale`, `outdated`) |
| The file is the one that was verified | The lockfile stores a hash of each file; hand edits are detected (`unverified`) |
| One bad behavior can't sink the game | Faults are local: that behavior loses that tick, everything else keeps running. Code that panicked or faulted in verification never ships (the editor's engine can't recover from a panic) |

## The lockfile

`engine/akimbo.lock.json`: one entry per behavior with its contract hash, status, file, code hash, dependencies and the projects that ship it. Every project shares the engine, so shipping one project never removes another's behaviors. Badges in the editor come from it. Dependencies are recorded per project, so adding a field in one project never marks another project's code Not shipped. A behavior is **Verified** only for the exact contract it was shipped against.

## Using it

- **With Claude:** press **Ship**. The first time, paste a Claude API key. It's checked, then saved to `~/.config/akimbo/credentials.json`, never in the project. `ANTHROPIC_API_KEY` in the environment also works and takes priority. Ships cost real API calls.
- **Without AI:** `AKIMBO_AGENT=stub npm run dev`. Stub agents keep old code or write no-ops.
- **With code you wrote:** `npm run ship:hand -- <project file> <dir>`, one `<Class.Behavior>.rs` per behavior. Same checks as Ship; [Power Lab](power-lab.md) was shipped this way.
- **In the installed app:** Ship needs Rust. If you don't have it, the Ship panel offers **Set up Rust**: it installs Akimbo's own copy (about 600 MB, once, in Akimbo's folder). On a Mac, Ship also needs Apple's Command Line Tools, and the panel opens their installer. Your shipped code lives in Akimbo's data folder and survives app updates; after each ship the editor switches to the new engine by itself.
- The Ship panel shows the plan before anything runs, then live progress per agent, then results with token counts.

## Not yet

Goals aren't scored, so "verified" means: builds, no faults, checkpoints hold. One ship at a time, no cancel.

Full pipeline detail: [GOVERNANCE.md](../GOVERNANCE.md).
