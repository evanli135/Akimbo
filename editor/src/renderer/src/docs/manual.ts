// The manual: the repo's own Markdown docs, organized by docs/README.md.
//
// docs/README.md is the table of contents. Each `## Section` heading followed
// by a table of `[Title](file.md)` links becomes a section of the Docs window,
// in that order, so adding a page there adds it to the editor too. The README
// itself is the introduction page.
//
// Pure: takes the files' text (sources.ts reads them at build time; the docs
// test reads them from disk) and never touches the DOM.

export interface ManualPage {
  /** File name without `.md`: `nodes`, `ENGINE`. */
  id: string;
  title: string;
  /** Short line from the README's table. */
  blurb: string;
  section: string;
  text: string;
}

export interface Manual {
  pages: ManualPage[];
  byId: Map<string, ManualPage>;
  sections: { title: string; pages: ManualPage[] }[];
}

/** `docs/nodes.md`, `../ENGINE.md`, `nodes.md#inheritance` → `nodes`. Null for anything that isn't a Markdown file. */
export function pageIdOf(href: string): string | null {
  const path = href.split('#')[0];
  const m = /([^/]+)\.md$/i.exec(path);
  return m ? m[1] : null;
}

/** GitHub-style heading anchor: lower case, punctuation dropped, spaces to dashes. */
export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
}

/** The first `# Heading` of a page, or its id. */
export function titleOf(text: string, fallback: string): string {
  return /^#\s+(.+)$/m.exec(text)?.[1].trim() ?? fallback;
}

/**
 * Build the manual. `files` maps a file name (`nodes.md`, `ENGINE.md`) to its
 * text; `docs/README.md` must be passed as `README.md`.
 */
export function buildManual(files: Record<string, string>): Manual {
  const readme = files['README.md'] ?? '';
  const pages: ManualPage[] = [{ id: 'README', title: 'Introduction', blurb: 'What Akimbo is and how these docs are laid out', section: 'Getting started', text: readme }];
  const sections = new Map<string, ManualPage[]>([['Getting started', [pages[0]]]]);

  let section = '';
  for (const line of readme.split('\n')) {
    const h = /^##\s+(.+)$/.exec(line);
    if (h) {
      section = h[1].trim();
      continue;
    }
    const row = /^\|\s*\[([^\]]+)\]\(([^)]+)\)\s*\|\s*(.*?)\s*\|\s*$/.exec(line);
    if (!row || !section) continue;
    const id = pageIdOf(row[2]);
    const text = id ? files[`${id}.md`] : undefined;
    if (!id || text === undefined || pages.some((p) => p.id === id)) continue;
    const page: ManualPage = { id, title: row[1], blurb: row[3], section, text };
    pages.push(page);
    if (!sections.has(section)) sections.set(section, []);
    sections.get(section)!.push(page);
  }

  return {
    pages,
    byId: new Map(pages.map((p) => [p.id, p])),
    sections: [...sections].map(([title, ps]) => ({ title, pages: ps })),
  };
}

/** Every heading anchor a page offers. */
export function anchorsOf(text: string): Set<string> {
  const out = new Set<string>();
  let fenced = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('```')) fenced = !fenced;
    const h = !fenced && /^#{1,6}\s+(.+)$/.exec(line);
    if (h) out.add(slug(h[1]));
  }
  return out;
}

/** Every Markdown link target in a page, outside code. */
export function linksOf(text: string): string[] {
  const out: string[] = [];
  let fenced = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('```')) fenced = !fenced;
    if (fenced) continue;
    const plain = line.replace(/`[^`]*`/g, '');
    for (const m of plain.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) out.push(m[1]);
  }
  return out;
}
