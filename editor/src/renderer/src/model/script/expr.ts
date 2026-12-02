// Akimbo Script: conditions and values (SCRIPT.md, "Conditions").
//
// English-first expressions:
//
//   velocity.y is at least -20
//   grounded or air_time is below coyote_time
//   position is within 12 of follow
//   animation is in clips
//   not require_all or all_collected
//
// Text parses into an `Expr` tree, the JSON the kernel evaluates. Printing a tree
// gives canonical English, so `velocity.y >= -20` and `velocity.y is at least -20`
// end up stored the same way. Symbols (`>=`, `!`, `&&`) are accepted as input.

export type Cmp = 'eq' | 'ne' | 'ge' | 'le' | 'gt' | 'lt';
export type Arith = 'add' | 'sub' | 'mul' | 'div';

export type Expr =
  | { k: 'num'; v: number }
  | { k: 'bool'; v: boolean }
  | { k: 'text'; v: string }
  /** A field of this node (`velocity.x`), a runtime value (`grounded`, `air_time`) or a name (`clips`). */
  | { k: 'name'; path: string }
  | { k: 'call'; fn: string; args: Expr[] }
  | { k: 'neg'; a: Expr }
  | { k: 'not'; a: Expr }
  | { k: 'and' | 'or'; a: Expr; b: Expr }
  | { k: Arith; a: Expr; b: Expr }
  | { k: Cmp; a: Expr; b: Expr }
  /** a is between lo and hi (inclusive). */
  | { k: 'between'; a: Expr; lo: Expr; hi: Expr }
  /** a is one of the values in set. */
  | { k: 'in'; a: Expr; set: Expr }
  /** distance(a, b) <= d */
  | { k: 'within'; a: Expr; d: Expr; b: Expr }
  /** overlapping a node of this class. */
  | { k: 'touching'; cls: string };

export class ScriptError extends Error {
  constructor(
    message: string,
    /** Column (0-based) in the source the error points at. */
    public col: number,
  ) {
    super(message);
  }
}

// ── Lexer ────────────────────────────────────────────────────────────────────

type Tok = { t: 'num'; v: number; at: number } | { t: 'id'; v: string; at: number } | { t: 'str'; v: string; at: number } | { t: 'op'; v: string; at: number };

const SYMBOLS = ['>=', '<=', '==', '!=', '&&', '||', '>', '<', '=', '!', '+', '-', '*', '/', '(', ')', ','];

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const num = /^\d+(\.\d+)?|^\.\d+/.exec(src.slice(i));
    if (num) {
      out.push({ t: 'num', v: Number(num[0]), at: i });
      i += num[0].length;
      continue;
    }
    const id = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*/.exec(src.slice(i));
    if (id) {
      out.push({ t: 'id', v: id[0], at: i });
      i += id[0].length;
      continue;
    }
    if (c === '"' || c === "'") {
      const end = src.indexOf(c, i + 1);
      if (end < 0) throw new ScriptError('this quote is never closed', i);
      out.push({ t: 'str', v: src.slice(i + 1, end), at: i });
      i = end + 1;
      continue;
    }
    const sym = SYMBOLS.find((s) => src.startsWith(s, i));
    if (sym) {
      out.push({ t: 'op', v: sym, at: i });
      i += sym.length;
      continue;
    }
    throw new ScriptError(`unexpected \`${c}\``, i);
  }
  return out;
}

/** Words with a meaning in conditions; they can't be field names. */
export const KEYWORDS = new Set(['and', 'or', 'not', 'is', 'at', 'least', 'most', 'above', 'below', 'between', 'in', 'within', 'of', 'touching', 'true', 'false']);

// ── Parser (precedence: or < and < not < comparison < + - < * / < unary) ──────

class Parser {
  i = 0;
  constructor(
    private toks: Tok[],
    private src: string,
  ) {}

  private peek(o = 0): Tok | undefined {
    return this.toks[this.i + o];
  }
  private at(): number {
    return this.peek()?.at ?? this.src.length;
  }
  private word(...ws: string[]): boolean {
    for (let k = 0; k < ws.length; k++) {
      const t = this.peek(k);
      if (!t || t.t !== 'id' || t.v !== ws[k]) return false;
    }
    this.i += ws.length;
    return true;
  }
  private op(...vs: string[]): string | null {
    const t = this.peek();
    if (t && t.t === 'op' && vs.includes(t.v)) {
      this.i++;
      return t.v;
    }
    return null;
  }
  private expect(what: string, ok: boolean): void {
    if (!ok) {
      const t = this.peek();
      throw new ScriptError(t ? `expected ${what}, found \`${'v' in t ? t.v : ''}\`` : `expected ${what} at the end`, this.at());
    }
  }

  done(): void {
    const t = this.peek();
    if (t) throw new ScriptError(`didn't expect \`${t.v}\` here`, t.at);
  }

  cond(): Expr {
    let a = this.conj();
    while (this.word('or') || this.op('||')) a = { k: 'or', a, b: this.conj() };
    return a;
  }
  private conj(): Expr {
    let a = this.neg();
    while (this.word('and') || this.op('&&')) a = { k: 'and', a, b: this.neg() };
    return a;
  }
  private neg(): Expr {
    if (this.word('not') || this.op('!')) return { k: 'not', a: this.neg() };
    return this.compare();
  }
  private compare(): Expr {
    const a = this.sum();
    if (this.word('is')) {
      if (this.word('at', 'least')) return { k: 'ge', a, b: this.sum() };
      if (this.word('at', 'most')) return { k: 'le', a, b: this.sum() };
      if (this.word('above')) return { k: 'gt', a, b: this.sum() };
      if (this.word('below')) return { k: 'lt', a, b: this.sum() };
      if (this.word('between')) {
        const lo = this.sum();
        this.expect('`and` (is between A and B)', this.word('and'));
        return { k: 'between', a, lo, hi: this.sum() };
      }
      if (this.word('within')) {
        const d = this.sum();
        this.expect('`of` (is within D of B)', this.word('of'));
        return { k: 'within', a, d, b: this.sum() };
      }
      if (this.word('not', 'in')) return { k: 'not', a: { k: 'in', a, set: this.sum() } };
      if (this.word('in')) return { k: 'in', a, set: this.sum() };
      if (this.word('not')) return { k: 'ne', a, b: this.sum() };
      return { k: 'eq', a, b: this.sum() };
    }
    const sym = this.op('>=', '<=', '>', '<', '==', '=', '!=');
    if (sym) {
      const k: Cmp = ({ '>=': 'ge', '<=': 'le', '>': 'gt', '<': 'lt', '==': 'eq', '=': 'eq', '!=': 'ne' } as const)[sym as '>='];
      return { k, a, b: this.sum() };
    }
    return a;
  }
  private sum(): Expr {
    let a = this.prod();
    for (let o; (o = this.op('+', '-')); ) a = { k: o === '+' ? 'add' : 'sub', a, b: this.prod() };
    return a;
  }
  private prod(): Expr {
    let a = this.unary();
    for (let o; (o = this.op('*', '/')); ) a = { k: o === '*' ? 'mul' : 'div', a, b: this.unary() };
    return a;
  }
  private unary(): Expr {
    if (this.op('-')) {
      const a = this.unary();
      return a.k === 'num' ? { k: 'num', v: -a.v } : { k: 'neg', a };
    }
    return this.atom();
  }
  private atom(): Expr {
    const t = this.peek();
    if (!t) throw new ScriptError('expected a value at the end', this.src.length);
    if (this.op('(')) {
      const e = this.cond();
      this.expect('`)`', !!this.op(')'));
      return e;
    }
    if (t.t === 'num') {
      this.i++;
      return { k: 'num', v: t.v };
    }
    if (t.t === 'str') {
      this.i++;
      return { k: 'text', v: t.v };
    }
    if (t.t === 'id') {
      if (this.word('true')) return { k: 'bool', v: true };
      if (this.word('false')) return { k: 'bool', v: false };
      if (this.word('touching')) {
        const c = this.peek();
        this.expect('a class name after `touching`', c?.t === 'id' && !KEYWORDS.has(c.v));
        this.i++;
        return { k: 'touching', cls: (c as { v: string }).v };
      }
      if (KEYWORDS.has(t.v)) throw new ScriptError(`expected a value, found \`${t.v}\``, t.at);
      this.i++;
      if (this.op('(')) {
        const args: Expr[] = [];
        if (!this.op(')')) {
          do args.push(this.cond());
          while (this.op(','));
          this.expect('`)`', !!this.op(')'));
        }
        return { k: 'call', fn: t.v, args };
      }
      return { k: 'name', path: t.v };
    }
    throw new ScriptError(`expected a value, found \`${t.v}\``, t.at);
  }
}

/** Parse a condition (or a numeric value: `-max_speed`, `speed * 0.5`). Throws ScriptError. */
export function parseExpr(src: string): Expr {
  const p = new Parser(lex(src), src);
  const e = p.cond();
  p.done();
  return e;
}

// ── Printer: canonical English ───────────────────────────────────────────────

const LEVEL: Record<Expr['k'], number> = {
  or: 1,
  and: 2,
  not: 3,
  eq: 4, ne: 4, ge: 4, le: 4, gt: 4, lt: 4, between: 4, in: 4, within: 4,
  add: 5, sub: 5,
  mul: 6, div: 6,
  neg: 7,
  num: 8, bool: 8, text: 8, name: 8, call: 8, touching: 8,
};

const CMP_WORDS: Record<Cmp, string> = { eq: 'is', ne: 'is not', ge: 'is at least', le: 'is at most', gt: 'is above', lt: 'is below' };
const ARITH: Record<Arith, string> = { add: '+', sub: '-', mul: '*', div: '/' };

function fmtNum(v: number): string {
  return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(6)));
}

/** Canonical text for a tree. `printExpr(parseExpr(s))` is stable. */
export function printExpr(e: Expr, outer = 0): string {
  // Comparisons are non-associative: a comparison inside a comparison needs parens.
  const wrap = (s: string) => (LEVEL[e.k] < outer || (LEVEL[e.k] === 4 && outer === 4.5) ? `(${s})` : s);
  // Operand of a comparison binds tighter than the comparison itself.
  const side = (x: Expr) => printExpr(x, 4.5);
  switch (e.k) {
    case 'num':
      return fmtNum(e.v);
    case 'bool':
      return String(e.v);
    case 'text':
      return JSON.stringify(e.v);
    case 'name':
      return e.path;
    case 'touching':
      return `touching ${e.cls}`;
    case 'call':
      return `${e.fn}(${e.args.map((a) => printExpr(a)).join(', ')})`;
    case 'neg':
      return wrap(`-${printExpr(e.a, 7)}`);
    case 'not':
      if (e.a.k === 'in') return wrap(`${side(e.a.a)} is not in ${side(e.a.set)}`);
      return wrap(`not ${printExpr(e.a, 3)}`);
    case 'and':
    case 'or':
      return wrap(`${printExpr(e.a, LEVEL[e.k])} ${e.k} ${printExpr(e.b, LEVEL[e.k] + 0.5)}`);
    case 'add':
    case 'sub':
    case 'mul':
    case 'div':
      return wrap(`${printExpr(e.a, LEVEL[e.k])} ${ARITH[e.k]} ${printExpr(e.b, LEVEL[e.k] + 0.5)}`);
    case 'between':
      return wrap(`${side(e.a)} is between ${side(e.lo)} and ${side(e.hi)}`);
    case 'in':
      return wrap(`${side(e.a)} is in ${side(e.set)}`);
    case 'within':
      return wrap(`${side(e.a)} is within ${side(e.d)} of ${side(e.b)}`);
    default:
      return wrap(`${side(e.a)} ${CMP_WORDS[e.k]} ${side(e.b)}`);
  }
}

/** Canonical form of a source string, or null if it doesn't parse. */
export function canonicalExpr(src: string): string | null {
  try {
    return printExpr(parseExpr(src));
  } catch {
    return null;
  }
}

/** Every name (field path or runtime value) a tree references, for validation. */
export function namesIn(e: Expr, out = new Set<string>()): Set<string> {
  switch (e.k) {
    case 'name':
      out.add(e.path);
      break;
    case 'call':
      e.args.forEach((a) => namesIn(a, out));
      break;
    case 'neg':
    case 'not':
      namesIn(e.a, out);
      break;
    case 'between':
      [e.a, e.lo, e.hi].forEach((x) => namesIn(x, out));
      break;
    case 'in':
      namesIn(e.a, out);
      namesIn(e.set, out);
      break;
    case 'within':
      [e.a, e.d, e.b].forEach((x) => namesIn(x, out));
      break;
    case 'num':
    case 'bool':
    case 'text':
    case 'touching':
      break;
    default:
      namesIn(e.a, out);
      namesIn(e.b, out);
  }
  return out;
}
