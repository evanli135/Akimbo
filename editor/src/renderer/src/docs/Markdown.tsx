// A small Markdown renderer for the Docs window: the subset our docs use.
// Headings (with anchors), paragraphs, fenced code, tables, lists (nested by
// indent), block quotes, rules; inline code, bold, italics and links. No HTML
// passthrough: the text is always rendered as text.

import { Fragment, type ReactNode } from 'react';
import { slug } from './manual';
import { Rust, Script } from '../components/syntax';

export interface MarkdownProps {
  text: string;
  /** A link was clicked. */
  onLink: (href: string) => void;
  /** Inline code that names something with a page of its own (a class) becomes a link to it. */
  codeLink?: (code: string) => string | null;
  /** Drop the first `# Heading` (the window shows the title itself). */
  skipTitle?: boolean;
}

type Ctx = Pick<MarkdownProps, 'onLink' | 'codeLink'>;

const ESCAPES = /\\([\\`*_{}[\]()#+\-.!<>|])/g;
const INLINE = /(`+)([\s\S]+?)\1|\*\*([\s\S]+?)\*\*|(?<![\w*])\*(?!\s)([^*]+?)\*(?![\w*])|\[([^\]]+)\]\(([^)\s]+)\)/g;

function inline(text: string, ctx: Ctx, key = 'i'): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index! > last) out.push(text.slice(last, m.index).replace(ESCAPES, '$1'));
    const k = `${key}.${n++}`;
    if (m[1]) {
      const code = m[2].trim();
      const target = ctx.codeLink?.(code);
      out.push(
        target ? (
          <a key={k} className="docs-code-link" href={target} onClick={(e) => (e.preventDefault(), ctx.onLink(target))}>
            <code className="guide-k">{code}</code>
          </a>
        ) : (
          <code key={k} className="guide-k">{code}</code>
        ),
      );
    } else if (m[3] !== undefined) out.push(<b key={k}>{inline(m[3], ctx, k)}</b>);
    else if (m[4] !== undefined) out.push(<i key={k}>{inline(m[4], ctx, k)}</i>);
    else {
      const href = m[6];
      out.push(
        <a key={k} className="docs-link" href={href} onClick={(e) => (e.preventDefault(), ctx.onLink(href))}>
          {inline(m[5], ctx, k)}
        </a>,
      );
    }
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last).replace(ESCAPES, '$1'));
  return out;
}

/** Table cells, splitting on pipes that aren't escaped. */
function cells(line: string): string[] {
  const s = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

const isTableRule = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
const LIST_ITEM = /^(\s*)([-*]|\d+\.)\s+(.*)$/;

interface Item {
  text: string;
  children: { ordered: boolean; items: Item[] } | null;
}

/** Parse list lines (already collected) into a tree by indentation. */
function parseList(lines: string[]): { ordered: boolean; items: Item[] } {
  const first = LIST_ITEM.exec(lines[0])!;
  const base = first[1].length;
  const list = { ordered: /\d/.test(first[2]), items: [] as Item[] };
  let sub: string[] = [];
  const flush = () => {
    const cur = list.items[list.items.length - 1];
    if (sub.length && cur) cur.children = parseList(sub);
    sub = [];
  };
  for (const line of lines) {
    const m = LIST_ITEM.exec(line);
    if (m && m[1].length <= base) {
      flush();
      list.items.push({ text: m[3], children: null });
    } else if (m) sub.push(line);
    else if (sub.length) sub.push(line);
    else if (list.items.length) list.items[list.items.length - 1].text += ' ' + line.trim();
  }
  flush();
  return list;
}

function renderList(list: { ordered: boolean; items: Item[] }, ctx: Ctx, key: string): ReactNode {
  const Tag = list.ordered ? 'ol' : 'ul';
  return (
    <Tag key={key} className={list.ordered ? 'guide-steps' : 'guide-list'}>
      {list.items.map((it, i) => (
        <li key={i}>
          {inline(it.text, ctx, `${key}.${i}`)}
          {it.children && renderList(it.children, ctx, `${key}.${i}.c`)}
        </li>
      ))}
    </Tag>
  );
}

export function Markdown({ text, onLink, codeLink, skipTitle }: MarkdownProps) {
  const ctx: Ctx = { onLink, codeLink };
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const out: ReactNode[] = [];
  let i = 0;
  let titled = false;

  while (i < lines.length) {
    const line = lines[i];
    const k = `b${i}`;

    if (!line.trim()) {
      i++;
      continue;
    }

    if (line.startsWith('```')) {
      const lang = line.slice(3).trim();
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) body.push(lines[i++]);
      i++;
      const code = body.join('\n');
      // Contracts and Rust get the same colours as the Inspector; anything else stays plain.
      const shown = lang === 'rust' ? <Rust text={code} /> : !lang && /^(behavior|runs|  runs) /.test(code) ? <Script text={code} /> : code;
      out.push(<pre key={k} className="guide-code docs-code">{shown}</pre>);
      continue;
    }

    const h = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
    if (h) {
      i++;
      const level = h[1].length;
      if (level === 1 && skipTitle && !titled) {
        titled = true;
        continue;
      }
      const Tag = (['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const)[Math.min(level, 6) - 1];
      out.push(
        <Tag key={k} id={slug(h[2])} className="docs-h">
          {inline(h[2], ctx, k)}
        </Tag>,
      );
      continue;
    }

    if (line.trim().startsWith('|') && i + 1 < lines.length && isTableRule(lines[i + 1])) {
      const head = cells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(cells(lines[i++]));
      out.push(
        <div key={k} className="docs-table-wrap">
          <table className="docs-table">
            <thead>
              <tr>{head.map((c, j) => <th key={j}>{inline(c, ctx, `${k}h${j}`)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>{head.map((_, j) => <td key={j}>{inline(r[j] ?? '', ctx, `${k}r${ri}c${j}`)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    if (LIST_ITEM.test(line)) {
      const block: string[] = [];
      while (i < lines.length && lines[i].trim() && (LIST_ITEM.test(lines[i]) || /^\s+\S/.test(lines[i]))) block.push(lines[i++]);
      out.push(renderList(parseList(block), ctx, k));
      continue;
    }

    if (line.startsWith('>')) {
      const body: string[] = [];
      while (i < lines.length && lines[i].startsWith('>')) body.push(lines[i++].replace(/^>\s?/, ''));
      out.push(<p key={k} className="guide-note">{inline(body.join(' '), ctx, k)}</p>);
      continue;
    }

    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      i++;
      out.push(<hr key={k} className="docs-rule" />);
      continue;
    }

    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].startsWith('```') &&
      !/^#{1,6}\s/.test(lines[i]) &&
      !LIST_ITEM.test(lines[i]) &&
      !lines[i].startsWith('>') &&
      !(lines[i].trim().startsWith('|') && i + 1 < lines.length && isTableRule(lines[i + 1]))
    )
      para.push(lines[i++].trim());
    out.push(<p key={k}>{inline(para.join(' '), ctx, k)}</p>);
  }

  return <Fragment>{out}</Fragment>;
}
