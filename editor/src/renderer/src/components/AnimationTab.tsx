// The Inspector's Animation tab: the sprite a node draws, every clip on it, and which
// clip plays when, as animation rules the engine follows every tick (model/animations.ts).
// Nothing here needs code: a rule is a clip and a condition, like a trigger's `only if`.

import { type Dispatch } from 'react';
import { Icon } from './icons';
import { ClipPreview, useClock } from './ClipPicker';
import { ANIMATIONS, SPRITES, clipNames, clipOf } from './pixelart';
import { requestBehavior, requestUi } from './actions';
import { TextInput } from './fields';
import { animRulesOf, ownAnimRules, suggestRules, type AnimRule } from '../model/animations';
import { animRuleProblem } from '../model/validate';
import { effectiveBehaviors, getKind, isKindOf, kindChain } from '../model/kinds';
import { ruleList } from '../model/contracts';
import { projectSprite } from '../model/art';
import type { ArtSheet } from '../model/art';
import { useLiveValue } from '../engine/live';
import type { EditorAction } from '../model/store';
import type { Project, SceneNode, Stage } from '../model/types';

/** Can this class draw (and so animate)? Editor-only classes, blocks and tilemaps can't. */
export function animates(kind: string): boolean {
  const d = getKind(kind);
  return !d.noArt && !isKindOf(kind, 'Block') && !isKindOf(kind, 'Tilemap') && !isKindOf(kind, 'Stage') && d.scope !== 'global';
}

/** A built-in sheet as an Art Studio sheet, so "Edit" can start from it (same name: the copy wins in this project). */
function builtinSheet(name: string): ArtSheet | null {
  const base = (SPRITES as Record<string, { palette: Record<string, string>; rows: string[] }>)[name];
  if (!base) return null;
  const clips = (ANIMATIONS as Record<string, Record<string, { fps: number; loop: boolean; frames: string[][] }>>)[name] ?? {};
  return {
    w: base.rows[0].length,
    h: base.rows.length,
    palette: { ...base.palette },
    rows: [...base.rows],
    clips: Object.fromEntries(Object.entries(clips).map(([c, v]) => [c, { fps: v.fps, loop: v.loop, frames: v.frames.map((f) => [...f]) }])),
  };
}

export function AnimationTab({ kind, node, stage, project, sheet, dispatch }: { kind: string; node?: SceneNode; stage: Stage; project: Project; sheet: string; dispatch: Dispatch<EditorAction> }) {
  const t = useClock();
  const live = useLiveValue(node?.id, 'animation') as string | undefined;
  const chain = kindChain(kind).map((d) => d.kind);
  const { rules, from } = animRulesOf(chain);
  const own = ownAnimRules(kind);
  const clips = clipNames(sheet);
  const writers = effectiveBehaviors(kind).filter(({ behavior: b }) => !b.draft && ruleList(b, 'writes').some((w) => w === 'animation'));
  const editable = project.art?.[sheet] !== undefined;
  const sprites = (node?.children ?? []).map((id) => stage.nodes[id]).filter((c): c is SceneNode => !!c && isKindOf(c.kind, 'Sprite'));

  const set = (next: AnimRule[] | null, label?: string) => dispatch({ type: 'setAnimations', kind, rules: next, label });
  const edit = (i: number, patch: Partial<AnimRule>) => set(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...rules];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    set(next, 'Reorder animation rules');
  };
  const useRules = () => {
    set(suggestRules(clips), `Animation rules for ${kind}`);
    // Inherited ones are switched off for this class; its own are removed (undo brings them back).
    for (const { behavior: b, owner } of writers) dispatch(owner === kind ? { type: 'deleteBehavior', kind, id: b.id } : { type: 'setBehaviorDisabled', kind, name: b.name, disabled: true });
  };
  const openArt = () => {
    if (!editable) {
      const copy = builtinSheet(sheet);
      if (copy) dispatch({ type: 'setArt', name: sheet, sheet: copy, label: `Copy ${sheet} into the project` });
    }
    requestUi(`art:${sheet}`);
  };
  const unused = clips.filter((c) => !rules.some((r) => r.clip === c));
  const inherited = !own?.length && from !== null;

  return (
    <div className="anim-tab">
      <section className="anim-sprite">
        <div className="anim-sprite-pic">{clips.length ? <ClipPreview sheet={sheet} clip={live && clips.includes(live) ? live : clips.includes('idle') ? 'idle' : clips[0]} t={t} size={64} /> : <Icon name={sheet} size={64} art />}</div>
        <div className="anim-sprite-info">
          <div className="anim-sprite-name">
            <Icon name="image" size={12} /> <code>{sheet}</code>
            <span className="anim-muted">
              {clips.length} clip{clips.length === 1 ? '' : 's'} · {editable ? 'your art' : projectSprite(sheet) ? 'your art' : 'built-in art'}
            </span>
          </div>
          <p className="anim-muted">
            {sprites.length
              ? `Drawn by its Sprite child${sprites.length > 1 ? ` (the first of ${sprites.length})` : ''}. Change it from the picture at the top of the Inspector.`
              : `The ${kind} class's sprite. Change it from the picture at the top of the Inspector.`}
          </p>
          <div className="anim-actions">
            <button className="mini-btn" onClick={openArt} title={editable ? 'Open this sheet in the Art Studio' : 'Copies the built-in sheet into your project (same name, so yours is used), then opens it'}>
              <Icon name="brush" size={12} /> {editable ? 'Edit in Art Studio' : 'Edit a copy in Art Studio'}
            </button>
            <button className="guide-link" onClick={() => requestUi('guide:animation')}>
              How animation works
            </button>
          </div>
        </div>
      </section>

      <section className="anim-who">
        <h4>Which clip plays</h4>
        {rules.length ? (
          <p>
            The engine plays the <b>first</b> clip whose condition holds, every tick. No code.
            {inherited && (
              <>
                {' '}
                These rules come from <b>{from}</b>.{' '}
                <button className="link-btn" onClick={() => set(rules.map((r) => ({ ...r })), `Own animation rules for ${kind}`)}>
                  Customize for {kind}
                </button>
              </>
            )}
            {!inherited && from && chain.slice(1).some((k) => ownAnimRules(k)?.length) && (
              <>
                {' '}
                <button className="link-btn" onClick={() => set(null, `Inherit animation rules`)}>
                  Use the parent's rules
                </button>
              </>
            )}
          </p>
        ) : writers.length ? (
          <p>
            Code picks the clip: {writers.map(({ behavior: b, owner }, i) => (
              <span key={b.id}>
                {i > 0 && ', '}
                <button className="link-btn" onClick={() => requestBehavior(`${owner}.${b.name}`)}>
                  {owner}.{b.name}
                </button>
              </span>
            ))}
            . To choose clips yourself, switch to rules: that {writers.every((w) => w.owner === kind) ? 'removes' : 'switches off'} {writers.length === 1 ? 'it' : 'them'} for {kind} (undo brings {writers.length === 1 ? 'it' : 'them'} back) and fills in rules for the clips below.
          </p>
        ) : (
          <p>Nothing switches clips: {kind} always plays its Animation field ({String(node?.values.animation ?? 'idle')}). Add rules to play a clip when something is true.</p>
        )}
        {rules.length > 0 && writers.length > 0 && (
          <p className="anim-problem">
            {writers.map(({ behavior: b, owner }) => `${owner}.${b.name}`).join(', ')} also write{writers.length === 1 ? 's' : ''} the clip. Only one may: switch {writers.length === 1 ? 'it' : 'them'} off in Behaviors, or remove the rules.
          </p>
        )}
        {!rules.length && (
          <div className="anim-actions">
            <button className="mini-btn primary" disabled={!clips.length} onClick={useRules}>
              <Icon name="frames" size={12} /> {writers.length ? 'Use rules instead' : 'Add rules'}
            </button>
          </div>
        )}
      </section>

      {rules.length > 0 && (
        <section className="anim-rules">
          {rules.map((r, i) => {
            const problem = animRuleProblem(kind, r, clips, project);
            const playing = live !== undefined && live === r.clip;
            return (
              <div key={i} className={`anim-rule ${playing ? 'playing' : ''}`}>
                <div className="anim-rule-pic">{clipOf(sheet, r.clip) ? <ClipPreview sheet={sheet} clip={r.clip} t={t} size={36} /> : <span className="anim-missing">?</span>}</div>
                <div className="anim-rule-main">
                  <div className="anim-rule-line">
                    <span className="anim-kw">play</span>
                    <select className="anim-clip" value={r.clip} disabled={inherited} onChange={(e) => edit(i, { clip: e.target.value })}>
                      {[...new Set([...clips, r.clip])].map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <span className="anim-kw">{r.when ? 'when' : i === rules.length - 1 ? 'otherwise' : 'always'}</span>
                    {playing && <span className="live-value">playing</span>}
                  </div>
                  {inherited ? (
                    <code className="anim-when-ro">{r.when || '(always)'}</code>
                  ) : (
                    <TextInput value={r.when} mono onChange={(v) => edit(i, { when: v })} />
                  )}
                  {problem && <p className={problem.level === 'error' ? 'anim-problem' : 'anim-warn'}>{problem.message}</p>}
                  {!r.when && i < rules.length - 1 && <p className="anim-warn">No condition: this always matches, so the rules below it never play.</p>}
                </div>
                {!inherited && (
                  <div className="anim-rule-tools">
                    <button className="icon-btn ghost sm" title="Move up (checked earlier)" disabled={i === 0} onClick={() => move(i, -1)}>
                      ↑
                    </button>
                    <button className="icon-btn ghost sm" title="Move down" disabled={i === rules.length - 1} onClick={() => move(i, 1)}>
                      ↓
                    </button>
                    <button className="icon-btn ghost sm" title="Remove this rule" onClick={() => set(rules.filter((_, j) => j !== i), 'Remove animation rule')}>
                      <Icon name="x" size={12} />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          {!inherited && (
            <div className="anim-actions">
              {unused.map((c) => (
                <button key={c} className="clip-chip" title={`Add a rule for ${c}`} onClick={() => set([{ clip: c, when: '' }, ...rules], `Add ${c} rule`)}>
                  <ClipPreview sheet={sheet} clip={c} t={t} />
                  <span>+ {c}</span>
                </button>
              ))}
              <button className="mini-btn ghost" onClick={() => set(null, 'Remove animation rules')} title="Remove these rules (the class then inherits its parent's, if any)">
                <Icon name="trash" size={12} /> Remove rules
              </button>
            </div>
          )}
          <p className="anim-muted">
            Conditions use the node's fields and senses: <code>grounded</code>, <code>velocity.x</code>, <code>velocity.y</code>, <code>air_time</code>, <code>health</code>, <code>invincible</code>, <code>abs(…)</code>, <code>and</code> / <code>or</code> / <code>not</code>. A new rule goes on top; the last one usually has no condition.
          </p>
        </section>
      )}
    </div>
  );
}
