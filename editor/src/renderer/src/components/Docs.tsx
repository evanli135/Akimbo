// The Docs window: the reference next to the Guide. The Guide is task-first
// ("how do I make an enemy"); Docs is the manual (docs/*.md, in the order
// docs/README.md gives) plus a class reference generated from the classes, so
// every field, default, event and behavior is listed where you can find it.
//
// Pages are addressed by id: a manual page by its file name (`nodes`,
// `ENGINE`), a class as `class/Player`. Links inside the Markdown resolve to
// those ids, so docs written for GitHub work here unchanged.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icon } from './icons';
import { KindIcon } from './KindIcon';
import { Markdown } from '../docs/Markdown';
import { MANUAL } from '../docs/sources';
import { pageIdOf } from '../docs/manual';
import { ClassPage, classTree, docClasses } from '../docs/ClassPage';
import { getKind } from '../model/kinds';
import type { Project } from '../model/types';

/** A place in the docs: a page id and, optionally, a heading anchor in it. */
type Place = { id: string; anchor?: string };

const parse = (s: string): Place => {
  const [id, anchor] = s.split('#');
  return { id: id || 'README', anchor };
};

export function Docs({ start, project, onClose }: { start?: string; project: Project; onClose: () => void }) {
  const classes = useMemo(() => docClasses(), [project]);
  const tree = useMemo(() => classTree(classes), [classes]);
  const classNames = useMemo(() => new Set(classes.map((d) => d.kind)), [classes]);
  const exists = (id: string) => MANUAL.byId.has(id) || (id.startsWith('class/') && classNames.has(id.slice(6)));

  const [history, setHistory] = useState<Place[]>(() => [parse(start ?? 'README')]);
  const [at, setAt] = useState(0);
  const [query, setQuery] = useState('');
  const page = useRef<HTMLElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const here = history[at];

  const go = (s: string) => {
    const p = parse(s);
    if (!exists(p.id)) return;
    if (p.id === here.id && p.anchor === here.anchor) return;
    setHistory((h) => [...h.slice(0, at + 1), p]);
    setAt((i) => i + 1);
  };
  useEffect(() => {
    if (start) go(start);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start]);

  // Land at the top of a new page, or at the heading it links to.
  useEffect(() => {
    const el = page.current;
    if (!el) return;
    const target = here.anchor ? el.querySelector(`[id="${CSS.escape(here.anchor)}"]`) : null;
    if (target) target.scrollIntoView({ block: 'start' });
    else el.scrollTop = 0;
  }, [here]);

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (query) setQuery('');
        else onClose();
      } else if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
        e.preventDefault();
        search.current?.focus();
        search.current?.select();
      } else if ((e.metaKey || e.ctrlKey) && e.key === '[') {
        e.preventDefault();
        setAt((i) => Math.max(0, i - 1));
      } else if ((e.metaKey || e.ctrlKey) && e.key === ']') {
        e.preventDefault();
        setAt((i) => Math.min(history.length - 1, i + 1));
      }
    };
    window.addEventListener('keydown', keys, true);
    return () => window.removeEventListener('keydown', keys, true);
  }, [onClose, query, history.length]);

  const onLink = (href: string) => {
    if (/^https?:/.test(href)) return void window.open(href, '_blank');
    if (href.startsWith('#')) return go(`${here.id}${href}`);
    if (href.startsWith('class/')) return go(href);
    const id = pageIdOf(href);
    if (id) return go(`${id}${href.includes('#') ? href.slice(href.indexOf('#')) : ''}`);
    go(href);
  };
  const codeLink = (code: string) => (classNames.has(code) && code !== here.id.slice(6) ? `class/${code}` : null);

  // Search: page titles first, then pages that mention it; classes by name, then by field or description.
  const q = query.trim().toLowerCase();
  const results = useMemo(() => {
    if (!q) return null;
    const manual = MANUAL.pages
      .map((p) => ({ p, rank: p.title.toLowerCase().includes(q) ? 0 : p.blurb.toLowerCase().includes(q) ? 1 : p.text.toLowerCase().includes(q) ? 2 : 3 }))
      .filter((x) => x.rank < 3)
      .sort((a, b) => a.rank - b.rank)
      .map((x) => x.p);
    const cls = classes
      .map((d) => {
        const name = d.kind.toLowerCase();
        const field = d.fields.find((f) => f.key.includes(q) || f.label.toLowerCase().includes(q));
        const event = (d.events ?? []).find((e) => e.name.toLowerCase().includes(q));
        const rank = name === q ? 0 : name.includes(q) ? 1 : field || event ? 2 : d.description.toLowerCase().includes(q) ? 3 : 4;
        return { d, rank, hit: rank === 2 ? (field ? field.key : event!.name) : undefined };
      })
      .filter((x) => x.rank < 4)
      .sort((a, b) => a.rank - b.rank);
    return { manual, cls };
  }, [q, classes]);

  const manualPage = MANUAL.byId.get(here.id);
  const flat = MANUAL.sections.flatMap((s) => s.pages);
  const i = manualPage ? flat.indexOf(manualPage) : -1;
  const title = manualPage ? manualPage.title : here.id.startsWith('class/') ? here.id.slice(6) : '';

  const navButton = (id: string, label: string, icon: ReactNode, depth = 0, detail?: string) => (
    <button
      key={id}
      className={`guide-tab docs-tab ${here.id === id ? 'active' : ''}`}
      style={depth ? { paddingLeft: 8 + depth * 12 } : undefined}
      onClick={() => go(id)}
      title={detail}
    >
      {icon}
      <span>{label}</span>
      {detail && <span className="docs-tab-detail">{detail}</span>}
    </button>
  );

  return (
    <div className="shortcuts-scrim" onPointerDown={onClose}>
      <div className="shortcuts menu guide-window docs-window" role="dialog" aria-label="Docs" onPointerDown={(e) => e.stopPropagation()}>
        <div className="menu-title shortcuts-title">
          <button className="icon-btn sm docs-hist" disabled={at === 0} onClick={() => setAt(at - 1)} title="Back (⌘[)">
            <Icon name="chevronRight" size={12} exact />
          </button>
          <button className="icon-btn sm docs-hist fwd" disabled={at >= history.length - 1} onClick={() => setAt(at + 1)} title="Forward (⌘])">
            <Icon name="chevronRight" size={12} exact />
          </button>
          <span>Docs{title ? ` — ${title}` : ''}</span>
          <span className="shortcuts-note">⇧F1 opens this anywhere</span>
          <button className="icon-btn sm" onClick={onClose} title="Close (Esc)">
            <Icon name="x" size={14} exact />
          </button>
        </div>
        <div className="guide-body">
          <nav className="guide-nav docs-nav">
            <label className="docs-search">
              <Icon name="search" size={14} />
              <input ref={search} value={query} placeholder="Search docs and classes" onChange={(e) => setQuery(e.target.value)} spellCheck={false} />
            </label>
            {results ? (
              <>
                {results.manual.length > 0 && <div className="docs-nav-head">Manual</div>}
                {results.manual.map((p) => navButton(p.id, p.title, <Icon name="scroll" size={14} />))}
                {results.cls.length > 0 && <div className="docs-nav-head">Classes</div>}
                {results.cls.map(({ d, hit }) => navButton(`class/${d.kind}`, d.label, <KindIcon kind={d.kind} size={14} />, 0, hit))}
                {!results.manual.length && !results.cls.length && <div className="docs-empty pad">Nothing matches “{query}”.</div>}
              </>
            ) : (
              <>
                {MANUAL.sections.map((s) => (
                  <div key={s.title} className="docs-nav-group">
                    <div className="docs-nav-head">{s.title}</div>
                    {s.pages.map((p) => navButton(p.id, p.title, <Icon name="scroll" size={14} />))}
                  </div>
                ))}
                <div className="docs-nav-group">
                  <div className="docs-nav-head">Class reference</div>
                  {tree.map(({ def, depth }) => navButton(`class/${def.kind}`, def.abstract ? def.label.toUpperCase() : def.label, <KindIcon kind={def.kind} size={14} />, depth))}
                </div>
              </>
            )}
          </nav>
          <article className="guide-page docs-page" ref={page} key={here.id}>
            {manualPage ? (
              <>
                <Markdown text={manualPage.text} onLink={onLink} codeLink={codeLink} />
                <div className="guide-pager">
                  {i > 0 && (
                    <button className="btn sm" onClick={() => go(flat[i - 1].id)}>
                      ← {flat[i - 1].title}
                    </button>
                  )}
                  {i < flat.length - 1 && (
                    <button className="btn sm guide-next" onClick={() => go(flat[i + 1].id)}>
                      {flat[i + 1].title} →
                    </button>
                  )}
                </div>
              </>
            ) : here.id.startsWith('class/') && classNames.has(here.id.slice(6)) ? (
              <ClassPage kind={getKind(here.id.slice(6)).kind} project={project} open={go} />
            ) : (
              <p className="docs-empty">That page doesn't exist.</p>
            )}
          </article>
        </div>
      </div>
    </div>
  );
}
