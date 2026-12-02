// Editor nodes → ShipRequest: what the orchestrator and its node agents see.
//
// Each class that defines behaviors becomes one NodeBrief. Its contracts travel
// as Akimbo Script (the English view of the IR), plus the signature the kernel
// will check and a hash that says whether the shipped code is still current.

import { depsChanges, fnName, movedFrom, type BehaviorBrief, type Deps, type EventBrief, type Lock, type NodeBrief, type ShipRequest, type Signature } from '../../../shared/governance';
import { contractHash, ruleList, type Behavior, type Trigger } from '../model/contracts';
import { allFields, getKind, hasKind, kindChain, syncProject } from '../model/kinds';
import type { FieldDef } from '../model/types';
import type { Project } from '../model/types';
import { buildScene } from '../engine/scene';
import { eventCatalog } from '../model/events';
import { printBehavior } from '../model/script/contract';
import { ANIMATIONS } from '../components/pixelart';

function triggerSig(t: Trigger): string {
  switch (t.kind) {
    case 'event':
      return `event:${t.event}`;
    case 'touch':
      return `touch:${t.target}`;
    default:
      return t.kind;
  }
}

export function signatureOf(b: Behavior): Signature {
  return { trigger: triggerSig(b.trigger), reads: ruleList(b, 'reads'), writes: ruleList(b, 'writes'), emits: ruleList(b, 'emits') };
}

export { contractHash };

function fieldType(f: FieldDef): string {
  if (f.type === 'enum') return `enum(${(f.options ?? []).join('|')})`;
  if (f.type === 'nodeRef') return `nodeRef(${f.refKind ?? 'Node2D'})`;
  return f.type;
}

/**
 * What `b`'s code relies on outside its contract: its class chain, the fields
 * it can reach (its own class's, and those of the classes it reads or touches),
 * and the data of the events it runs on or sends.
 */
export function depsOf(project: Project, kind: string, b: Behavior): Deps {
  const fields: Record<string, string> = {};
  for (const f of allFields(kind)) fields[f.key] = fieldType(f);
  const others = new Set(ruleList(b, 'reads').filter(hasKind));
  if (b.trigger.kind === 'touch' && b.trigger.target && hasKind(b.trigger.target)) others.add(b.trigger.target);
  for (const o of others) for (const f of allFields(o)) fields[`${o}.${f.key}`] = fieldType(f);
  const names = new Set(ruleList(b, 'emits'));
  if (b.trigger.kind === 'event' && b.trigger.event) names.add(b.trigger.event);
  const events: Record<string, string> = {};
  for (const e of eventCatalog(project)) if (names.has(e.name)) events[e.name] = e.data.map((d) => `${d.key}:${d.type}`).join(', ');
  const chain = kindChain(kind);
  return { chain: chain.map((d) => d.kind), fields, events, organizers: chain.filter((d) => organizer(d.kind)).map((d) => d.kind) };
}

/** Events a node's agent needs to know: what its behaviors trigger on or emit, and what its class declares. */
function nodeEvents(project: Project, kind: string, behaviors: Behavior[]): EventBrief[] {
  const names = new Set<string>();
  for (const b of behaviors) {
    if (b.trigger.kind === 'event' && b.trigger.event) names.add(b.trigger.event);
    for (const e of ruleList(b, 'emits')) names.add(e);
  }
  for (const d of kindChain(kind)) if (d.kind === kind) for (const e of d.events ?? []) names.add(e.name);
  return eventCatalog(project)
    .filter((e) => names.has(e.name) && !e.draft)
    .map((e) => ({ name: e.name, description: e.description, data: e.data.map((d) => ({ key: d.key, type: d.type, description: d.description })) }));
}

export function buildShipRequest(project: Project): ShipRequest {
  syncProject(project);
  const nodes: NodeBrief[] = [];
  for (const [kind, all] of Object.entries(project.behaviors)) {
    // Drafts aren't real yet: no agent writes them.
    const behaviors = all.filter((b) => !b.draft);
    if (!behaviors.length) continue;
    const def = getKind(kind);
    const briefs: BehaviorBrief[] = behaviors.map((b) => {
      const key = `${kind}.${b.name}`;
      return { key, fn: fnName(key), script: printBehavior(b, kind), signature: signatureOf(b), hash: contractHash(b), deps: depsOf(project, kind, b) };
    });
    nodes.push({
      kind,
      extends: def.extends,
      description: kindChain(kind)
        .map((d) => d.description)
        .filter(Boolean)
        .join(' '),
      fields: allFields(kind).map((f) => ({ key: f.key, type: f.type, default: f.default, unit: f.unit, hint: f.hint })),
      behaviors: briefs,
      events: nodeEvents(project, kind, behaviors),
    });
  }
  const clips = Object.entries(ANIMATIONS as Record<string, Record<string, unknown>>).flatMap(([sheet, set]) => Object.keys(set).map((c) => `${sheet}@${c}`));
  return { nodes, scenes: project.stages.map((s) => ({ stage: s.name, json: buildScene(project, s) })), clips };
}

/**
 * Ship status per behavior key, derived from the lockfile: a behavior is only
 * verified if the lock says so *for its current contract*.
 */
/** An abstract class that only groups others: no fields or events of its own. */
function organizer(kind: string): boolean {
  if (!hasKind(kind)) return false;
  const d = getKind(kind);
  return !!d.abstract && d.fields.length === 0 && !(d.events?.length);
}

export function shipStatus(project: Project, lock: Lock | null): Record<string, { status: Behavior['status']; report: string[]; code?: string }> {
  syncProject(project);
  const out: Record<string, { status: Behavior['status']; report: string[]; code?: string }> = {};
  const exists = (key: string) => {
    const [kind, name] = key.split('.');
    return (project.behaviors[kind] ?? []).some((b) => b.name === name && !b.draft);
  };
  for (const [kind, behaviors] of Object.entries(project.behaviors)) {
    for (const b of behaviors) {
      if (b.draft) continue;
      const key = `${kind}.${b.name}`;
      const e = lock?.behaviors[key];
      const contract = contractHash(b);
      if (!e) {
        const from = lock ? movedFrom(lock, key, contract, exists) : undefined;
        out[key] = { status: 'unshipped', report: from ? [`${kind} was renamed: Ship moves ${from}'s verified code here (no agent needed)`] : [] };
        continue;
      }
      if (e.hash !== contract) {
        out[key] = { status: 'unshipped', report: ['contract changed since it was shipped'] };
        continue;
      }
      const changes = depsChanges(e.deps, depsOf(project, kind, b));
      out[key] = changes.length ? { status: 'unshipped', report: changes.map((c) => `${c} since it was shipped`) } : { status: e.status, report: e.report, code: e.status === 'verified' ? e.code : undefined };
    }
  }
  return out;
}
