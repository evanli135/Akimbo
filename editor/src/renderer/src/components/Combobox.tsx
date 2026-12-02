// Type-or-pick inputs, like VS Code's quick open and IntelliSense.
//
//   <Combobox>   an input that is also a dropdown. Click and start typing:
//                the list appears and filters fuzzily (matched letters
//                highlighted). ↓, Ctrl+Space or the chevron show every option.
//                ↑/↓ move, Enter or Tab accepts, Esc reverts. With `freeText`,
//                a value that isn't in the list can be typed and used.
//   <ExprInput>  a condition/value input with completions at the cursor: the
//                node's fields, runtime names, functions, and the English
//                phrases (`is at least`, `is between … and …`).
//
// Both draw the same popup list (ComboList).

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { fuzzyAny } from './fuzzy';
import { useFloating } from './Dropdown';
import { Icon } from './icons';

export interface ComboOption {
  value: string;
  /** Shown in the list and in the closed input (defaults to `value`). */
  label?: string;
  /** Dimmed, right-aligned: a type, a description, why it's disabled. */
  detail?: string;
  disabled?: boolean;
  /** Section heading when the list isn't filtered. */
  group?: string;
  /** Its group starts folded (click the heading to open it) unless it holds the current value. */
  fold?: boolean;
}

interface Row {
  option: ComboOption;
  hits: number[];
  /** A typed value that isn't an option (`freeText`). */
  free?: boolean;
  /** A group heading (not pickable; clicking it folds or opens the group). */
  header?: { name: string; count: number; folded: boolean };
}

/** Unfiltered rows with group headings; folded groups show only their heading. */
function groupedRows(options: ComboOption[], folded: Set<string>): Row[] {
  const order: string[] = [];
  const byGroup = new Map<string, ComboOption[]>();
  const loose: Row[] = [];
  for (const o of options) {
    if (!o.group) {
      loose.push({ option: o, hits: [] });
      continue;
    }
    if (!byGroup.has(o.group)) order.push(o.group), byGroup.set(o.group, []);
    byGroup.get(o.group)!.push(o);
  }
  const out = loose;
  for (const g of order) {
    const list = byGroup.get(g)!;
    const isFolded = folded.has(g);
    out.push({ option: { value: `\u0000group:${g}`, disabled: true }, hits: [], header: { name: g, count: list.length, folded: isFolded } });
    if (!isFolded) for (const option of list) out.push({ option, hits: [] });
  }
  return out;
}

/** Groups that start folded: those marked `fold`, except one holding `value`. */
function initialFolds(options: ComboOption[], value?: string): Set<string> {
  const out = new Set<string>();
  for (const o of options) if (o.group && o.fold) out.add(o.group);
  for (const o of options) if (o.group && o.value === value) out.delete(o.group);
  return out;
}

const labelOf = (o: ComboOption) => o.label ?? o.value;

/** Filter and rank options for a query; empty query keeps the original order. */
export function rank(options: ComboOption[], query: string): Row[] {
  if (!query.trim()) return options.map((option) => ({ option, hits: [] }));
  const rows: (Row & { score: number; i: number })[] = [];
  options.forEach((option, i) => {
    const m = fuzzyAny(query, [labelOf(option), option.value]);
    if (m) rows.push({ option, hits: m.index === 0 ? m.hits : [], score: m.score - (option.disabled ? 500 : 0), i });
  });
  return rows.sort((a, b) => b.score - a.score || a.i - b.i);
}

function Highlight({ text, hits }: { text: string; hits: number[] }) {
  if (!hits.length) return <>{text}</>;
  const set = new Set(hits);
  const out: ReactNode[] = [];
  let run = '';
  let on = false;
  const flush = (k: number) => {
    if (run) out.push(on ? <b key={k} className="combo-hit">{run}</b> : <span key={k}>{run}</span>);
    run = '';
  };
  [...text].forEach((ch, i) => {
    if (set.has(i) !== on) {
      flush(i);
      on = set.has(i);
    }
    run += ch;
  });
  flush(text.length);
  return <>{out}</>;
}

/** The popup list shared by Combobox and ExprInput. Never takes focus. */
function ComboList({ anchor, rows, active, value, grouped, onPick, onHover, onToggle, empty }: { anchor: HTMLElement; rows: Row[]; active: number; value?: string; grouped: boolean; onPick: (r: Row) => void; onHover: (i: number) => void; onToggle?: (group: string) => void; empty?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const style = useFloating(anchor, ref, { minWidth: true, maxHeight: 300 });
  useLayoutEffect(() => {
    ref.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, rows]);
  let lastGroup: string | undefined;
  return createPortal(
    <div className="dropdown combo-list" ref={ref} style={style} role="listbox" onMouseDown={(e) => e.preventDefault()}>
      {rows.length === 0 && <div className="dropdown-empty">{empty ?? 'No matches'}</div>}
      {rows.map((r, i) => {
        const o = r.option;
        if (r.header) {
          const h = r.header;
          return (
            <button key={o.value} type="button" className={`combo-group foldable ${h.folded ? 'folded' : ''}`} onClick={() => onToggle?.(h.name)} title={h.folded ? `Show ${h.name}` : `Hide ${h.name}`}>
              <Icon name="chevronDown" size={9} className="combo-fold" />
              <span>{h.name}</span>
              <span className="combo-count">{h.count}</span>
            </button>
          );
        }
        const head = grouped && o.group && o.group !== lastGroup ? o.group : null;
        lastGroup = o.group;
        return (
          <div key={`${r.free ? 'free:' : ''}${o.value}`} style={{ display: 'contents' }}>
            {head && <div className="combo-group">{head}</div>}
            <button
              type="button"
              data-i={i}
              role="option"
              aria-selected={o.value === value}
              disabled={o.disabled}
              className={`dropdown-item combo-item ${o.value === value ? 'selected' : ''} ${i === active ? 'active' : ''} ${r.free ? 'free' : ''}`}
              onMouseEnter={() => !o.disabled && onHover(i)}
              onClick={() => !o.disabled && onPick(r)}
            >
              <span className="dropdown-check">{r.free ? <Icon name="plus" size={10} /> : o.value === value && <Icon name="check" size={12} />}</span>
              <span className="dropdown-label">{r.free ? <>Use “{o.value}”</> : <Highlight text={labelOf(o)} hits={r.hits} />}</span>
              {o.detail && <span className="combo-detail">{o.detail}</span>}
            </button>
          </div>
        );
      })}
    </div>,
    document.body,
  );
}

function step(rows: Row[], from: number, d: number): number {
  for (let i = from + d; i >= 0 && i < rows.length; i += d) if (!rows[i].option.disabled) return i;
  return from;
}

// ── Combobox ─────────────────────────────────────────────────────────────────

export interface ComboboxProps {
  value: string;
  options: ComboOption[];
  onChange: (v: string) => void;
  placeholder?: string;
  /** Allow committing a typed value that isn't an option. */
  freeText?: boolean;
  /** `token`: inline in a contract sentence. `field`: full-width Inspector field. */
  variant?: 'token' | 'field';
  /** Extra class (token tone: `field`, `event`, `trigger`, …). */
  tone?: string;
  /** Empty the input after each pick (for "+ add" inputs). */
  clearOnCommit?: boolean;
  title?: string;
  disabled?: boolean;
}

export function Combobox({ value, options, onChange, placeholder, freeText, variant = 'field', tone, clearOnCommit, title, disabled }: ComboboxProps) {
  const current = options.find((o) => o.value === value);
  const shown = clearOnCommit ? '' : current ? labelOf(current) : value;
  const [focused, setFocused] = useState(false);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(shown);
  const [typed, setTyped] = useState(false);
  const [active, setActive] = useState(0);
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const wrap = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const grouped = !typed && options.some((o) => o.group);

  useEffect(() => {
    if (!focused) setDraft(shown);
  }, [shown, focused]);

  const rows = useMemo(() => {
    const r = typed ? rank(options, draft) : grouped ? groupedRows(options, folded) : rank(options, '');
    const t = draft.trim();
    if (freeText && typed && t && !options.some((o) => o.value === t || labelOf(o) === t)) r.push({ option: { value: t }, hits: [], free: true });
    return r;
  }, [options, draft, typed, freeText, grouped, folded]);

  // On opening: the current value, else the first pickable row.
  const [seek, setSeek] = useState(false);
  useLayoutEffect(() => {
    if (!seek) return;
    setSeek(false);
    const i = typed ? -1 : rows.findIndex((r) => !r.header && r.option.value === value);
    setActive(i >= 0 ? i : Math.max(0, step(rows, -1, 1)));
  }, [seek, rows, typed, value]);

  const openList = () => {
    if (!typed) setFolded(initialFolds(options, value));
    setOpen(true);
    setSeek(true);
  };
  const toggle = (g: string) => setFolded((f) => {
    const next = new Set(f);
    if (next.has(g)) next.delete(g);
    else next.add(g);
    return next;
  });

  const commit = (v: string) => {
    if (v !== value || clearOnCommit) onChange(v);
    setTyped(false);
    setOpen(false);
    setDraft(clearOnCommit ? '' : (options.find((o) => o.value === v) ? labelOf(options.find((o) => o.value === v)!) : v));
  };
  const revert = () => {
    setTyped(false);
    setOpen(false);
    setDraft(shown);
  };

  return (
    <span ref={wrap} className={`combo ${variant} ${variant === 'token' ? `token ${tone ?? ''}` : ''} ${open ? 'open' : ''} ${!value && !clearOnCommit ? 'empty' : ''}`} title={title}>
      <input
        ref={input}
        className="combo-input"
        value={draft}
        placeholder={placeholder ?? 'choose…'}
        disabled={disabled}
        spellCheck={false}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        size={variant === 'token' ? Math.max(3, (draft || placeholder || '').length + 1) : undefined}
        onFocus={(e) => {
          // Like VS Code: focusing just puts the caret here; typing brings up the list.
          setFocused(true);
          setTyped(false);
          e.target.select();
        }}
        onBlur={() => {
          setFocused(false);
          const t = draft.trim();
          if (freeText && typed && t && t !== shown) {
            const exact = options.find((o) => o.value === t || labelOf(o) === t);
            commit(exact ? exact.value : t);
          } else revert();
        }}
        onChange={(e) => {
          setDraft(e.target.value);
          setTyped(true);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === ' ' && e.ctrlKey) {
            e.preventDefault();
            return open ? undefined : openList();
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!open) return openList();
            setActive((i) => step(rows, i, e.key === 'ArrowDown' ? 1 : -1));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const r = open ? rows[active] : undefined;
            if (r && !r.option.disabled) commit(r.option.value);
            else if (freeText && draft.trim()) commit(draft.trim());
            else revert();
            if (!clearOnCommit) input.current?.blur();
          } else if (e.key === 'Tab' && open && typed) {
            const r = rows[active];
            if (r && !r.option.disabled) commit(r.option.value);
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            // First Esc closes the list; the next one leaves the input.
            if (open) return setOpen(false);
            revert();
            input.current?.blur();
          }
        }}
      />
      <span
        className="combo-toggle"
        title="Show every option (↓)"
        onMouseDown={(e) => {
          // Keep focus in the input; the chevron browses the whole list.
          e.preventDefault();
          if (disabled) return;
          if (document.activeElement !== input.current) {
            input.current?.focus();
            setTyped(false);
            setFolded(initialFolds(options, value));
            setOpen(true);
            setSeek(true);
          } else if (open) setOpen(false);
          else openList();
        }}
      >
        <Icon name="chevronDown" size={variant === 'token' ? 8 : 13} className="combo-chevron" />
      </span>
      {open && focused && wrap.current && (
        <ComboList anchor={wrap.current} rows={rows} active={active} value={value} grouped={false} onToggle={toggle} onHover={setActive} onPick={(r) => commit(r.option.value)} empty={freeText ? 'Type a name to use it' : undefined} />
      )}
    </span>
  );
}

// ── Expression input with completions ───────────────────────────────────────

/** English phrases offered after a value (`velocity.y ▏` → `is at least`). */
export const PHRASES: ComboOption[] = [
  { value: 'is at least ', label: 'is at least', detail: '≥' },
  { value: 'is at most ', label: 'is at most', detail: '≤' },
  { value: 'is above ', label: 'is above', detail: '>' },
  { value: 'is below ', label: 'is below', detail: '<' },
  { value: 'is between ', label: 'is between … and …', detail: 'range' },
  { value: 'is within ', label: 'is within … of …', detail: 'distance' },
  { value: 'is in ', label: 'is in', detail: 'one of' },
  { value: 'is not ', label: 'is not', detail: '≠' },
  { value: 'is ', label: 'is', detail: '=' },
  { value: 'and ', label: 'and' },
  { value: 'or ', label: 'or' },
];

const WORDS: ComboOption[] = [
  { value: 'not ', label: 'not' },
  { value: 'touching ', label: 'touching', detail: 'class' },
  { value: 'true', label: 'true' },
  { value: 'false', label: 'false' },
];

export function ExprInput({ value, onCommit, names, placeholder, invalid, title }: { value: string; onCommit: (v: string) => void; names: ComboOption[]; placeholder?: string; invalid?: boolean; title?: string }) {
  const [draft, setDraft] = useState(value);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  /** Ctrl+Space: show completions even with nothing typed. */
  const [forced, setForced] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!focused) setDraft(value);
  }, [value, focused]);

  // The word being typed at the caret, and whether a value precedes it.
  const before = draft.slice(0, caret);
  const word = /[A-Za-z_][\w.]*$/.exec(before)?.[0] ?? '';
  const prev = before.slice(0, before.length - word.length).trimEnd();
  const afterValue = !word && /[\w)"]$/.test(prev) && !/\b(and|or|not|is|at|least|most|above|below|between|within|of|in)$/.test(prev);

  const rows = useMemo(() => {
    if (afterValue) return rank(PHRASES, '');
    if (!word) return rank([...names, ...WORDS], '');
    return rank([...names, ...WORDS, ...PHRASES], word).slice(0, 40);
  }, [word, afterValue, names]);

  const accept = (r: Row) => {
    const start = caret - word.length;
    const next = draft.slice(0, start) + r.option.value + draft.slice(caret);
    const pos = start + r.option.value.length;
    setDraft(next);
    setOpen(false);
    setForced(false);
    requestAnimationFrame(() => {
      input.current?.setSelectionRange(pos, pos);
      setCaret(pos);
    });
  };

  const sync = () => setCaret(input.current?.selectionStart ?? draft.length);

  return (
    <span ref={wrap} className="expr-input">
      <input
        ref={input}
        className={`token token-input mono ${invalid ? 'invalid' : ''}`}
        value={draft}
        placeholder={placeholder}
        title={title}
        spellCheck={false}
        autoComplete="off"
        size={Math.max(8, draft.length + 1 || (placeholder?.length ?? 8))}
        onFocus={() => {
          setFocused(true);
          sync();
        }}
        onBlur={() => {
          setFocused(false);
          setOpen(false);
          setForced(false);
          if (draft !== value) onCommit(draft);
        }}
        onChange={(e) => {
          setDraft(e.target.value);
          setCaret(e.target.selectionStart ?? e.target.value.length);
          setOpen(true);
          setForced(false);
          setActive(0);
        }}
        onClick={sync}
        onKeyUp={(e) => (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') && sync()}
        onKeyDown={(e) => {
          if (e.key === ' ' && e.ctrlKey) {
            e.preventDefault();
            sync();
            setOpen(true);
            setForced(true);
            setActive(0);
            return;
          }
          if (!open || rows.length === 0) {
            if (e.key === 'Enter') input.current?.blur();
            if (e.key === 'Escape') {
              e.stopPropagation();
              setDraft(value);
              input.current?.blur();
            }
            return;
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => step(rows, i, e.key === 'ArrowDown' ? 1 : -1));
          } else if (e.key === 'Enter' || e.key === 'Tab') {
            e.preventDefault();
            accept(rows[active]);
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      {open && focused && rows.length > 0 && wrap.current && (word || afterValue || forced) && <ComboList anchor={wrap.current} rows={rows} active={active} grouped={false} onHover={setActive} onPick={accept} />}
    </span>
  );
}

// ── Type-to-filter menus ─────────────────────────────────────────────────────

/**
 * Typeahead for item menus (add node, new behavior): a search box at the top
 * filters fuzzily; ↑/↓ move, Enter picks. `text` gives the strings to match
 * (the first one is highlighted).
 */
export function useTypeahead<T>(items: T[], text: (t: T) => string[], onPick: (t: T) => void) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const rows = useMemo(() => {
    if (!query.trim()) return items.map((item) => ({ item, hits: [] as number[] }));
    const scored: { item: T; hits: number[]; score: number; i: number }[] = [];
    items.forEach((item, i) => {
      const m = fuzzyAny(query, text(item));
      if (m) scored.push({ item, hits: m.index === 0 ? m.hits : [], score: m.score - m.index * 50, i });
    });
    return scored.sort((a, b) => b.score - a.score || a.i - b.i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, query]);
  const input = (
    <input
      className="menu-search"
      autoFocus
      placeholder="Type to filter…"
      value={query}
      spellCheck={false}
      onChange={(e) => {
        setQuery(e.target.value);
        setActive(0);
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') setActive((i) => Math.min(rows.length - 1, i + 1));
        else if (e.key === 'ArrowUp') setActive((i) => Math.max(0, i - 1));
        else if (e.key === 'Enter' && rows[active]) onPick(rows[active].item);
        else return;
        e.preventDefault();
      }}
    />
  );
  return { query, rows, active, setActive, input, Highlight };
}
