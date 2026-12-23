// The manual (docs/*.md) is shown in the editor's Docs window, organized by
// docs/README.md. A page that isn't in that index can't be found there, and a
// link that points nowhere is a dead end in both places. Both fail here.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { anchorsOf, buildManual, linksOf, pageIdOf, slug } from '../src/renderer/src/docs/manual';

const root = join(import.meta.dirname, '../../..'); // from out/test
const DEEP = ['SCRIPT', 'ENGINE', 'CONTRACTS', 'GOVERNANCE', 'EXTENDING', 'PHILOSOPHY'];
// Repo files the docs may mention that aren't part of the manual (they open on GitHub, not in the editor).
const OUTSIDE = new Set(['MVP', 'TODO', 'CLAUDE']);

const files: Record<string, string> = {};
for (const f of readdirSync(join(root, 'docs'))) if (f.endsWith('.md')) files[f] = readFileSync(join(root, 'docs', f), 'utf8');
for (const d of DEEP) files[`${d}.md`] = readFileSync(join(root, `${d}.md`), 'utf8');
const manual = buildManual(files);

test('every page in docs/ is in the README index', () => {
  const missing = Object.keys(files)
    .map((f) => f.replace(/\.md$/, ''))
    .filter((id) => !manual.byId.has(id));
  assert.deepEqual(missing, [], `not listed in docs/README.md: ${missing.join(', ')}`);
});

test('every link in the manual leads somewhere', () => {
  const broken: string[] = [];
  for (const page of manual.pages) {
    for (const href of linksOf(page.text)) {
      if (/^https?:/.test(href)) continue;
      const [path, anchor] = href.split('#');
      const id = path ? pageIdOf(path) : page.id;
      if (!id) continue; // a source file (`model/engineFields.ts`): fine to mention
      if (OUTSIDE.has(id)) continue;
      const target = manual.byId.get(id);
      if (!target) broken.push(`${page.id}: ${href}`);
      else if (anchor && !anchorsOf(target.text).has(anchor)) broken.push(`${page.id}: ${href} (no heading "${anchor}")`);
    }
  }
  assert.deepEqual(broken, []);
});

test('heading anchors follow GitHub', () => {
  assert.equal(slug('Key fields: how the engine knows what something can do'), 'key-fields-how-the-engine-knows-what-something-can-do');
  assert.equal(slug('D1 — Field ownership: single writer'), 'd1--field-ownership-single-writer');
  assert.equal(slug('The `animation` field'), 'the-animation-field');
});
