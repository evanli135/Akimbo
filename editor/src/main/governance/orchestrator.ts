// The central orchestrator (GOVERNANCE.md).
//
//   plan      diff every behavior's contract hash and dependencies against the
//             lockfile: implement / reimplement / retry / keep / move / retire
//   map       cross-node links each agent needs (who emits what it runs on,
//             who handles what it emits, the classes it reads or touches)
//   dispatch  one NodeAgent per node with work, in parallel
//   integrate write agents' code into a staging copy of the engine, generate
//             module + signature files, build; compile errors go back to the
//             agent that owns the file
//   verify    play every stage headlessly; faults and checkpoint breaks go back
//             to the owning agent
//   commit    copy the staged nodes into the real crate, update the lockfile
//
// Agents never see each other; everything they share flows through here.

import { depsChanges, depsFor, fnName, hash, movedFrom, ownedElsewhere, type AgentState, type BehaviorBrief, type BehaviorResult, type Lock, type NodeBrief, type NodePlan, type PlanOp, type ShipEvent, type ShipPlan, type ShipRequest, type ShipResult, type LockEntry } from '../../shared/governance';
import type { AgentTask, BehaviorTask, NodeAgent, Submission } from './agent';
import { agentCode, behaviorFile, moduleName, nodeModule, nodesIndex, shippedRows, type ShippedRow } from './rust';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { Checker, Workspace, type VerifyReport } from './workspace';
import { Drafts } from './drafts';

export interface OrchestratorOptions {
  engine: string;
  /** Who writes the code: Claude agents, scripted stubs (tests), or a person (`hand`: code supplied as files). */
  agentName: 'claude' | 'stub' | 'hand';
  makeAgent: (kind: string) => NodeAgent;
  /** Fix rounds after the first answer (default 2). */
  maxRounds?: number;
  /** Agents working at once (default 4). */
  concurrency?: number;
  stageDir?: string;
  /** Cargo target dir for staged builds (default engine/target/governance). */
  targetDir?: string;
  /** Give agents the `check` tool (default true). */
  checks?: boolean;
  /** Where agent drafts wait until a ship verifies them (default: engine/target/ship-drafts). */
  draftsDir?: string;
  /** Where checks copy the engine and build (defaults: a temp dir, engine/target/governance-check). */
  checkDir?: string;
  checkTargetDir?: string;
}

const CLIP = 1600;

function clip(s: string): string {
  return s.length > CLIP ? `${s.slice(0, CLIP)}\n… (truncated)` : s;
}

async function pool<T>(items: T[], limit: number, fn: (t: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(limit, queue.length) }, async () => {
      for (let t; (t = queue.shift()) !== undefined; ) await fn(t);
    }),
  );
}

/** Events the kernel sends (built-in combat, ENGINE.md "Combat"). */
const KERNEL_SENT: Record<string, string> = {
  Hit: 'built-in combat (to the body that was hit)',
  Stomped: 'built-in combat (to the body that was landed on)',
  Died: 'built-in combat (from the body whose health reached 0)',
  OutOfBounds: 'the kernel (a body left the stage)',
};
/** Events the kernel acts on. */
const KERNEL_HANDLED: Record<string, string> = {
  Damage: 'built-in combat (takes `amount` health from the target body, ignoring invincibility)',
};

/** Cross-node context for one node's agent. */
export function mapLinks(node: NodeBrief, req: ShipRequest): string[] {
  const all = req.nodes.flatMap((n) => n.behaviors.map((b) => ({ node: n, b })));
  const kinds = new Map(req.nodes.map((n) => [n.kind, n]));
  const fieldsOf = (k: string) => kinds.get(k)?.fields.map((f) => f.key).join(', ');
  const links: string[] = [];
  if (node.extends && kinds.get(node.extends)?.behaviors.length) {
    links.push(`${node.kind} inherits ${kinds.get(node.extends)!.behaviors.map((b) => b.key).join(', ')} from ${node.extends} (implemented by the ${node.extends} agent; you only write ${node.kind}'s own behaviors).`);
  }
  for (const b of node.behaviors) {
    const s = b.signature;
    if (s.trigger.startsWith('event:')) {
      const ev = s.trigger.slice(6);
      const from = all.filter((x) => x.b.signature.emits.includes(ev)).map((x) => x.b.key);
      const byKernel = KERNEL_SENT[ev];
      links.push(
        ev.startsWith('Keyboard.') || ev.startsWith('Mouse.')
          ? `${b.key} runs on the input event ${ev}.`
          : [...(byKernel ? [byKernel] : []), ...from].length
            ? `${b.key} runs when ${ev} arrives, sent by ${[...(byKernel ? [byKernel] : []), ...from].join(', ')}.`
            : `${b.key} runs on ${ev}, but nothing sends it yet.`,
      );
    }
    if (s.trigger.startsWith('touch:')) {
      const c = s.trigger.slice(6);
      links.push(`${b.key} runs while touching a ${c}${fieldsOf(c) ? ` (a ${c} has fields: ${fieldsOf(c)})` : ''}; \`ctx.other()\` is that node.`);
    }
    for (const ev of s.emits) {
      const to = all.filter((x) => x.b.signature.trigger === `event:${ev}`).map((x) => x.b.key);
      const handlers = [...(KERNEL_HANDLED[ev] ? [KERNEL_HANDLED[ev]] : []), ...to];
      links.push(handlers.length ? `${b.key} emits ${ev}, handled by ${handlers.join(', ')}.` : `${b.key} emits ${ev}; nothing handles it yet.`);
    }
    for (const r of s.reads) {
      if (kinds.has(r)) links.push(`${b.key} reads ${r} nodes through \`ctx.nearest("${r}")\`${fieldsOf(r) ? ` (fields: ${fieldsOf(r)})` : ''}.`);
      else if (node.fields.some((f) => f.key === r && f.type === 'nodeRef')) links.push(`${b.key} reads \`${r}\`, a reference to another node: \`ctx.get("${r}")\`.`);
    }
  }
  return links;
}

interface Tracked {
  kind: string;
  brief: BehaviorBrief;
  /** Written by an agent this job (vs kept from the last ship). */
  written: boolean;
  /** Dropped from the build after failing to compile. */
  dropped: boolean;
  /** Moved from this key (its class was renamed): code and history carry over. */
  from?: string;
  report: string[];
  /** Its problems are the contract's (load errors), so no agent can fix them. */
  contract?: boolean;
}

const CONTRACT_PROBLEM = 'contract problem, fix it in the editor';

export class Orchestrator {
  readonly ws: Workspace;
  private busy = false;
  /** Records each agent a ship starts (set per ship, so failed agents' tokens are still counted). */
  private track: (a: NodeAgent) => void = () => {};

  constructor(private opts: OrchestratorOptions) {
    this.ws = new Workspace(opts.engine, opts.stageDir, opts.targetDir);
  }

  get running(): boolean {
    return this.busy;
  }

  plan(req: ShipRequest, lock: Lock = this.ws.readLock()): ShipPlan {
    const nodes: NodePlan[] = [];
    const inRequest = new Set(req.nodes.flatMap((n) => n.behaviors.map((b) => b.key)));
    const movedAway = new Set<string>();
    for (const n of req.nodes) {
      const mod = moduleName(n.kind);
      const ops: PlanOp[] = n.behaviors.map((b) => {
        const e = lock.behaviors[b.key];
        const file = this.ws.read(mod, b.fn, 'engine');
        if (!e || file === null) {
          // A renamed class: its verified code moves over unless what it relies on changed too.
          const from = movedFrom(lock, b.key, b.hash, (k) => inRequest.has(k) || movedAway.has(k), req.project);
          const old = from ? lock.behaviors[from] : undefined;
          if (from && old && this.ws.read(moduleName(from.split('.')[0]), fnName(from), 'engine') !== null) {
            const oldDeps = depsFor(old, req.project);
            const was = oldDeps && { ...oldDeps, chain: [n.kind, ...oldDeps.chain.slice(1)] };
            const changes = depsChanges(was, b.deps);
            if (!changes.length) {
              movedAway.add(from);
              return { key: b.key, op: 'move', from, reason: `${from.split('.')[0]} was renamed to ${n.kind}; its verified code moves here` };
            }
          }
          return { key: b.key, op: 'implement', reason: 'not shipped yet' };
        }
        if (e.hash !== b.hash) return { key: b.key, op: 'reimplement', reason: 'contract changed since it was shipped' };
        const changes = depsChanges(depsFor(e, req.project), b.deps);
        if (changes.length) return { key: b.key, op: 'reimplement', reason: changes.join('; ') };
        if (e.status === 'failing') return { key: b.key, op: 'retry', reason: 'last ship was not verified' };
        if (e.code && hash(file) !== e.code) return { key: b.key, op: 'keep', reason: 'edited outside Ship; this ship re-verifies it' };
        return { key: b.key, op: 'keep', reason: 'up to date' };
      });
      nodes.push({ kind: n.kind, agent: ops.some((o) => o.op !== 'keep' && o.op !== 'move'), ops, links: mapLinks(n, req) });
    }
    for (const key of Object.keys(lock.behaviors)) {
      if (inRequest.has(key) || movedAway.has(key)) continue;
      // Another project ships it too: not this ship's to retire (the crate is shared).
      if (ownedElsewhere(lock.behaviors[key], req.project)) continue;
      const kind = key.split('.')[0];
      let np = nodes.find((p) => p.kind === kind);
      if (!np) nodes.push((np = { kind, agent: false, ops: [], links: [] }));
      np.ops.push({ key, op: 'retire', reason: 'behavior no longer exists' });
    }
    const work = nodes.reduce((s, p) => s + p.ops.filter((o) => o.op !== 'keep' && o.op !== 'retire').length, 0);
    return { nodes, work };
  }

  async ship(req: ShipRequest, emit: (e: ShipEvent) => void = () => {}): Promise<ShipResult> {
    if (this.busy) throw new Error('a ship is already running');
    this.busy = true;
    const agents = new Map<string, NodeAgent>();
    let rounds = 0;
    // Every agent that ran, including ones that failed (their tokens were still spent).
    const ran: NodeAgent[] = [];
    this.track = (a) => ran.push(a);
    const done = (r: Omit<ShipResult, 'agent' | 'tokens' | 'rounds'>): ShipResult => {
      const tokens = { input: 0, output: 0 };
      const tokensByModel: Record<string, { input: number; output: number }> = {};
      for (const a of ran) {
        tokens.input += a.usage.input;
        tokens.output += a.usage.output;
        for (const [m, u] of Object.entries(a.usageByModel ?? {})) {
          const t = (tokensByModel[m] ??= { input: 0, output: 0 });
          t.input += u.input;
          t.output += u.output;
        }
      }
      const result: ShipResult = { ...r, agent: this.opts.agentName, tokens, ...(Object.keys(tokensByModel).length ? { tokensByModel } : {}), rounds };
      emit({ type: 'done', result });
      return result;
    };
    try {
      return await this.run(req, emit, agents, (n) => (rounds = n), done);
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      // What agents already wrote is saved (Drafts): say so, so nobody fears paying twice.
      return done({ ok: false, behaviors: [], error: agents.size ? `${why}\n\nThe agents' drafts are saved: shipping again for the same contracts reuses them instead of asking the model again.` : why });
    } finally {
      this.busy = false;
    }
  }

  private async run(req: ShipRequest, emit: (e: ShipEvent) => void, agents: Map<string, NodeAgent>, setRounds: (n: number) => void, done: (r: Omit<ShipResult, 'agent' | 'tokens' | 'rounds'>) => ShipResult): Promise<ShipResult> {
    const ws = this.ws;
    const lock = ws.readLock();
    const plan = this.plan(req, lock);
    emit({ type: 'plan', plan });
    const state = (kind: string, s: AgentState, detail?: string) => emit({ type: 'agent', kind, state: s, detail });
    const log = (text: string, kind?: string) => emit({ type: 'log', kind, text });

    ws.prepare();
    log(`Staged the engine at ${ws.stage}`);
    // The agents' `check` tool. Warm it now (copy + compile the kernel) while agents write their first drafts.
    const checker = this.opts.checks === false || this.opts.agentName !== 'claude' ? null : new Checker(this.opts.engine, this.opts.checkDir, this.opts.checkTargetDir);
    checker?.warm().catch(() => undefined);

    // Every behavior in the request, tracked through the job.
    const tracked = new Map<string, Tracked>();
    const nodeOf = new Map(req.nodes.map((n) => [n.kind, n]));
    for (const np of plan.nodes) {
      for (const op of np.ops) {
        if (op.op === 'retire') continue;
        const brief = nodeOf.get(np.kind)!.behaviors.find((b) => b.key === op.key)!;
        const kept = op.op === 'keep';
        tracked.set(op.key, { kind: np.kind, brief, written: false, dropped: !kept, report: [] });
        if (op.op === 'move' && op.from) {
          const oldFn = fnName(op.from);
          const src = ws.read(moduleName(op.from.split('.')[0]), oldFn, 'engine');
          if (src === null) continue;
          const body = agentCode(src).replace(new RegExp(`\\b${oldFn}\\b`, 'g'), brief.fn);
          ws.write(ws.rel(moduleName(np.kind), brief.fn), behaviorFile(np.kind, brief, body, lock.behaviors[op.from]?.by ?? this.opts.agentName));
          tracked.set(op.key, { kind: np.kind, brief, written: false, dropped: false, report: [], from: op.from });
          log(`Moved ${op.from} → ${op.key}`, np.kind);
        }
      }
    }
    const byFile = new Map([...tracked.values()].map((t) => [ws.rel(moduleName(t.kind), t.brief.fn), t]));
    // Behaviors other projects ship, untouched by this one: their generated rows carry over.
    const moved = new Set([...tracked.values()].flatMap((t) => (t.from ? [t.from] : [])));
    const others: ShippedRow[] = [];
    for (const [key, e] of Object.entries(lock.behaviors)) {
      if (tracked.has(key) || moved.has(key) || !ownedElsewhere(e, req.project)) continue;
      const mod = join(this.opts.engine, 'crates/behaviors/src/nodes', moduleName(key.slice(0, key.indexOf('.'))), 'mod.rs');
      const row = existsSync(mod) ? shippedRows(readFileSync(mod, 'utf8')).get(key) : undefined;
      if (row) others.push(row);
    }

    const drafts = new Drafts(this.opts.draftsDir ?? join(this.opts.engine, 'target', 'ship-drafts'));
    const apply = (kind: string, keys: string[], sub: Submission) => {
      if (sub.notes) log(sub.notes, kind);
      for (const key of keys) {
        const t = tracked.get(key)!;
        const code = sub.code[key];
        if (!code?.trim()) {
          t.report = ['the agent did not return code for this behavior'];
          continue;
        }
        ws.write(ws.rel(moduleName(kind), t.brief.fn), behaviorFile(kind, t.brief, code, this.opts.agentName));
        drafts.save(key, t.brief.hash, code);
        t.written = true;
        t.dropped = false;
        t.report = [];
      }
    };

    // ── Dispatch: one agent per node with work ──
    const working = plan.nodes.filter((p) => p.agent);
    const assigned = new Map<string, string[]>();
    working.forEach((p) => state(p.kind, 'queued'));
    await pool(working, this.opts.concurrency ?? 4, async (np) => {
      const node = nodeOf.get(np.kind)!;
      const mod = moduleName(np.kind);
      const implement: BehaviorTask[] = np.ops
        .filter((o) => o.op !== 'keep' && o.op !== 'retire' && o.op !== 'move')
        .map((o) => {
          const brief = node.behaviors.find((b) => b.key === o.key)!;
          const prev = ws.read(mod, brief.fn, 'engine');
          return { brief, op: o.op, reason: o.reason, previous: prev ? agentCode(prev) : undefined, report: lock.behaviors[o.key]?.report };
        });
      const keys = implement.map((t) => t.brief.key);
      assigned.set(np.kind, keys);
      const agent = this.opts.makeAgent(np.kind);
      agents.set(np.kind, agent);
      this.track(agent);
      state(np.kind, 'writing', `${keys.length} behavior${keys.length === 1 ? '' : 's'}${modelTag(agent)}`);
      try {
        const briefs = new Map(implement.map((t) => [t.brief.key, t.brief]));
        const check = checker
          ? async (code: Record<string, string>) => {
              const unknown = Object.keys(code).filter((k) => !briefs.has(k));
              if (unknown.length) return `Not yours to check: ${unknown.join(', ')}. You were asked to implement ${[...briefs.keys()].join(', ')}.`;
              const r = await checker.check(np.kind, Object.entries(code).map(([k, c]) => ({ brief: briefs.get(k)!, code: c })));
              const bad = [...r.byKey].map(([k, errs]) => `${k}:\n${errs.map((e) => clip(e)).join('\n\n')}`);
              if (r.other.length) bad.push(`Errors outside your files (likely a header or signature mismatch, e.g. a wrong function name):\n${clip(r.other.join('\n\n'))}`);
              log(`Checked ${Object.keys(code).join(', ')}: ${bad.length ? `${r.byKey.size + (r.other.length ? 1 : 0)} with errors` : 'compiles'}`, np.kind);
              return bad.length ? bad.join('\n\n') : 'ok';
            }
          : undefined;
        const saved = Object.fromEntries(implement.flatMap((t) => {
          const d = drafts.load(t.brief.key, t.brief.hash);
          return d ? [[t.brief.key, d]] : [];
        }));
        if (Object.keys(saved).length) log(`Unverified drafts from a ship that stopped early: ${Object.keys(saved).join(', ')}${Object.keys(saved).length === keys.length ? ' (reused, no model call)' : ''}`, np.kind);
        const task: AgentTask = { node, implement, links: np.links, check, ...(Object.keys(saved).length ? { drafts: saved } : {}) };
        apply(np.kind, keys, await agent.implement(task));
        state(np.kind, 'integrating');
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        for (const k of keys) tracked.get(k)!.report = [`agent failed: ${why}`];
        agents.delete(np.kind);
        state(np.kind, 'failed', why);
      }
    });

    // ── Integrate → build → verify, routing problems back to their agents ──
    const maxRounds = this.opts.maxRounds ?? 2;
    let round = 0;
    let report: VerifyReport | null = null;
    for (let guard = 0; guard < 20; guard++) {
      const live = [...tracked.values()].filter((t) => !t.dropped);
      this.writeModules(live, others);
      log(`Building ${live.length} behaviors…`);
      const build = await ws.build();

      if (!build.ok) {
        if (build.other.length) {
          // Not attributable to one agent: generated code or the toolchain. Abort without committing.
          throw new Error(`build failed outside agent code:\n${clip(build.other.join('\n\n'))}`);
        }
        const broken = new Map<string, Tracked[]>();
        for (const [file, errs] of build.byFile) {
          const t = byFile.get(file);
          if (!t) continue;
          t.report = errs.map((e) => `compile error: ${e}`);
          broken.set(t.kind, [...(broken.get(t.kind) ?? []), t]);
        }
        const fixable = [...broken.keys()].filter((k) => agents.has(k));
        if (round < maxRounds && fixable.length) {
          round++;
          setRounds(round);
          await this.fixRound(fixable, broken, agents, assigned, apply, state, (t) => `Compile errors in ${t.brief.key} (${ws.rel(moduleName(t.kind), t.brief.fn)}):\n${t.report.map((r) => clip(r.replace(/^compile error: /, ''))).join('\n\n')}`);
          continue;
        }
        // Out of rounds: drop what doesn't compile, so the rest still ships.
        for (const ts of broken.values()) for (const t of ts) t.dropped = true;
        log(`Dropped ${[...broken.values()].flat().map((t) => t.brief.key).join(', ')} (doesn't compile)`);
        continue;
      }

      for (const k of agents.keys()) state(k, 'verifying');
      report = await ws.verify(req.scenes, req.clips);
      const problems = this.problems(report, tracked);
      const fixable = [...problems.keys()].filter((k) => agents.has(k));
      if (round < maxRounds && fixable.length) {
        round++;
        setRounds(round);
        await this.fixRound(fixable, problems, agents, assigned, apply, state, (t) => `Verification of ${t.brief.key}:\n${t.report.map((r) => `- ${r}`).join('\n')}`);
        continue;
      }
      break;
    }
    if (!report) throw new Error('nothing could be built');

    // ── Failing code never ships ──
    // A behavior that failed (compile errors, faults, broken checkpoints, an agent that gave
    // up) keeps its last verified version: the engine's code, signature row and lock entry
    // from before this ship, with this attempt's report alongside. One that was never
    // verified stays unimplemented, so the engine runs nothing for it.
    const restored: ShippedRow[] = [];
    const kept = new Map<string, LockEntry>();
    let rebuild = false;
    for (const t of tracked.values()) {
      if (!t.dropped && !t.report.length) continue;
      if (!t.dropped) {
        t.dropped = true;
        rebuild = true;
      }
      const prev = lock.behaviors[t.brief.key];
      const mod = moduleName(t.kind);
      const old = ws.read(mod, t.brief.fn, 'engine');
      const engineMod = join(this.opts.engine, 'crates/behaviors/src/nodes', mod, 'mod.rs');
      const row = old !== null && prev?.status === 'verified' && (!prev.code || hash(old) === prev.code) && existsSync(engineMod) ? shippedRows(readFileSync(engineMod, 'utf8')).get(t.brief.key) : undefined;
      if (row && prev) {
        ws.write(ws.rel(mod, t.brief.fn), old!);
        restored.push(row);
        kept.set(t.brief.key, prev);
        rebuild = true;
        log(`${t.brief.key} failed; its last verified version stays in the engine.`, t.kind);
      }
    }
    if (rebuild) {
      this.writeModules([...tracked.values()].filter((t) => !t.dropped), [...others, ...restored]);
      const b = await ws.build();
      if (!b.ok) throw new Error(`the build with failing behaviors taken out doesn't compile, so nothing was committed:\n${clip([...b.other, ...[...b.byFile.values()].flat()].join('\n\n'))}`);
    }

    // Verification only runs behaviors that something in a stage has. Say so when new code never ran.
    const placed = new Set<string>();
    for (const sc of req.scenes) {
      try {
        // A node's forms count: verification also plays each node wrapped as each of its forms.
        for (const e of (JSON.parse(sc.json).entities ?? []) as { chain?: string[]; forms?: { chain?: string[] }[] }[]) for (const k of [...(e.chain ?? []), ...(e.forms ?? []).flatMap((f) => f.chain ?? [])]) placed.add(k);
      } catch {
        /* unreadable scene: verification already reported it */
      }
    }
    for (const t of tracked.values()) {
      if (t.written && !t.dropped && !placed.has(t.kind)) log(`${t.brief.key} compiles, but no stage has a ${t.kind}, so verification never ran it. Place one in a stage and ship again to test it.`, t.kind);
    }
    // Placed, but no script made it run (an event nothing sent, a touch nothing made, a form never taken).
    const scenes = report.scenes.filter((s) => !s.error);
    const unexercised = new Set([...tracked.keys()].filter((k) => scenes.length > 0 && scenes.every((s) => s.unexercised?.includes(k) ?? false)));
    for (const t of tracked.values()) {
      if (t.written && !t.dropped && placed.has(t.kind) && unexercised.has(t.brief.key)) log(`${t.brief.key} compiles, but nothing in verification made it run, so its checkpoints were never tested. Its trigger may need something the input scripts don't do.`, t.kind);
    }
    // Reached only because verification sent its event itself: say so, so nobody mistakes it for play.
    const provoked = new Set(scenes.flatMap((s) => s.provoked ?? []));
    for (const t of tracked.values()) {
      if (t.written && !t.dropped && provoked.has(t.brief.key) && !unexercised.has(t.brief.key)) log(`${t.brief.key}: no scripted play sent its event, so verification sent it directly and checked what the code did.`, t.kind);
    }

    // ── Results ──
    const results: BehaviorResult[] = [];
    const now = new Date().toISOString();
    const next: Lock = { version: 1, behaviors: {} };
    for (const t of tracked.values()) {
      const prev = lock.behaviors[t.from ?? t.brief.key];
      const status = t.dropped ? 'failing' : t.report.length ? 'failing' : 'verified';
      results.push({ key: t.brief.key, status: t.dropped ? (t.written || t.report.length ? 'failing' : 'unshipped') : status, report: t.report, ...(status === 'verified' && unexercised.has(t.brief.key) ? { unexercised: true } : {}) });
      if (t.dropped && !t.report.length) continue;
      const file = t.dropped ? null : ws.read(moduleName(t.kind), t.brief.fn, 'stage');
      const code = file === null ? undefined : hash(file);
      const edited = !t.written && !t.from && !!prev?.code && !!code && code !== prev.code;
      if (edited) log(`${t.brief.key} was edited outside Ship; ${status === 'verified' ? 'it passed verification and is recorded as hand-written' : 'it failed verification'}.`, t.kind);
      next.behaviors[t.brief.key] = {
        hash: t.brief.hash,
        status,
        file: `engine/${ws.rel(moduleName(t.kind), t.brief.fn)}`,
        shippedAt: t.written ? now : (prev?.shippedAt ?? now),
        by: t.written ? this.opts.agentName : edited ? 'hand' : (prev?.by ?? 'reference'),
        report: t.report,
        code,
        deps: t.brief.deps,
        ...(req.project ? { depsByProject: { ...(prev?.depsByProject ?? {}), [req.project]: t.brief.deps } } : prev?.depsByProject ? { depsByProject: prev.depsByProject } : {}),
        ...(req.project ? { projects: [...new Set([...(prev?.projects ?? []), req.project])].sort() } : prev?.projects ? { projects: prev.projects } : {}),
      };
      const before = kept.get(t.brief.key);
      if (before) next.behaviors[t.brief.key] = { ...before, projects: next.behaviors[t.brief.key].projects ?? before.projects, attempt: { hash: t.brief.hash, report: t.report, at: now } };
    }
    // Other projects' behaviors stay as they were, minus this project if it dropped them.
    for (const r of others) {
      const e = lock.behaviors[r.key];
      next.behaviors[r.key] = { ...e, projects: e.projects!.filter((p) => p !== req.project) };
    }
    for (const k of agents.keys()) state(k, (assigned.get(k) ?? []).every((key) => results.find((r) => r.key === key)?.status === 'verified') ? 'done' : 'failed');

    const changed = [...tracked.values()].some((t) => t.written || !!t.from || (t.dropped && ws.read(moduleName(t.kind), t.brief.fn, 'engine'))) || plan.nodes.some((p) => p.ops.some((o) => o.op === 'retire'));
    if (changed) {
      ws.commit();
      log('Committed the staged nodes into the engine; the editor will pick up the new build.');
    }
    ws.writeLock(next);
    // Verified (passed or failed, with a report in the lock): the drafts have done their job.
    drafts.drop(tracked.keys());
    return done({ ok: results.every((r) => r.status === 'verified'), behaviors: results });
  }

  /** Regenerate every node's mod.rs and the index from what's currently live, and prune the rest. */
  private writeModules(live: Tracked[], others: ShippedRow[] = []): void {
    const byKind = new Map<string, BehaviorBrief[]>();
    for (const t of live) byKind.set(t.kind, [...(byKind.get(t.kind) ?? []), t.brief]);
    const kept = new Map<string, ShippedRow[]>();
    for (const r of others) {
      const kind = r.key.slice(0, r.key.indexOf('.'));
      kept.set(kind, [...(kept.get(kind) ?? []), r]);
      if (!byKind.has(kind)) byKind.set(kind, []);
    }
    const keep = new Map([...byKind].map(([k, bs]) => [moduleName(k), new Set([...bs.map((b) => b.fn), ...(kept.get(k) ?? []).map((r) => fnName(r.key))])]));
    this.ws.prune(keep);
    for (const [kind, briefs] of byKind) this.ws.write(`crates/behaviors/src/nodes/${moduleName(kind)}/mod.rs`, nodeModule(kind, briefs, kept.get(kind)));
    this.ws.write('crates/behaviors/src/nodes/mod.rs', nodesIndex([...byKind.keys()]));
  }

  /** Faults and checkpoint breaks from verification, grouped by node; also recorded on each behavior. */
  private problems(report: VerifyReport, tracked: Map<string, Tracked>): Map<string, Tracked[]> {
    for (const t of tracked.values()) if (!t.dropped) {
      t.report = [];
      t.contract = false;
    }
    for (const s of report.scenes) {
      if (s.error) throw new Error(`stage failed to load in verification: ${s.error}`);
      for (const d of s.diagnostics ?? []) {
        const t = tracked.get(d.behavior);
        // Load errors are about the contract and the stage, which only the developer can change.
        if (t && d.level === 'error') {
          t.report.push(`${CONTRACT_PROBLEM} (${d.code}): ${d.message}`);
          t.contract = true;
        }
      }
      for (const f of s.faults ?? []) {
        const t = tracked.get(f.behavior);
        if (!t) continue;
        // A checkpoint that can't be evaluated is a contract mistake, not the code's.
        if (f.kind === 'checkpoint' && f.message.startsWith("checkpoint can't be evaluated")) t.contract = true;
        const what = f.kind === 'checkpoint' ? f.message : `fault: ${f.message}`;
        const line = `${what} (stage ${s.stage}, script ${f.script}, ×${f.count}, first at tick ${f.tick})`;
        if (!t.report.includes(line)) t.report.push(line);
      }
    }
    const out = new Map<string, Tracked[]>();
    for (const t of tracked.values()) {
      // Only what the code can fix goes back to an agent.
      if (t.report.length && t.written && !t.contract) out.set(t.kind, [...(out.get(t.kind) ?? []), t]);
    }
    return out;
  }

  private async fixRound(kinds: string[], problems: Map<string, Tracked[]>, agents: Map<string, NodeAgent>, assigned: Map<string, string[]>, apply: (kind: string, keys: string[], sub: Submission) => void, state: (kind: string, s: AgentState, detail?: string) => void, describe: (t: Tracked) => string): Promise<void> {
    await pool(kinds, this.opts.concurrency ?? 4, async (kind) => {
      const agent = agents.get(kind)!;
      const ts = problems.get(kind) ?? [];
      try {
        const pending = agent.fix(ts.map(describe).join('\n\n'));
        // After fix() picks its model, so an escalation to Opus shows.
        state(kind, 'fixing', ts.map((t) => t.brief.key).join(', ') + modelTag(agent));
        apply(kind, assigned.get(kind) ?? [], await pending);
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        for (const t of ts) t.report.push(`agent failed: ${why}`);
        agents.delete(kind);
        state(kind, 'failed', why);
      }
    });
  }
}

/** ` · sonnet` / ` · opus` after an agent's status, when it runs on a model. */
function modelTag(agent: NodeAgent): string {
  const m = agent.model ? /claude-(\w+)/.exec(agent.model)?.[1] : undefined;
  return m ? ` · ${m}` : '';
}
