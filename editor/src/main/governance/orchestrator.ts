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

import { depsChanges, fnName, hash, movedFrom, type AgentState, type BehaviorBrief, type BehaviorResult, type Lock, type NodeBrief, type NodePlan, type PlanOp, type ShipEvent, type ShipPlan, type ShipRequest, type ShipResult } from '../../shared/governance';
import type { AgentTask, BehaviorTask, NodeAgent, Submission } from './agent';
import { agentCode, behaviorFile, moduleName, nodeModule, nodesIndex } from './rust';
import { Workspace, type VerifyReport } from './workspace';

export interface OrchestratorOptions {
  engine: string;
  agentName: 'claude' | 'stub';
  makeAgent: (kind: string) => NodeAgent;
  /** Fix rounds after the first answer (default 2). */
  maxRounds?: number;
  /** Agents working at once (default 4). */
  concurrency?: number;
  stageDir?: string;
  /** Cargo target dir for staged builds (default engine/target/governance). */
  targetDir?: string;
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
}

export class Orchestrator {
  readonly ws: Workspace;
  private busy = false;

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
          const from = movedFrom(lock, b.key, b.hash, (k) => inRequest.has(k) || movedAway.has(k));
          const old = from ? lock.behaviors[from] : undefined;
          if (from && old && this.ws.read(moduleName(from.split('.')[0]), fnName(from), 'engine') !== null) {
            const was = old.deps && { ...old.deps, chain: [n.kind, ...old.deps.chain.slice(1)] };
            const changes = depsChanges(was, b.deps);
            if (!changes.length) {
              movedAway.add(from);
              return { key: b.key, op: 'move', from, reason: `${from.split('.')[0]} was renamed to ${n.kind}; its verified code moves here` };
            }
          }
          return { key: b.key, op: 'implement', reason: 'not shipped yet' };
        }
        if (e.hash !== b.hash) return { key: b.key, op: 'reimplement', reason: 'contract changed since it was shipped' };
        const changes = depsChanges(e.deps, b.deps);
        if (changes.length) return { key: b.key, op: 'reimplement', reason: changes.join('; ') };
        if (e.status === 'failing') return { key: b.key, op: 'retry', reason: 'last ship was not verified' };
        if (e.code && hash(file) !== e.code) return { key: b.key, op: 'keep', reason: 'edited outside Ship; this ship re-verifies it' };
        return { key: b.key, op: 'keep', reason: 'up to date' };
      });
      nodes.push({ kind: n.kind, agent: ops.some((o) => o.op !== 'keep' && o.op !== 'move'), ops, links: mapLinks(n, req) });
    }
    for (const key of Object.keys(lock.behaviors)) {
      if (inRequest.has(key) || movedAway.has(key)) continue;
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
    const done = (r: Omit<ShipResult, 'agent' | 'tokens' | 'rounds'>): ShipResult => {
      const tokens = { input: 0, output: 0 };
      for (const a of agents.values()) {
        tokens.input += a.usage.input;
        tokens.output += a.usage.output;
      }
      const result: ShipResult = { ...r, agent: this.opts.agentName, tokens, rounds };
      emit({ type: 'done', result });
      return result;
    };
    try {
      return await this.run(req, emit, agents, (n) => (rounds = n), done);
    } catch (e) {
      return done({ ok: false, behaviors: [], error: e instanceof Error ? e.message : String(e) });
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
      state(np.kind, 'writing', `${keys.length} behavior${keys.length === 1 ? '' : 's'}`);
      try {
        const task: AgentTask = { node, implement, links: np.links };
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
      this.writeModules(live);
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

    // Verification only runs behaviors that something in a stage has. Say so when new code never ran.
    const placed = new Set<string>();
    for (const sc of req.scenes) {
      try {
        for (const e of (JSON.parse(sc.json).entities ?? []) as { chain?: string[] }[]) for (const k of e.chain ?? []) placed.add(k);
      } catch {
        /* unreadable scene: verification already reported it */
      }
    }
    for (const t of tracked.values()) {
      if (t.written && !t.dropped && !placed.has(t.kind)) log(`${t.brief.key} compiles, but no stage has a ${t.kind}, so verification never ran it. Place one in a stage and ship again to test it.`, t.kind);
    }

    // ── Results ──
    const results: BehaviorResult[] = [];
    const now = new Date().toISOString();
    const next: Lock = { version: 1, behaviors: {} };
    for (const t of tracked.values()) {
      const prev = lock.behaviors[t.from ?? t.brief.key];
      const status = t.dropped ? 'failing' : t.report.length ? 'failing' : 'verified';
      results.push({ key: t.brief.key, status: t.dropped ? (t.written || t.report.length ? 'failing' : 'unshipped') : status, report: t.report });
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
      };
    }
    for (const k of agents.keys()) state(k, (assigned.get(k) ?? []).every((key) => next.behaviors[key]?.status === 'verified') ? 'done' : 'failed');

    const changed = [...tracked.values()].some((t) => t.written || !!t.from || (t.dropped && ws.read(moduleName(t.kind), t.brief.fn, 'engine'))) || plan.nodes.some((p) => p.ops.some((o) => o.op === 'retire'));
    if (changed) {
      ws.commit();
      log('Committed the staged nodes into the engine; the editor will pick up the new build.');
    }
    ws.writeLock(next);
    return done({ ok: results.every((r) => r.status === 'verified'), behaviors: results });
  }

  /** Regenerate every node's mod.rs and the index from what's currently live, and prune the rest. */
  private writeModules(live: Tracked[]): void {
    const byKind = new Map<string, BehaviorBrief[]>();
    for (const t of live) byKind.set(t.kind, [...(byKind.get(t.kind) ?? []), t.brief]);
    const keep = new Map([...byKind].map(([k, bs]) => [moduleName(k), new Set(bs.map((b) => b.fn))]));
    this.ws.prune(keep);
    for (const [kind, briefs] of byKind) this.ws.write(`crates/behaviors/src/nodes/${moduleName(kind)}/mod.rs`, nodeModule(kind, briefs));
    this.ws.write('crates/behaviors/src/nodes/mod.rs', nodesIndex([...byKind.keys()]));
  }

  /** Faults and checkpoint breaks from verification, grouped by node; also recorded on each behavior. */
  private problems(report: VerifyReport, tracked: Map<string, Tracked>): Map<string, Tracked[]> {
    for (const t of tracked.values()) if (!t.dropped) t.report = [];
    for (const s of report.scenes) {
      if (s.error) throw new Error(`stage failed to load in verification: ${s.error}`);
      for (const d of s.diagnostics ?? []) {
        const t = tracked.get(d.behavior);
        if (t && d.level === 'error') t.report.push(`contract (${d.code}): ${d.message}`);
      }
      for (const f of s.faults ?? []) {
        const t = tracked.get(f.behavior);
        if (!t) continue;
        const what = f.kind === 'checkpoint' ? f.message : `fault: ${f.message}`;
        const line = `${what} (stage ${s.stage}, script ${f.script}, ×${f.count}, first at tick ${f.tick})`;
        if (!t.report.includes(line)) t.report.push(line);
      }
    }
    const out = new Map<string, Tracked[]>();
    for (const t of tracked.values()) {
      if (t.report.length && t.written) out.set(t.kind, [...(out.get(t.kind) ?? []), t]);
    }
    return out;
  }

  private async fixRound(kinds: string[], problems: Map<string, Tracked[]>, agents: Map<string, NodeAgent>, assigned: Map<string, string[]>, apply: (kind: string, keys: string[], sub: Submission) => void, state: (kind: string, s: AgentState, detail?: string) => void, describe: (t: Tracked) => string): Promise<void> {
    await pool(kinds, this.opts.concurrency ?? 4, async (kind) => {
      const agent = agents.get(kind)!;
      const ts = problems.get(kind) ?? [];
      state(kind, 'fixing', ts.map((t) => t.brief.key).join(', '));
      try {
        apply(kind, assigned.get(kind) ?? [], await agent.fix(ts.map(describe).join('\n\n')));
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        for (const t of ts) t.report.push(`agent failed: ${why}`);
        agents.delete(kind);
        state(kind, 'failed', why);
      }
    });
  }
}
