// A whole class as Akimbo Script: what it declares, the values it starts with,
// and every behavior it actually runs (its own and inherited, minus the ones it
// switches off), exactly as the agents and the orchestrator see them.
// Read-only: the IR stays the stored form (SCRIPT.md, D12).

import { typeName } from '../typeNames';
import { ADDED_GROUP, effectiveBehaviors, getKind, kindChain, allFields } from '../kinds';
import { declared } from '../extend';
import { printBehavior } from './contract';
import type { FieldValue, Project, SceneNode } from '../types';


export function showValue(v: FieldValue | undefined): string {
  if (v === undefined || v === '') return 'none';
  if (typeof v === 'object' && 'x' in v && 'y' in v) return `(${v.x}, ${v.y})`;
  if (typeof v === 'object') return JSON.stringify(v);
  if (typeof v === 'string') return /^[\w.-]+$/.test(v) ? v : JSON.stringify(v);
  return String(v);
}

/** Which part of a class a script line belongs to (the Inspector tab it goes with). */
export type ScriptPart = 'head' | 'fields' | 'events' | 'behaviors';

export function classScript(project: Project, kind: string, node?: SceneNode): string {
  return classScriptLines(project, kind, node).map((l) => l.text).join('\n');
}

/** The script line by line, each tagged with the part of the class it shows. */
export function classScriptLines(project: Project, kind: string, node?: SceneNode): { text: string; part: ScriptPart }[] {
  const def = getKind(kind);
  const lines: { text: string; part: ScriptPart }[] = [];
  let part: ScriptPart = 'head';
  const out = { push: (...t: string[]) => t.forEach((text) => lines.push({ text, part })) };
  out.push(`class ${kind}${def.extends ? ` extends ${def.extends}` : ''}`);
  if (def.description) out.push(`  # ${def.description}`);
  part = 'fields';

  const mine = declared(project, kind);
  const builtinHere = def.fields.filter((f) => !mine.fields.some((m) => m.key === f.key));
  if (builtinHere.length) out.push(`  # ${builtinHere.length} built-in field${builtinHere.length === 1 ? '' : 's'}: ${builtinHere.map((f) => f.key).join(', ')}`);
  const inherited = kindChain(kind).slice(1).filter((d) => d.fields.length);
  if (inherited.length) out.push(`  # inherits fields from ${inherited.map((d) => `${d.kind} (${d.fields.length})`).join(', ')}`);
  // Grouped fields print under a heading comment, in the order the Inspector shows them.
  const byGroup = new Map<string, typeof mine.fields>();
  for (const f of mine.fields) byGroup.set(f.group ?? '', [...(byGroup.get(f.group ?? '') ?? []), f]);
  const loose = byGroup.get('');
  if (loose) byGroup.delete(''), byGroup.set('', loose);
  for (const [group, fields] of byGroup) {
    // Same heading as the Inspector: a built-in class lists ungrouped added fields under ADDED_GROUP.
    if (group || byGroup.size > 1) out.push(`  # ── ${group || (project.classes.some((c) => c.kind === kind) ? 'Other' : ADDED_GROUP)}`);
    for (const f of fields) out.push(`  field ${f.key}: ${typeName(f.type)}${f.unit ? ` (${f.unit})` : ''}${f.type === 'enum' && f.options?.length ? ` of ${f.options.join(' | ')}` : ''} = ${showValue(f.default)}${f.hint ? `  # ${f.hint}` : ''}`);
  }
  part = 'events';
  // Built-in events are as real as added ones: print every event this class
  // declares (getKind merges in what the developer added), then name the
  // inherited ones, the way fields do.
  for (const e of def.events ?? []) {
    out.push(`  event ${e.name}${e.data?.length ? ` with ${e.data.map((d) => `${d.key}: ${typeName(d.type)}`).join(', ')}` : ''}${e.description ? `  # ${e.description}` : ''}`);
  }
  const inheritedEvents = kindChain(kind).slice(1).filter((d) => d.events?.length);
  if (inheritedEvents.length) out.push(`  # inherits events from ${inheritedEvents.map((d) => `${d.kind} (${d.events!.map((e) => e.name).join(', ')})`).join('; ')}`);
  part = 'fields';
  const defaults = Object.entries(project.classDefaults[kind] ?? {});
  for (const [k, v] of defaults) out.push(`  starts with ${k} = ${showValue(v)}`);
  if (node) {
    const known = new Set(allFields(kind).map((f) => f.key));
    const own = Object.entries(node.values).filter(([k]) => known.has(k) && k !== 'cells');
    if (own.length) {
      out.push('');
      out.push(`instance "${node.name}"`);
      for (const [k, v] of own) out.push(`  ${k} = ${showValue(v)}`);
    }
  }

  part = 'behaviors';
  const runs = effectiveBehaviors(kind);
  if (!runs.length) {
    out.push('', `# ${kind} runs no behaviors.`);
    return lines;
  }
  for (const { behavior: b, owner } of runs) {
    out.push('');
    const status = b.status === 'verified' ? 'verified' : b.status === 'failing' ? 'failing' : b.status === 'shipping' ? 'shipping' : 'not shipped';
    out.push(`# ${owner === kind ? '' : `inherited from ${owner} · `}${status}`);
    out.push(...printBehavior(b, owner).split('\n'));
  }
  return lines;
}
