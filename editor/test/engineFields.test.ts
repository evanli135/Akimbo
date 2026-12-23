// The Inspector's "engine" badges (model/engineFields.ts) must match the fields
// the kernel really touches. Reads the kernel's source; fails on drift either way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINE_FIELDS, engineField } from '../src/renderer/src/model/engineFields';
import { sampleProject } from '../src/renderer/src/model/project';
import { allFields, syncProject } from '../src/renderer/src/model/kinds';

const KERNEL = join(process.cwd(), '..', 'engine', 'crates', 'kernel', 'src');
/** Keys the kernel reads that aren't node fields: event data and scene JSON. */
const NOT_FIELDS = new Set(['amount', 'field', 'seconds', 'list', 'ref']);

function kernelFields(): Set<string> {
  const out = new Set<string>();
  // api.rs is the behavior API: its keys are doc examples, not engine reads.
  for (const f of readdirSync(KERNEL).filter((f) => f.endsWith('.rs') && f !== 'api.rs')) {
    const src = readFileSync(join(KERNEL, f), 'utf8');
    for (const m of src.matchAll(/\.(?:text|boolean|num|num_or|vec2|vec2_or|get|set|contains_key)\("([a-z_]+)"|has\(e, "([a-z_]+)"\)/g)) {
      const key = m[1] ?? m[2];
      if (!NOT_FIELDS.has(key)) out.add(key);
    }
  }
  return out;
}

test('engine badges: every field the kernel touches is explained, and nothing else', () => {
  const kernel = kernelFields();
  const catalog = new Set(Object.keys(ENGINE_FIELDS));
  const missing = [...kernel].filter((k) => !catalog.has(k));
  const stale = [...catalog].filter((k) => !kernel.has(k));
  assert.deepEqual(missing, [], `kernel reads these but model/engineFields.ts doesn't explain them`);
  assert.deepEqual(stale, [], `model/engineFields.ts explains these but the kernel never reads them`);
});

test('engine badges: a name means what the engine does on that class', () => {
  syncProject(sampleProject());
  assert.ok(engineField('Collectible', 'collected'), 'collected is explained on a coin');
  assert.ok(engineField('Player', 'collects'));
  for (const [k, f] of [['SoundEmitter', 'range'], ['Enemy', 'speed']]) assert.ok(allFields(k).some((x) => x.key === f), `${k} declares ${f}`);
  assert.equal(engineField('SoundEmitter', 'range'), null, 'a sound’s range is not a weapon’s');
  assert.equal(engineField('Enemy', 'speed'), null, 'patrol speed is read by a behavior, not the engine');
});
