// Agent drafts, saved as they arrive. A ship can stop before verification (a stage that
// won't load, a toolchain error, the app closing); without this, code the developer already
// paid for would be thrown away. The next ship for the same contract starts from the draft
// instead of asking the model again. A draft is deleted once a ship has verified it (whether
// it passed or not: then the lock has its report).
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';

interface Draft {
  key: string;
  /** The contract hash it was written for: a draft for another contract is never reused. */
  contract: string;
  code: string;
  at: string;
}

export class Drafts {
  constructor(private dir: string) {}

  private file(key: string): string {
    return join(this.dir, `${key.replace(/[^A-Za-z0-9_.-]/g, '_')}.json`);
  }

  load(key: string, contract: string): string | undefined {
    try {
      const d = JSON.parse(readFileSync(this.file(key), 'utf8')) as Draft;
      return d.key === key && d.contract === contract && d.code.trim() ? d.code : undefined;
    } catch {
      return undefined;
    }
  }

  save(key: string, contract: string, code: string): void {
    try {
      mkdirSync(this.dir, { recursive: true });
      writeFileSync(this.file(key), JSON.stringify({ key, contract, code, at: new Date().toISOString() } satisfies Draft, null, 2));
    } catch {
      /* best effort: a draft that can't be saved only costs a re-write later */
    }
  }

  drop(keys: Iterable<string>): void {
    for (const k of keys) if (existsSync(this.file(k))) rmSync(this.file(k), { force: true });
  }
}
