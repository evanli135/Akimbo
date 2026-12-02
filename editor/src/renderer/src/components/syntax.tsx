// IDE-style highlighting, in the app's own palette (see --syn-* in styles.css):
// keywords periwinkle, classes and types sky, fields light blue, events butter,
// behaviors violet, numbers peach, strings mint, comments dim.
//
//   <Script text>   a whole Akimbo Script listing
//   <Rust text>     shipped engine code
//   <Code kind?>    one inline name (`class`, `field`, `event`, …) or, with no
//                   kind, a snippet of Akimbo Script
//   <Prose text>    a description: `backticked` names become <Code>

import type { ReactNode } from 'react';
import { hasKind } from '../model/kinds';

export type SynKind = 'kw' | 'class' | 'type' | 'field' | 'event' | 'fn' | 'num' | 'str' | 'comment' | 'unit' | 'punct' | 'prose';

const span = (k: SynKind | null, text: string, key: number): ReactNode => (k ? <span key={key} className={`syn-${k}`}>{text}</span> : text);

// ── Akimbo Script ────────────────────────────────────────────────────────────

const KEYWORDS = new Set([
  'class', 'extends', 'field', 'event', 'with', 'behavior', 'instance', 'runs', 'every', 'tick', 'on', 'reads', 'writes', 'keeps', 'between',
  'and', 'or', 'not', 'always', 'goal', 'in', 'is', 'at', 'least', 'most', 'above', 'below', 'within', 'of', 'to', 'touching', 'emits',
  'only', 'if', 'required', 'weight', 'none', 'true', 'false', 'when', 'once', 'after', 'every', 'can', 'reach', 'reaches', 'stays',
]);
const TYPES = new Set(['float', 'integer', 'unsigned', 'bool', 'string', 'vec2', 'enum', 'color', 'asset', 'clip', 'bindings', 'palette']);
const UNITS = new Set(['s', 'ms', 'px', 'tiles', 'tile', 'deg', '°', '%']);
const TOKEN = /("(?:[^"\\]|\\.)*")|(-?\d+(?:\.\d+)?)|([A-Za-z_][\w]*(?:\.[A-Za-z_<>][\w<>]*)*)|(\s+)|(.)/g;

function scriptLine(line: string, keyBase: number): ReactNode[] {
  const out: ReactNode[] = [];
  let k = keyBase;
  // Whole-line comments and status marks (`# verified`).
  const lead = /^(\s*)(#.*)$/.exec(line);
  if (lead) return [lead[1], span('comment', lead[2], k)];
  // `intent:` is prose.
  const intent = /^(\s*)(intent:)(.*)$/.exec(line);
  if (intent) return [intent[1], span('kw', intent[2], k++), span('prose', intent[3], k)];
  // A trailing comment after two spaces.
  let body = line;
  let tail = '';
  const c = /\s{2}#.*$/.exec(line);
  if (c) {
    body = line.slice(0, c.index);
    tail = line.slice(c.index);
  }
  let prevWord = '';
  let prevPunct = '';
  for (const m of body.matchAll(TOKEN)) {
    const [t, str, num, word, ws] = m;
    if (ws) {
      out.push(t);
      continue;
    }
    if (str) out.push(span('str', t, k++));
    else if (num) out.push(span('num', t, k++));
    else if (word) {
      if (KEYWORDS.has(word)) out.push(span('kw', word, k++));
      else if (prevPunct === ':' && TYPES.has(word)) out.push(span('type', word, k++));
      else if (UNITS.has(word) && /^-?\d/.test(prevWord)) out.push(span('unit', word, k++));
      else {
        out.push(...dotted(word, prevWord, k));
        k += word.split('.').length * 2;
      }
      prevWord = word;
      prevPunct = '';
      continue;
    } else out.push(span(/[(),:=|›\[\]{}]/.test(t) ? 'punct' : null, t, k++));
    prevWord = str || num || '';
    prevPunct = t;
  }
  if (tail) out.push(span('comment', tail, k++));
  return out;
}

/** `Keyboard.jump.pressed`, `velocity.x`, `Player.Move`: each segment by its role. */
function dotted(word: string, prev: string, k: number): ReactNode[] {
  const parts = word.split('.');
  const out: ReactNode[] = [];
  parts.forEach((p, i) => {
    if (i) out.push(span('punct', '.', k + i * 2 - 1));
    const last = i === parts.length - 1;
    let role: SynKind;
    if (prev === 'behavior' && last && i > 0) role = 'fn';
    else if ((prev === 'event' || prev === 'on' || prev === 'emits') && last) role = /^[A-Z]/.test(p) || i > 0 ? 'event' : 'field';
    else if (/^[A-Z]/.test(p)) role = i === 0 || hasKindSafe(p) ? 'class' : 'event';
    else role = i > 0 && /^[A-Z]/.test(parts[0]) && (prev === 'on' || prev === 'emits') ? 'event' : 'field';
    out.push(span(role, p, k + i * 2));
  });
  return out;
}

function hasKindSafe(name: string): boolean {
  try {
    return hasKind(name);
  } catch {
    return false;
  }
}

/** `dim[i]` greys out line i (the parts of a class the open tab isn't about). */
export function Script({ text, dim }: { text: string; dim?: boolean[] }) {
  return <>{text.split('\n').map((line, i) => <span key={i} className={`syn-line${dim?.[i] ? ' syn-dim' : ''}`}>{scriptLine(line, i * 1000)}{'\n'}</span>)}</>;
}

// ── Rust ─────────────────────────────────────────────────────────────────────

const RUST_KW = new Set([
  'as', 'break', 'const', 'continue', 'crate', 'else', 'enum', 'false', 'fn', 'for', 'if', 'impl', 'in', 'let', 'loop', 'match', 'mod', 'move',
  'mut', 'pub', 'ref', 'return', 'self', 'Self', 'static', 'struct', 'super', 'trait', 'true', 'type', 'unsafe', 'use', 'where', 'while', 'dyn',
]);
const RUST_TYPES = new Set(['f32', 'f64', 'i32', 'i64', 'u8', 'u32', 'u64', 'usize', 'isize', 'bool', 'str', 'String', 'Option', 'Some', 'None', 'Vec', 'Ok', 'Err', 'Result']);
const RUST_TOKEN = /(\/\/.*$)|("(?:[^"\\]|\\.)*")|(\b\d[\d_]*(?:\.\d+)?(?:f32|f64|u32|i32|usize)?\b)|([A-Za-z_]\w*!?)|(\s+)|(.)/g;

function rustLine(line: string, keyBase: number): ReactNode[] {
  const out: ReactNode[] = [];
  let k = keyBase;
  let prev = '';
  const toks = [...line.matchAll(RUST_TOKEN)];
  toks.forEach((m, i) => {
    const [t, comment, str, num, word, ws] = m;
    if (ws) return void out.push(t);
    if (comment) out.push(span('comment', t, k++));
    else if (str) out.push(span('str', t, k++));
    else if (num) out.push(span('num', t, k++));
    else if (word) {
      const next = toks.slice(i + 1).find((x) => !x[5])?.[0];
      let role: SynKind | null = null;
      if (word.endsWith('!')) role = 'fn';
      else if (RUST_KW.has(word)) role = 'kw';
      else if (RUST_TYPES.has(word) || /^[A-Z]/.test(word)) role = 'class';
      else if (prev === 'fn' || next === '(') role = 'fn';
      else if (prev === '.') role = 'field';
      out.push(span(role, word, k++));
    } else out.push(span('punct', t, k++));
    prev = word || t;
  });
  return out;
}

export function Rust({ text }: { text: string }) {
  return <>{text.split('\n').map((line, i) => <span key={i} className="syn-line">{rustLine(line, i * 1000)}{'\n'}</span>)}</>;
}

// ── Inline ───────────────────────────────────────────────────────────────────

/** One name, or (with no kind) a snippet of Akimbo Script, as inline code. */
export function Code({ kind, children }: { kind?: SynKind; children: string }) {
  if (kind) return <code className={`syn-code syn-${kind}`}>{children}</code>;
  return <code className="syn-code">{scriptLine(children, 0)}</code>;
}

/** Guess what a backticked name in prose is. */
function inlineKind(t: string): SynKind | undefined {
  if (/^-?\d/.test(t)) return 'num';
  if (/^"/.test(t)) return 'str';
  if (/^[A-Z]\w*$/.test(t)) return hasKindSafe(t) ? 'class' : 'event';
  if (/^[a-z_]\w*$/.test(t)) return 'field';
  return undefined; // a snippet: tokenize it
}

/** Text with `backticked` names highlighted. */
export function Prose({ text }: { text: string | undefined }) {
  if (!text) return null;
  const parts = text.split(/(`[^`]+`)/g);
  return (
    <>
      {parts.map((p, i) => {
        if (!(p.startsWith('`') && p.endsWith('`') && p.length > 2)) return p;
        const t = p.slice(1, -1);
        return <Code key={i} kind={inlineKind(t)}>{t}</Code>;
      })}
    </>
  );
}

/** `Player.jump.pressed`: the class, then the event. */
export function EventName({ owner, name }: { owner: string; name: string }) {
  return (
    <>
      <span className="syn-class">{owner}</span>
      <span className="syn-punct">.</span>
      <span className="syn-event">{name}</span>
    </>
  );
}
