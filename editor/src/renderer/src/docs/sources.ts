// The Markdown the Docs window shows, bundled at build time from the repo:
// every page in docs/ plus the deep references at the root. One source for
// the repo and the editor, so they never drift apart.

/// <reference types="vite/client" />
import { buildManual } from './manual';

const raw = import.meta.glob(
  ['../../../../../docs/*.md', '../../../../../{SCRIPT,ENGINE,CONTRACTS,GOVERNANCE,EXTENDING,PHILOSOPHY}.md'],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;

const files: Record<string, string> = {};
for (const [path, text] of Object.entries(raw)) {
  files[path.split('/').pop()!] = text;
}

export const MANUAL = buildManual(files);
