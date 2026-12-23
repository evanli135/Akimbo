import { Code, Prose } from './syntax';
import { useEffect, useRef, useState, type Dispatch } from 'react';
import { BehaviorHover, HoverCard } from './HoverCard';
import { createPortal } from 'react-dom';
import { insertItem, itemDef, itemDefs, item as makeItem, TEMPLATES, triggerLabel, type Behavior, type ContractItem, type Section } from '../model/contracts';
import { disabledHere, effectiveBehaviors, getKind, type EffectiveBehavior } from '../model/kinds';
import { instancesOf, type EditorAction } from '../model/store';
import type { Project } from '../model/types';
import { hasErrors, publishBlocker, validateBehavior, type Issue } from '../model/validate';
import { Icon, type IconId } from './icons';
import { openMenu } from './ContextMenu';
import { useDismiss, useFloating } from './Dropdown';
import { ItemEditor, TriggerEditor, type SlotContext } from './widgets';
import { Combobox, useTypeahead } from './Combobox';
import { parseSentence } from '../model/script/contract';
import { driftOf, useEngineFindings } from '../engine/findings';

const SECTIONS: { key: 'rules' | 'checks' | 'goals'; section: Section; title: string; icon: IconId; blurb: string }[] = [
  { key: 'rules', section: 'rule', title: 'Rules', icon: 'rule', blurb: 'Boundaries the engine makes impossible to break.' },
  { key: 'checks', section: 'check', title: 'Checkpoints', icon: 'check', blurb: 'State that must hold. Verified in simulation.' },
  { key: 'goals', section: 'goal', title: 'Goals', icon: 'goalTarget', blurb: 'Targets the agent aims for. Not scored yet.' },
];

const STATUS_LABEL: Record<Behavior['status'], string> = { verified: 'Verified', failing: 'Failing', shipping: 'Shipping', unshipped: 'Not shipped' };
const DRIFT_LABEL: Record<string, string> = { stale: 'Stale (off)', outdated: 'Outdated', unverified: 'Unverified code' };

// ── Template menu ────────────────────────────────────────────────────────────

/** Each template's icon (glyphs.tsx); unknown templates fall back to a spark. */
const TEMPLATE_ICON: Record<string, string> = { blank: 'tmplBlank', hop: 'tmplHop', chase: 'tmplChase', flee: 'tmplFlee', animate: 'tmplAnimate', pulse: 'tmplPulse' };

function TemplateMenu({ anchor, onPick, onClose }: { anchor: HTMLElement | null; onPick: (id: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const style = useFloating(anchor, ref, { align: 'right' });
  useDismiss(ref, anchor, onClose);
  const { query, rows, active, setActive, input, Highlight } = useTypeahead(TEMPLATES, (t) => [t.label, t.description], (t) => onPick(t.id));
  return createPortal(
    <div className="menu" ref={ref} style={style}>
      <div className="menu-title">New behavior</div>
      {input}
      {rows.length === 0 && <div className="dropdown-empty">No template matches “{query}”</div>}
      <div className="menu-group">
        {rows.map(({ item: t, hits }, i) => (
          <button key={t.id} className={`menu-item ${i === active ? 'active' : ''}`} onMouseEnter={() => setActive(i)} onClick={() => onPick(t.id)}>
            <span className={`tmpl-mark tmpl-${t.id}`}>
              <Icon name={TEMPLATE_ICON[t.id] ?? 'spark'} size={22} exact />
            </span>
            <div className="menu-item-text">
              <span>
                <Highlight text={t.label} hits={hits} />
              </span>
              <small><Prose text={t.description} /></small>
            </div>
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}

// ── Contract section ─────────────────────────────────────────────────────────

function ContractSection({
  spec,
  items,
  ctx,
  issues,
  onItems,
}: {
  spec: (typeof SECTIONS)[number];
  items: ContractItem[];
  ctx: SlotContext;
  issues: Issue[];
  onItems: (items: ContractItem[]) => void;
}) {
  const defs = itemDefs(spec.section);
  return (
    <div className={`contract-section sec-${spec.section}`}>
      <div className="contract-head">
        <Icon name={spec.icon} size={16} />
        <span className="contract-title">{spec.title}</span>
        <span className="contract-blurb">{spec.blurb}</span>
      </div>
      <div className="contract-items">
        {items.length === 0 && <div className="contract-empty">none</div>}
        {items.map((it) => {
          const def = itemDef(it.type);
          if (!def) return null;
          return (
            <ItemEditor
              key={it.id}
              item={it}
              def={def}
              ctx={ctx}
              issues={issues.filter((i) => i.itemId === it.id)}
              onChange={(params) => onItems(items.map((x) => (x.id === it.id ? { ...x, params } : x)))}
              onRemove={() => onItems(items.filter((x) => x.id !== it.id))}
            />
          );
        })}
      </div>
      {!ctx.readOnly && <SentenceAdd section={spec.section} defs={defs} onAdd={(it) => onItems(insertItem(items, it))} />}
    </div>
  );
}

/**
 * "+ add": pick a sentence shape from the list, or type a whole sentence in
 * Akimbo Script (`keeps velocity.x between -speed and speed`) and press Enter.
 */
function SentenceAdd({ section, defs, onAdd }: { section: Section; defs: ReturnType<typeof itemDefs>; onAdd: (it: ContractItem) => void }) {
  const [error, setError] = useState<{ error: string; hint?: string } | null>(null);
  const noun = section === 'rule' ? 'rule' : section === 'check' ? 'checkpoint' : 'goal';
  const options = defs.map((d) => ({ value: `def:${d.type}`, label: d.template.replace(/\{(\w+)\}/g, '…'), detail: d.label, group: d.group }));
  return (
    <div className="contract-add">
      <Combobox
        variant="token"
        tone="add sentence-add"
        value=""
        options={options}
        clearOnCommit
        freeText
        placeholder={`+ add a ${noun}: pick one or type it`}
        onChange={(v) => {
          if (v.startsWith('def:')) {
            setError(null);
            return onAdd(makeItem(v.slice(4)));
          }
          const r = parseSentence(v, section);
          if ('item' in r) {
            setError(null);
            onAdd(r.item);
          } else setError(r);
        }}
      />
      {error && (
        <div className="sentence-error">
          {error.error}
          {error.hint && (
            <>
              {' · '}try <Code>{error.hint}</Code>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ── Behavior card ────────────────────────────────────────────────────────────

function BehaviorCard({
  eb,
  kind,
  project,
  dispatch,
  open,
  onToggle,
}: {
  eb: EffectiveBehavior;
  kind: string;
  project: Project;
  dispatch: Dispatch<EditorAction>;
  open: boolean;
  onToggle: () => void;
}) {
  const b = eb.behavior;
  const editable = eb.owner === kind;
  const ctx: SlotContext = { kind, project, readOnly: !editable };
  const draft = !!b.draft;
  // A draft's problems are a to-do list, not errors: nothing runs it yet.
  const found = validateBehavior(kind, b, project);
  const issues: Issue[] = draft ? found.map((i) => ({ ...i, level: 'warn' as const })) : found;
  const blocker = draft ? publishBlocker(eb.owner, b, project) : null;
  const errors = issues.filter((i) => i.level === 'error').length;
  const warns = issues.length - errors;
  const update = (patch: Partial<Behavior>) => dispatch({ type: 'updateBehavior', kind: eb.owner, id: b.id, patch });
  const publish = () => update({ draft: false });
  const unpublish = () => update({ draft: true });
  const general = issues.filter((i) => !i.itemId);
  const [name, setName] = useState(b.name);
  useEffect(() => setName(b.name), [b.name]);
  // The engine has the last word: if what it loaded disagrees with this contract, the badge says so.
  const drift = driftOf(useEngineFindings(`${eb.owner}.${b.name}`));

  return (
    <div data-bid={b.id} className={`behavior-card ${editable ? 'own' : 'inherited'} ${hasErrors(issues) ? 'has-errors' : ''} ${draft ? 'draft' : `status-${b.status}`} ${open ? 'open' : ''}`}>
      <div
        className="bh-head"
        onClick={onToggle}
        onContextMenu={(e) =>
          openMenu(
            e,
            editable
              ? [
                  { heading: `${b.name} · ${kind}` },
                  { label: open ? 'Collapse' : 'Edit contract', icon: open ? 'chevronDown' : 'brush', onSelect: onToggle },
                  draft
                    ? { label: 'Publish', icon: 'check', disabled: !!blocker, hint: blocker ?? undefined, onSelect: publish }
                    : { label: 'Move back to draft', icon: 'brush', hint: 'The engine and agents stop seeing it until you publish again', onSelect: unpublish },
                  'sep',
                  { label: 'Delete behavior', icon: 'trash', danger: true, onSelect: () => dispatch({ type: 'deleteBehavior', kind, id: b.id }) },
                ]
              : [
                  { heading: `${b.name} · from ${eb.owner}` },
                  { label: open ? 'Collapse' : 'View contract', icon: open ? 'chevronDown' : 'eye', onSelect: onToggle },
                  { label: `Open ${eb.owner}`, icon: 'classMark', onSelect: () => dispatch({ type: 'select', selection: { type: 'class', kind: eb.owner } }) },
                  'sep',
                  { label: `Override in ${kind}`, icon: 'revert', onSelect: () => dispatch({ type: 'overrideBehavior', kind, from: b }) },
                  { label: 'Switch off', icon: 'eyeOff', onSelect: () => dispatch({ type: 'setBehaviorDisabled', kind, name: b.name, disabled: true }) },
                ],
          )
        }
      >
        <Icon name="chevronRight" size={12} className="chev" />
        {editable && open ? (
          <input
            className="bh-name-input"
            value={name}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setName(e.target.value.replace(/\s+/g, ''))}
            onBlur={() => name !== b.name && update({ name })}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        ) : (
          <HoverCard as="span" className="bh-name" card={() => <BehaviorHover owner={eb.owner} b={b} />}>
            {b.name}
          </HoverCard>
        )}
        <span className="trigger-chip">{triggerLabel(b.trigger)}</span>
        {!editable && <em className="from-tag">from {eb.owner}</em>}
        {eb.overrides && editable && <em className="override-tag">overrides {eb.overrides}</em>}
        <span className="tree-spacer" />
        {errors > 0 && <span className="issue-badge error">{errors}</span>}
        {warns > 0 && <span className={`issue-badge warn ${draft ? 'todo' : ''}`} title={draft ? `${warns} thing${warns === 1 ? '' : 's'} to finish` : undefined}>{warns}</span>}
        {draft ? (
          <span className="status-pill draft" title="Not real yet: the engine, agents and other behaviors ignore it until you publish it.">
            <span className="status-dot" />
            Draft
          </span>
        ) : drift && b.status !== 'shipping' ? (
          <span className="status-pill drift" title={`The engine disagrees with this contract: ${drift.message}`}>
            <span className="status-dot" />
            {DRIFT_LABEL[drift.code] ?? drift.code}
          </span>
        ) : (
          <span className={`status-pill ${b.status}`}>
            <span className="status-dot" />
            {STATUS_LABEL[b.status]}
          </span>
        )}
      </div>

      {!open && (
        <div className="bh-summary" onClick={onToggle}>
          {b.intent && <p className="action-intent">{b.intent}</p>}
          <div className="contract-counts">
            <span>
              <Icon name="rule" size={16} /> {b.rules.length}
            </span>
            <span>
              <Icon name="check" size={16} /> {b.checks.length}
            </span>
            <span>
              <Icon name="goalTarget" size={16} /> {b.goals.length}
            </span>
            {b.score !== undefined && b.goals.length > 0 && (
              <div className="score">
                <div className="score-bar">
                  <div className="score-fill" style={{ width: `${b.score * 100}%` }} />
                </div>
                <span className="mono">{b.score.toFixed(2)}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {open && (
        <div className="bh-body">
          <div className="bh-row">
            <span className="bh-label">Trigger</span>
            {editable ? <TriggerEditor trigger={b.trigger} ctx={ctx} onChange={(trigger) => update({ trigger })} /> : <span className="token static">{triggerLabel(b.trigger)}</span>}
          </div>
          <div className="bh-row intent-row">
            <span className="bh-label">Intent</span>
            {editable ? (
              <IntentInput value={b.intent} onCommit={(intent) => update({ intent })} />
            ) : (
              <p className="action-intent">{b.intent || <em className="muted">No intent; the contract alone defines it.</em>}</p>
            )}
          </div>

          {SECTIONS.map((spec) => (
            <ContractSection key={spec.key} spec={spec} items={b[spec.key]} ctx={ctx} issues={issues} onItems={(items) => update({ [spec.key]: items })} />
          ))}

          {general.length > 0 && (
            <div className={`issue-list ${draft ? 'todo' : ''}`}>
              {draft && <div className="issue-list-head">To finish before publishing</div>}
              {general.map((i, n) => (
                <div key={n} className={`issue ${i.level}`}>
                  <span className="issue-mark">{i.level === 'error' ? '!' : '?'}</span>
                  {i.message}
                </div>
              ))}
            </div>
          )}

          <div className="bh-foot">
            {editable ? (
              <>
                <button className="mini-btn danger" onClick={() => dispatch({ type: 'deleteBehavior', kind, id: b.id })}>
                  <Icon name="trash" size={12} /> Delete
                </button>
                <span className="tree-spacer" />
                {draft ? (
                  <>
                    {blocker && <span className="publish-why">{blocker}</span>}
                    <button className="mini-btn primary" disabled={!!blocker} title={blocker ? `Can't publish yet: ${blocker}` : 'Make it real: the engine runs it and Ship hands it to an agent'} onClick={publish}>
                      <Icon name="check" size={12} /> Publish
                    </button>
                  </>
                ) : (
                  <button className="mini-btn" disabled title="Agent governance isn't connected yet">
                    <Icon name="ship" size={12} /> Ship
                  </button>
                )}
              </>
            ) : (
              <>
                <button className="mini-btn ghost" onClick={() => dispatch({ type: 'select', selection: { type: 'class', kind: eb.owner } })}>
                  <Icon name="classMark" size={12} /> Open {eb.owner}
                </button>
                <span className="tree-spacer" />
                <button className="mini-btn ghost" onClick={() => dispatch({ type: 'overrideBehavior', kind, from: b })} title={`Copy into ${kind} and edit it there`}>
                  <Icon name="revert" size={12} /> Override in {kind}
                </button>
                <button className="mini-btn ghost" onClick={() => dispatch({ type: 'setBehaviorDisabled', kind, name: b.name, disabled: true })}>
                  <Icon name="eyeOff" size={12} /> Switch off
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function IntentInput({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <textarea
      className="intent-input"
      rows={2}
      value={draft}
      placeholder="Optional. Describe what you want so the contract doesn't have to over-specify."
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
    />
  );
}

// ── Tab ──────────────────────────────────────────────────────────────────────

export function BehaviorsTab({ kind, project, dispatch, fromInstance, focus }: { kind: string; project: Project; dispatch: Dispatch<EditorAction>; fromInstance?: boolean; focus?: { key: string; n: number } | null }) {
  const list = effectiveBehaviors(kind, { drafts: true });
  const off = disabledHere(kind);
  const own = list.filter((e) => e.owner === kind);
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set(own.slice(-1).map((e) => e.behavior.id)));
  const [menu, setMenu] = useState(false);
  const addBtn = useRef<HTMLButtonElement>(null);
  const ownCount = useRef(own.length);

  // Open a behavior as soon as it's added.
  useEffect(() => {
    if (own.length > ownCount.current) setOpenIds((s) => new Set(s).add(own[own.length - 1].behavior.id));
    ownCount.current = own.length;
  }, [own.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Go to from the engine report: open that behavior and bring it into view.
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focus) return;
    const name = focus.key.slice(focus.key.lastIndexOf('.') + 1);
    const hit = list.find((e) => `${e.owner}.${e.behavior.name}` === focus.key) ?? list.find((e) => e.behavior.name === name);
    if (!hit) return;
    setOpenIds((s) => new Set(s).add(hit.behavior.id));
    requestAnimationFrame(() => {
      const el = listRef.current?.querySelector<HTMLElement>(`[data-bid="${hit.behavior.id}"]`);
      el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      el?.classList.remove('flash');
      void el?.offsetWidth;
      el?.classList.add('flash');
    });
  }, [focus?.n, kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (id: string) =>
    setOpenIds((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const count = instancesOf(project, kind).length;
  const def = getKind(kind);

  return (
    <div className="behaviors" ref={listRef}>
      <div className="behaviors-bar">
        <p className="hint-note">
          {fromInstance ? (
            <>
              Behaviors belong to class <b className="cls">{kind}</b>; edits apply to all {count} instance{count === 1 ? '' : 's'}.
            </>
          ) : (
            <>
              Every {def.label} runs these. {list.length - own.length > 0 && `${list.length - own.length} inherited.`}
            </>
          )}
        </p>
        <button ref={addBtn} className="mini-btn" onClick={() => setMenu((m) => !m)}>
          <Icon name="plus" size={12} /> Behavior
        </button>
        {menu && (
          <TemplateMenu
            anchor={addBtn.current}
            onClose={() => setMenu(false)}
            onPick={(template) => {
              dispatch({ type: 'addBehavior', kind, template });
              setMenu(false);
            }}
          />
        )}
      </div>

      {list.length === 0 && (
        <div className="empty-state compact">
          <Icon name="spark" size={32} />
          <span>No behaviors yet</span>
          <small>Add one from a template or start blank. It's just a contract: rules, checkpoints, goals and an optional intent.</small>
        </div>
      )}

      {list.map((eb) => (
        <BehaviorCard key={eb.behavior.id} eb={eb} kind={kind} project={project} dispatch={dispatch} open={openIds.has(eb.behavior.id)} onToggle={() => toggle(eb.behavior.id)} />
      ))}

      {off.length > 0 && (
        <div className="switched-off">
          <span className="section-head static">Switched off in {kind}</span>
          {off.map((eb) => (
            <div key={eb.behavior.id} className="off-row">
              <HoverCard as="span" className="bh-name" card={() => <BehaviorHover owner={eb.owner} b={eb.behavior} />}>
                {eb.behavior.name}
              </HoverCard>
              <em className="from-tag">from {eb.owner}</em>
              <span className="tree-spacer" />
              <button className="mini-btn ghost" onClick={() => dispatch({ type: 'setBehaviorDisabled', kind, name: eb.behavior.name, disabled: false })}>
                <Icon name="eye" size={12} /> Switch on
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
