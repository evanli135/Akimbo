// The bottom of the Inspector: the class as Akimbo Script (what agents are
// given), and the Rust each behavior was shipped as (what the engine runs).

import { Rust, Script } from './syntax';
import { useEffect, useMemo, useState } from 'react';
import { effectiveBehaviors } from '../model/kinds';
import { classScriptLines, type ScriptPart } from '../model/script/classScript';
import type { Project, SceneNode } from '../model/types';

type View = 'script' | 'rust';

/** The Inspector tab that's open, and which script lines it's about. */
export type ScriptFocus = 'traits' | 'actions' | 'events' | 'instances';
const lit: Record<ScriptFocus, (part: ScriptPart, text: string) => boolean> = {
  traits: (p) => p === 'fields',
  actions: (p) => p === 'behaviors',
  // Events: where they're declared, and the behavior lines that trigger on or emit one.
  events: (p, t) => p === 'events' || (p === 'behaviors' && !/^\s*(intent:|#)/.test(t) && /\b(on|emits)\b/.test(t.replace(/\s#.*$/, ''))),
  instances: () => false,
};

export function ScriptView({ project, kind, node, focus }: { project: Project; kind: string; node?: SceneNode; focus?: ScriptFocus }) {
  const [view, setView] = useState<View>('script');
  const [copied, setCopied] = useState(false);
  const [rust, setRust] = useState<Record<string, string | null> | null>(null);
  const lines = useMemo(() => classScriptLines(project, kind, node), [project, kind, node]);
  const script = useMemo(() => lines.map((l) => l.text).join('\n'), [lines]);
  // The class line always stays lit; blank lines follow their neighbours.
  const dim = useMemo(() => (focus ? lines.map((l) => l.part !== 'head' && !!l.text.trim() && !lit[focus](l.part, l.text)) : undefined), [lines, focus]);
  const keys = effectiveBehaviors(kind).map(({ behavior: b, owner }) => `${owner}.${b.name}`);
  const keySig = keys.join('|');
  const statusSig = Object.values(project.behaviors)
    .flat()
    .map((b) => `${b.name}:${b.status}:${b.verifiedCode ?? ''}`)
    .join('|');
  const gov = window.akimbo?.governance;

  useEffect(() => {
    if (view !== 'rust' || !gov) return;
    let live = true;
    gov.source(keys).then((r) => live && setRust(r), () => live && setRust({}));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, keySig, statusSig]);

  const rustText = keys
    .map((k) => {
      const src = rust?.[k];
      if (src === undefined) return `// ${k}: loading…`;
      if (src === null) return `// ${k}: not shipped yet. Press Ship and its agent writes it.`;
      return src.trimEnd();
    })
    .join('\n\n');
  const text = view === 'script' ? script : gov ? rustText : '// The shipped code is read from the engine by the desktop app.';

  return (
    <section className="script-view">
      <div className="script-head">
        <span className="panel-title">Script</span>
        <div className="script-toggle" role="tablist">
          <button className={view === 'script' ? 'active' : ''} onClick={() => setView('script')} title="The class as Akimbo Script: exactly what its node agent is given">
            Akimbo Script
          </button>
          <button className={view === 'rust' ? 'active' : ''} onClick={() => setView('rust')} title="The Rust each behavior was shipped as: what the engine runs">
            Engine code
          </button>
        </div>
        <span className="tree-spacer" />
        <button
          className="mini-btn ghost"
          title="Copy to the clipboard"
          onClick={() => {
            navigator.clipboard?.writeText(text).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1200);
            });
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className={`script-text ${view}${dim ? ' focused' : ''}`}>{view === 'script' ? <Script text={text} dim={dim} /> : gov ? <Rust text={text} /> : <span className="syn-comment">{text}</span>}</pre>
    </section>
  );
}
