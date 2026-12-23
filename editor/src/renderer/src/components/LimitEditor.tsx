// Edit a class's limit on one number field ("health at most max_hp"), right under its row.
// The kernel keeps every instance inside it, whatever changes the field (model/limits.ts).

import { useState, type Dispatch } from 'react';
import type { EditorAction } from '../model/store';
import type { FieldDef, Project } from '../model/types';
import { limitText, limitsOf, ownLimit } from '../model/limits';
import { kindChain } from '../model/kinds';
import { knownNames } from '../model/validate';
import { unknownIdentifiers } from '../model/contracts';

export function LimitEditor({ kind, field, project, dispatch, onDone }: { kind: string; field: FieldDef; project: Project; dispatch: Dispatch<EditorAction>; onDone: () => void }) {
  const own = ownLimit(kind, field.key);
  const inherited = limitsOf(kindChain(kind).slice(1).map((d) => d.kind))[field.key];
  const [min, setMin] = useState(own?.min ?? '');
  const [max, setMax] = useState(own?.max ?? '');
  const known = knownNames(kind, project);
  const problem = (src: string, what: string) => {
    const s = src.trim();
    if (!s || /^-?\d+(\.\d+)?$/.test(s)) return null;
    const bad = unknownIdentifiers(s, known);
    return bad.length ? `${what}: ${kind} has no ${bad.join(', ')}.` : null;
  };
  const problems = [problem(min, 'Lowest'), problem(max, 'Highest')].filter(Boolean) as string[];
  const save = () => {
    dispatch({ type: 'setLimit', kind, key: field.key, limit: min.trim() || max.trim() ? { min, max } : null });
    onDone();
  };
  return (
    <div className="limit-editor" onKeyDown={(e) => (e.key === 'Escape' ? onDone() : e.key === 'Enter' && !problems.length && save())}>
      <div className="limit-head">
        <b>Limit {field.label}</b> on every {kind}
      </div>
      <p className="limit-note">
        The engine keeps it inside these, whatever changes it: a behavior, a potion, a hit, a request. Use a number or a field (<code>max_hp</code>). Leave a side empty for no limit.
        {inherited && (
          <>
            {' '}
            Inherited: {limitText(inherited)}; a side you set here wins.
          </>
        )}
      </p>
      <div className="limit-sides">
        <label>
          At least
          <input className="text-input mono" value={min} placeholder={inherited?.min ?? 'no floor'} onChange={(e) => setMin(e.target.value)} autoFocus spellCheck={false} />
        </label>
        <label>
          At most
          <input className="text-input mono" value={max} placeholder={inherited?.max ?? 'no ceiling'} onChange={(e) => setMax(e.target.value)} spellCheck={false} />
        </label>
      </div>
      {problems.map((p) => (
        <p key={p} className="limit-problem">
          {p}
        </p>
      ))}
      <div className="limit-actions">
        <button className="mini-btn" disabled={problems.length > 0} onClick={save}>
          Save
        </button>
        {own && (
          <button className="mini-btn ghost danger" onClick={() => (dispatch({ type: 'setLimit', kind, key: field.key, limit: null }), onDone())}>
            Remove limit
          </button>
        )}
        <button className="mini-btn ghost" onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  );
}
