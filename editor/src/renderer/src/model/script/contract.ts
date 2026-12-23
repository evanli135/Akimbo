// Akimbo Script: behaviors as English sentences (SCRIPT.md).
//
//   behavior Jump
//     runs every tick
//     reads Keyboard.jump
//     writes velocity.y
//     always velocity.y is at least -20
//     goal in jump_once: jumps between 3 and 4 tiles high
//     intent: Variable-height jump; release early to cut it short.
//
// The script is a lossless, editable *view* of the Contract IR (CONTRACTS.md D12):
// printBehavior(IR) → text, parseBehavior(text) → IR. Each line is one sentence,
// and each sentence is one Inspector row.
//
// Rule, checkpoint and goal sentences aren't hard-coded. They come from the item
// registry's templates (contracts.ts), so registering a new item type gives it
// a sentence form for free.

import { behavior as makeBehavior, item, itemDefs, parseRecipient, recipientLabel, unitFor, type Behavior, type ContractItem, type ItemDef, type ParamValue, type Section, type SlotDef, type Trigger } from '../contracts';
import { ScriptError, canonicalExpr, parseExpr, printExpr } from './expr';

export interface ScriptIssue {
  /** 1-based line number. */
  line: number;
  message: string;
  /** A sentence shape that was probably meant. */
  hint?: string;
}

export interface ParsedBehavior {
  behavior: Behavior;
  /** `Owner` from a `behavior Owner.Name` header, if given. */
  owner?: string;
  issues: ScriptIssue[];
}

// ── Values ───────────────────────────────────────────────────────────────────

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/;

function fmtNum(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(6)));
}


function printSlot(slot: SlotDef, v: ParamValue | undefined): string {
  const value = v ?? slot.default;
  switch (slot.type) {
    case 'fieldList':
    case 'targetList':
    case 'eventList':
    case 'classList': {
      const xs = (value as string[]) ?? [];
      return xs.length ? xs.join(', ') : 'nothing';
    }
    case 'number':
      return `${fmtNum(Number(value))}${slot.unit ? ` ${unitFor(slot, value)}` : ''}`;
    case 'bool':
      return value ? 'yes' : 'no';
    case 'expr':
      return canonicalExpr(String(value)) ?? String(value);
    case 'recipient':
      return recipientLabel(String(value));
    default:
      return String(value);
  }
}

/** Parse one slot's text. Throws with a readable message. */
function parseSlot(slot: SlotDef, raw: string): ParamValue {
  const s = raw.trim();
  switch (slot.type) {
    case 'fieldList':
    case 'targetList':
    case 'eventList':
    case 'classList': {
      if (s === 'nothing') return [];
      const xs = s.split(/\s*,\s*(?:and\s+)?|\s+and\s+/).filter(Boolean);
      const bad = xs.find((x) => !IDENT.test(x));
      if (bad) throw new Error(`\`${bad}\` isn't a name`);
      return xs;
    }
    case 'number': {
      const m = /^(-?\d+(?:\.\d+)?)\s*([a-z]+)?$/i.exec(s);
      if (!m) throw new Error(`\`${s}\` isn't a number`);
      const unit = m[2]?.toLowerCase();
      if (unit) {
        const seconds = ['s', 'sec', 'secs', 'second', 'seconds'];
        const own = slot.unit?.split('|') ?? [];
        const fine = slot.unit === 's' ? seconds.includes(unit) : [...own, 'tile', 'tiles', 'ops'].includes(unit);
        if (!fine) throw new Error(`\`${unit}\` isn't a unit here${slot.unit ? ` (use ${own[own.length - 1]})` : ''}`);
      }
      return Number(m[1]);
    }
    case 'bool':
      if (/^(yes|true|on)$/i.test(s)) return true;
      if (/^(no|false|off)$/i.test(s)) return false;
      throw new Error(`\`${s}\` should be yes or no`);
    case 'expr':
      try {
        return printExpr(parseExpr(s));
      } catch (e) {
        throw new Error(e instanceof ScriptError ? `in \`${s}\`: ${e.message}` : String(e));
      }
    case 'text':
      return s;
    case 'recipient': {
      const r = parseRecipient(s);
      if (!r) throw new Error(`\`${s}\` isn't someone to send to (itself, the touched node, the sender, its <field>, any <Class>)`);
      return r;
    }
    default:
      if (!IDENT.test(s)) throw new Error(`\`${s}\` isn't a name`);
      return s;
  }
}

// ── Templates → matchers ─────────────────────────────────────────────────────

interface Matcher {
  def: ItemDef;
  re: RegExp;
  slots: SlotDef[];
  /** The template's literal words, for "did you mean" hints. */
  words: string[];
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matcherFor(def: ItemDef, template = def.template): Matcher {
  // "keeps {field} between {min} and {max}" → ^keeps\s+(.+?)\s+between\s+(.+?)\s+and\s+(.+?)$
  const parts = template.split(/\{(\w+)\}/);
  const slots: SlotDef[] = [];
  const pieces: string[] = [];
  parts.forEach((p, i) => {
    if (i % 2 === 1) {
      const slot = def.slots.find((s) => s.key === p);
      if (slot) slots.push(slot);
      pieces.push('(.+?)');
    } else {
      // A comma in the template is optional when typing (`spawns Arrow up to 4`).
      pieces.push(...p.trim().split(/\s+/).filter(Boolean).map((w) => escape(w).replace(/^,$/, ',?')));
    }
  });
  const words = parts.filter((_, i) => i % 2 === 0).join(' ').toLowerCase().split(/\W+/).filter(Boolean);
  return { def, re: new RegExp(`^${pieces.join('\\s+')}$`.replace(/\(\.\+\?\)\\s\+,\?/g, '(.+?),?'), 'i'), slots, words };
}

/** A printable template for hints: `keeps {field} between {min} and {max}`. */
function shape(def: ItemDef, goal: boolean): string {
  return (goal ? 'goal in <scenario>: ' : '') + def.template;
}

function matchers(section: Section): Matcher[] {
  return itemDefs(section).flatMap((d) => [matcherFor(d), ...(d.aliases ?? []).map((a) => matcherFor(d, a))]);
}

/**
 * Sentences people reach for that rules can't express, with the reason and
 * what to do instead. Rules only ever limit a behavior.
 */
const RULE_NEAR_MISSES: { re: RegExp; error: string; hint?: string }[] = [
  {
    re: /^runs\s+(at\s+least|every|more|again|always)\b/i,
    error: 'Rules can only hold a behavior back, not make it run. How often it runs is its trigger',
    hint: 'runs every 0.5 s',
  },
  {
    re: /\b(must|has to|always)\b.*\b(run|happen|fire|emit|spawn)/i,
    error: 'Rules can only hold a behavior back. To require that something happens, add a checkpoint instead',
    hint: 'after running, …',
  },
];

/** Same word, allowing a small typo (`betwen` ~ `between`, `keep` ~ `keeps`). */
function near(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4) return false;
  if (a.startsWith(b) || b.startsWith(a)) return true;
  // Levenshtein ≤ 2
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length] <= 2;
}

/** The template whose words best cover the line, for "did you mean" hints. */
function closest(line: string, ms: Matcher[]): Matcher | undefined {
  const words = line.toLowerCase().split(/\W+/).filter(Boolean);
  let best: Matcher | undefined;
  let score = 0;
  for (const m of ms) {
    const s = m.words.filter((w) => words.some((x) => near(x, w))).length / Math.max(1, m.words.length);
    if (s > score) {
      score = s;
      best = m;
    }
  }
  return score >= 0.5 ? best : undefined;
}

/** Try every template of the given sections; the first that matches with valid slots wins. */
function matchItem(text: string, ms: Matcher[]): { item: ContractItem; def: ItemDef } | { error: string } | null {
  let firstError: string | null = null;
  for (const m of ms) {
    const r = m.re.exec(text.trim());
    if (!r) continue;
    try {
      const params: Record<string, ParamValue> = {};
      m.slots.forEach((slot, i) => (params[slot.key] = parseSlot(slot, r[i + 1])));
      return { item: item(m.def.type, params), def: m.def };
    } catch (e) {
      firstError ??= `${m.def.label}: ${(e as Error).message}`;
    }
  }
  return firstError ? { error: firstError } : null;
}

function printItem(it: ContractItem, def: ItemDef): string {
  return def.template.replace(/\{(\w+)\}/g, (_, key: string) => {
    const slot = def.slots.find((s) => s.key === key);
    return slot ? printSlot(slot, it.params[key]) : `{${key}}`;
  });
}

// ── Triggers ─────────────────────────────────────────────────────────────────

export function printTrigger(t: Trigger): string {
  const base = printTriggerBase(t);
  return t.where?.trim() ? `${base}, only if ${canonicalExpr(t.where) ?? t.where.trim()}` : base;
}

function printTriggerBase(t: Trigger): string {
  switch (t.kind) {
    case 'tick':
      return 'runs every tick';
    case 'every':
      return `runs every ${fmtNum(t.seconds)} s`;
    case 'event':
      return `runs when ${t.event}`;
    case 'touch':
      return `runs on touching ${t.target}`;
    case 'enter':
      return 'runs when the stage starts';
  }
}

function parseTrigger(full: string): Trigger | null {
  const split = /^(.*?),\s*only\s+if\s+(.+)$/i.exec(full);
  const line = split ? split[1].trim() : full;
  const t = parseTriggerBase(line);
  if (!t || !split) return t;
  return { ...t, where: canonicalExpr(split[2]) ?? split[2].trim() };
}

function parseTriggerBase(line: string): Trigger | null {
  let m: RegExpExecArray | null;
  if (/^runs\s+every\s+tick$/i.test(line)) return { kind: 'tick' };
  if ((m = /^runs\s+every\s+(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds?)?$/i.exec(line))) return { kind: 'every', seconds: Number(m[1]) };
  if (/^runs\s+when\s+the\s+stage\s+starts$/i.test(line)) return { kind: 'enter' };
  if ((m = /^runs\s+when\s+([A-Za-z_][\w.]*)$/i.exec(line))) return { kind: 'event', event: m[1] };
  if ((m = /^runs\s+on\s+touching\s+(?:an?\s+)?([A-Za-z_]\w*)$/i.exec(line))) return { kind: 'touch', target: m[1] };
  return null;
}

const TRIGGER_SHAPES = ['runs every tick', 'runs every <seconds> s', 'runs when <Event>', 'runs on touching <Class>', 'runs when the stage starts', '… , only if <condition>'];

// ── Behavior ─────────────────────────────────────────────────────────────────

function printGoal(it: ContractItem, def: ItemDef): string {
  const scenario = String(it.params.scenario ?? 'auto');
  const extras: string[] = [];
  const weight = Number(it.params.weight ?? 1);
  if (weight !== 1) extras.push(`weight ${fmtNum(weight)}`);
  if (it.params.required) extras.push('required');
  return `goal in ${scenario}: ${printItem(it, def)}${extras.map((x) => `, ${x}`).join('')}`;
}

/** Canonical script for one behavior. */
export function printBehavior(b: Behavior, owner?: string): string {
  const defs = new Map([...itemDefs('rule'), ...itemDefs('check'), ...itemDefs('goal')].map((d) => [d.type, d]));
  const lines = [`behavior ${owner ? `${owner}.` : ''}${b.name}`, `  ${printTrigger(b.trigger)}`];
  const each = (xs: ContractItem[], fmt: (it: ContractItem, d: ItemDef) => string) => {
    for (const it of xs) {
      const d = defs.get(it.type);
      lines.push(d ? `  ${fmt(it, d)}` : `  # unsupported item \`${it.type}\` (kept out of the script)`);
    }
  };
  each(b.rules, printItem);
  each(b.checks, printItem);
  each(b.goals, printGoal);
  if (b.intent.trim()) lines.push(`  intent: ${b.intent.replace(/\s*\n\s*/g, ' ').trim()}`);
  return lines.join('\n');
}

/**
 * Parse one behavior block. Always returns a behavior (best effort) plus any
 * issues; lines that don't parse are skipped and reported.
 */
export function parseBehavior(src: string): ParsedBehavior {
  const issues: ScriptIssue[] = [];
  const rules = matchers('rule');
  const checks = matchers('check');
  const goals = matchers('goal');
  const out = makeBehavior('NewBehavior', { kind: 'tick' });
  let owner: string | undefined;
  let sawHeader = false;
  let sawTrigger = false;

  src.split('\n').forEach((raw, idx) => {
    const line = raw.replace(/\s+#.*$|^\s*#.*$/, '').trim();
    const n = idx + 1;
    if (!line) return;
    const issue = (message: string, hint?: string) => issues.push({ line: n, message, hint });

    // Header
    const head = /^behavior\s+(?:([A-Za-z_]\w*)\.)?([A-Za-z_]\w*)$/i.exec(line);
    if (head) {
      if (sawHeader) return issue('a script holds one behavior; this second header is ignored');
      sawHeader = true;
      owner = head[1];
      out.name = head[2];
      return;
    }
    if (!sawHeader) {
      sawHeader = true;
      issue('a behavior starts with `behavior <Name>`', 'behavior Jump');
    }

    // Intent
    const intent = /^intent\s*:?\s*(.*)$/i.exec(line);
    if (intent) {
      out.intent = intent[1].replace(/^"(.*)"$/, '$1');
      return;
    }

    // Trigger
    // A rule may also start with "runs" (`runs at most 1 time`); those aren't triggers.
    const asRule = /^runs\s/i.test(line) ? matchItem(line, rules) : null;
    if (/^runs\s/i.test(line) && !(asRule && 'item' in asRule)) {
      const t = parseTrigger(line);
      if (!t) return issue(`I don't understand \`${line}\` as a trigger`, TRIGGER_SHAPES.join(' · '));
      if (sawTrigger) issue('a behavior has one trigger; the last one wins');
      sawTrigger = true;
      out.trigger = t;
      return;
    }

    // Goal: `goal in <scenario>: <sentence>[, weight N][, required]`
    const g = /^goal(?:\s+in\s+([A-Za-z_]\w*))?\s*:\s*(.+)$/i.exec(line);
    if (g) {
      let body = g[2];
      const extras: Record<string, ParamValue> = { scenario: g[1] ?? 'auto' };
      for (let m; (m = /,\s*(weight\s+(-?\d+(?:\.\d+)?)|required)\s*$/i.exec(body)); ) {
        if (m[2] !== undefined) extras.weight = Number(m[2]);
        else extras.required = true;
        body = body.slice(0, m.index);
      }
      const r = matchItem(body, goals);
      if (r && 'item' in r) {
        out.goals.push({ ...r.item, params: { ...r.item.params, ...extras } });
        return;
      }
      const near = closest(body, goals);
      return issue(r ? r.error : `I don't know the goal \`${body}\``, near ? shape(near.def, true) : undefined);
    }

    // Rules and checkpoints
    const r = matchItem(line, [...rules, ...checks]);
    if (r && 'item' in r) {
      (r.def.section === 'rule' ? out.rules : out.checks).push(r.item);
      return;
    }
    const near = closest(line, [...rules, ...checks, ...goals]);
    issue(r ? r.error : `I don't understand \`${line}\``, near ? shape(near.def, near.def.section === 'goal') : undefined);
  });

  if (!sawTrigger) issues.push({ line: 1, message: 'no trigger given; assuming `runs every tick`', hint: TRIGGER_SHAPES.join(' · ') });
  return { behavior: out, owner, issues };
}

/**
 * Parse one rule, checkpoint or goal sentence for a given section (the
 * Inspector's "type a sentence" box). Goals may start with `in <scenario>:` or
 * `goal in <scenario>:` and end with `, weight N` / `, required`.
 */
export function parseSentence(text: string, section: Section): { item: ContractItem } | { error: string; hint?: string } {
  let body = text.trim().replace(/\.$/, '');
  const ms = matchers(section);
  if (section === 'goal') {
    const extras: Record<string, ParamValue> = {};
    const g = /^(?:goal\s+)?in\s+([A-Za-z_]\w*)\s*:\s*(.+)$/i.exec(body);
    if (g) {
      extras.scenario = g[1];
      body = g[2];
    }
    for (let m; (m = /,\s*(weight\s+(-?\d+(?:\.\d+)?)|required)\s*$/i.exec(body)); ) {
      if (m[2] !== undefined) extras.weight = Number(m[2]);
      else extras.required = true;
      body = body.slice(0, m.index);
    }
    const r = matchItem(body, ms);
    if (r && 'item' in r) return { item: { ...r.item, params: { ...r.item.params, ...extras } } };
    const near = closest(body, ms);
    return { error: r ? r.error : `I don't know the goal \`${body}\``, hint: near?.def.template };
  }
  const r = matchItem(body, ms);
  if (r && 'item' in r) return { item: r.item };
  if (section === 'rule') {
    const miss = RULE_NEAR_MISSES.find((m) => m.re.test(body));
    if (miss) return { error: miss.error, hint: miss.hint };
  }
  const near = closest(body, ms);
  return { error: r ? r.error : `I don't understand \`${body}\``, hint: near?.def.template };
}
