// Hover cards: VS Code–style tooltips for the things contracts are written in.
//
//   (field) max_speed: float · tiles/s      ← the signature, as code
//   Max Speed                               ← its name in the editor
//   Top running speed.                      ← what it means
//   default 8 · 0 to 20 · declared on Player · state, written by Player.Move
//
// Fields, events and behaviors each have a card. A card opens after a short
// hover, sits below its anchor (above when there's no room), and closes when
// the pointer leaves or anything is pressed.

import { createElement, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { classDefault, fieldOwners, kindChain } from '../model/kinds';
import { ruleList, triggerLabel, type Behavior } from '../model/contracts';
import { typeName } from '../model/typeNames';
import { fnName } from '../../../shared/governance';
import type { EventDef, FieldDef, FieldValue, Project } from '../model/types';
import { engineField } from '../model/engineFields';

const OPEN_DELAY = 400;
const GAP = 6;
const MARGIN = 8;

/**
 * Renders `as` (a div by default) with `className`, and shows `card()` in a
 * floating card while it's hovered. `card` is only called when the card opens.
 */
export function HoverCard({ card, children, as = 'div', className, delay = OPEN_DELAY }: { card: () => ReactNode; children: ReactNode; as?: 'div' | 'span'; className?: string; delay?: number }) {
  const anchor = useRef<HTMLElement | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const close = () => {
    window.clearTimeout(timer.current);
    setRect(null);
  };
  useEffect(() => {
    if (!rect) return;
    // Anything else happening (a click, a key, a scroll) closes it.
    const off = () => close();
    window.addEventListener('pointerdown', off, true);
    window.addEventListener('keydown', off, true);
    window.addEventListener('wheel', off, true);
    return () => {
      window.removeEventListener('pointerdown', off, true);
      window.removeEventListener('keydown', off, true);
      window.removeEventListener('wheel', off, true);
    };
  }, [rect]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return createElement(
    as,
    {
      ref: anchor,
      className,
      onMouseEnter: () => {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => anchor.current && setRect(anchor.current.getBoundingClientRect()), delay);
      },
      onMouseLeave: close,
    },
    children,
    rect && createPortal(<Floating at={rect}>{card()}</Floating>, document.body),
  );
}

function Floating({ at, children }: { at: DOMRect; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const below = at.bottom + GAP;
    const top = below + h + MARGIN > window.innerHeight && at.top - GAP - h > MARGIN ? at.top - GAP - h : below;
    const left = Math.max(MARGIN, Math.min(at.left, window.innerWidth - w - MARGIN));
    setPos({ left, top });
  }, [at]);
  return (
    <div ref={ref} className="hover-card" role="tooltip" style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: 0, visibility: 'hidden' }}>
      {children}
    </div>
  );
}

// ── Card parts ───────────────────────────────────────────────────────────────

function Sig({ tag, children }: { tag: string; children: ReactNode }) {
  return (
    <div className="hc-sig">
      <span className="hc-tag">({tag})</span> {children}
    </div>
  );
}

function Meta({ items }: { items: (ReactNode | false | null | undefined)[] }) {
  const shown = items.filter(Boolean);
  if (!shown.length) return null;
  return (
    <div className="hc-meta">
      {shown.map((x, i) => (
        <span key={i}>{x}</span>
      ))}
    </div>
  );
}

function show(v: FieldValue | undefined): string {
  if (v === undefined || v === '') return 'none';
  if (typeof v === 'object' && v !== null && 'x' in v && 'y' in v) return `(${v.x}, ${v.y})`;
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'object') return Array.isArray(v) ? `${v.length} item${v.length === 1 ? '' : 's'}` : '{…}';
  return String(v);
}

// ── Field ────────────────────────────────────────────────────────────────────

export function FieldCard({ kind, field }: { kind: string; field: FieldDef }) {
  const declaredOn = kindChain(kind).find((d) => d.fields.some((f) => f.key === field.key))?.kind ?? kind;
  const owners = fieldOwners(kind, field.key);
  const engine = engineField(kind, field.key);
  const writers = owners.map((o) => (o.part ? `${o.action}.${o.part}` : o.action)).join(', ');
  const range = field.min !== undefined || field.max !== undefined ? `${field.min ?? '…'} to ${field.max ?? '…'}${field.unit ? ` ${field.unit}` : ''}` : null;
  const role = field.const ? 'constant: nothing may write it' : owners.length ? `state, written by ${writers}` : 'config: nothing writes it at runtime';
  return (
    <>
      <Sig tag="field">
        <span className="syn-field">{field.key}</span>
        <span className="syn-punct">: </span>
        <span className="syn-type">{typeName(field.type)}</span>
        {field.type === 'enum' && field.options?.length ? <span className="syn-dim"> of {field.options.join(' | ')}</span> : null}
        {field.type === 'nodeRef' && field.refKind ? <span className="syn-dim"> → {field.refKind}</span> : null}
        {field.unit ? <span className="syn-unit"> · {field.unit}</span> : null}
      </Sig>
      <div className="hc-title">{field.label}</div>
      {field.hint ? <p className="hc-desc">{field.hint}</p> : <p className="hc-desc dim">No description yet.</p>}
      <Meta
        items={[
          <>
            default <code>{show(classDefault(kind, field.key) ?? field.default)}</code>
          </>,
          range,
          declaredOn === kind ? `declared on ${kind}` : `inherited from ${declaredOn}`,
          field.group && `in ${field.group}`,
        ]}
      />
      <div className={`hc-role ${field.const ? 'const' : owners.length ? 'state' : 'config'}`}>{role}</div>
      {engine && (
        <div className="hc-role engine">
          <b>Engine · {engine.system}.</b> {engine.does}
          {engine.writes ? ' It also changes it while the game runs.' : ''} Any class with a <code>{field.key}</code> field gets this.
        </div>
      )}
    </>
  );
}

// ── Event ────────────────────────────────────────────────────────────────────

function usage(project: Project, name: string): { senders: string[]; listeners: string[] } {
  const senders: string[] = [];
  const listeners: string[] = [];
  for (const [kind, list] of Object.entries(project.behaviors)) {
    for (const b of list) {
      if (ruleList(b, 'emits').includes(name)) senders.push(`${kind}.${b.name}`);
      if (b.trigger.kind === 'event' && b.trigger.event === name) listeners.push(`${kind}.${b.name}`);
    }
  }
  return { senders, listeners };
}

/** Events the engine itself sends (combat, bounds, input), so "nothing sends it" would be wrong. */
const ENGINE_SENT: Record<string, string> = { Hit: 'built-in combat', Stomped: 'built-in combat', Died: 'built-in combat', OutOfBounds: 'the kernel' };
const INPUT_OWNERS = new Set(['Keyboard', 'Mouse']);

export function EventCard({ owner, ev, project, shown }: { owner: string; ev: EventDef; project?: Project; shown?: string }) {
  const data = ev.data ?? [];
  const u = project ? usage(project, ev.name) : null;
  const engine = ENGINE_SENT[ev.name] ?? (INPUT_OWNERS.has(owner) ? `the ${owner}` : null);
  return (
    <>
      <Sig tag="event">
        <span className="syn-class">{owner}</span>
        <span className="syn-punct">.</span>
        <span className="syn-event">{shown ?? ev.name}</span>
        <span className="syn-punct">(</span>
        {data.map((d, i) => (
          <span key={d.key}>
            {i > 0 && <span className="syn-punct">, </span>}
            <span className="syn-field">{d.key}</span>
            <span className="syn-punct">: </span>
            <span className="syn-type">{typeName(d.type)}</span>
          </span>
        ))}
        <span className="syn-punct">)</span>
      </Sig>
      {ev.description ? <p className="hc-desc">{ev.description}</p> : <p className="hc-desc dim">No description yet.</p>}
      {data.length > 0 && (
        <ul className="hc-list">
          {data.map((d) => (
            <li key={d.key}>
              <code>event.{d.key}</code> {d.description ?? <span className="dim">{typeName(d.type)}</span>}
            </li>
          ))}
        </ul>
      )}
      {u && (
        <Meta
          items={[
            [engine, ...u.senders].filter(Boolean).length ? `sent by ${[engine, ...u.senders].filter(Boolean).join(', ')}` : 'no behavior sends it yet',
            u.listeners.length ? `triggers ${u.listeners.join(', ')}` : 'nothing runs on it yet',
          ]}
        />
      )}
      {ev.draft && <div className="hc-role config">draft: the engine and agents don't see it yet</div>}
    </>
  );
}

// ── Behavior ─────────────────────────────────────────────────────────────────

const STATUS: Record<Behavior['status'], string> = { verified: 'verified', failing: 'failing', shipping: 'shipping', unshipped: 'not shipped' };

export function BehaviorHover({ owner, b }: { owner: string; b: Behavior }) {
  const key = `${owner}.${b.name}`;
  const reads = ruleList(b, 'reads');
  const writes = ruleList(b, 'writes');
  const emits = ruleList(b, 'emits');
  return (
    <>
      <Sig tag="behavior">
        <span className="syn-class">{owner}</span>
        <span className="syn-punct">.</span>
        <span className="syn-fn">{b.name}</span>
      </Sig>
      <div className="hc-code">
        <span className="syn-kw">fn </span>
        <span className="syn-fn">{fnName(key)}</span>
        <span className="syn-punct">(ctx, me, out)</span>
      </div>
      <div className="hc-title">runs {triggerLabel(b.trigger)}</div>
      {b.intent ? <p className="hc-desc">{b.intent}</p> : <p className="hc-desc dim">No intent: the contract alone says what it does.</p>}
      <Meta items={[reads.length > 0 && `reads ${reads.join(', ')}`, writes.length > 0 && `writes ${writes.join(', ')}`, emits.length > 0 && `emits ${emits.join(', ')}`]} />
      <div className={`hc-role status-${b.draft ? 'draft' : b.status}`}>
        {b.draft ? 'draft: not published' : STATUS[b.status]} · {b.rules.length} rule{b.rules.length === 1 ? '' : 's'}, {b.checks.length} checkpoint{b.checks.length === 1 ? '' : 's'}, {b.goals.length} goal{b.goals.length === 1 ? '' : 's'}
      </div>
    </>
  );
}
