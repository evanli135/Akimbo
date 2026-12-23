// The native app around the editor: which files it opens, when a Mac build may update itself,
// and what counts as a project file (main/native.ts, model/projectFiles.ts).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { filesIn, hasTeam, isProjectFile } from '../src/main/native';
import { freshName, projectFromFile } from '../src/renderer/src/model/projectFiles';

test('Akimbo opens .akimbo and .akimbo.json files, and never claims other JSON', () => {
  assert.ok(isProjectFile('/x/Fire Hero.akimbo'));
  assert.ok(isProjectFile('C:\\games\\meadow-run.akimbo.json'));
  assert.ok(!isProjectFile('/x/package.json'));
  assert.ok(!isProjectFile('/x/akimbo'));
  // argv[0] is the app; flags aren't files.
  assert.deepEqual(filesIn(['/Applications/Akimbo', '--smoke-test', '/a/b.akimbo', 'notes.txt']), ['/a/b.akimbo']);
});

test('only a Developer ID signed Mac app updates itself (ad-hoc and unsigned builds link to the release)', () => {
  assert.ok(hasTeam('Identifier=dev.akimbo.editor\nTeamIdentifier=AB12CD34EF\n'));
  assert.ok(!hasTeam('Identifier=dev.akimbo.editor\nSignature=adhoc\nTeamIdentifier=not set\n'));
  assert.ok(!hasTeam('code object is not signed at all'));
});

test('an opened file must be a project; a nameless one takes its file name', () => {
  const example = readFileSync('examples/howto-fire-flower.akimbo.json', 'utf8');
  const p = projectFromFile(example, '/x/howto-fire-flower.akimbo.json');
  assert.equal(typeof p, 'object');
  const named = projectFromFile(JSON.stringify({ ...JSON.parse(example), name: '' }), '/x/My Level.akimbo');
  assert.equal(typeof named === 'object' && named.name, 'My Level');
  assert.equal(projectFromFile('{"hello": 1}', '/x/a.akimbo'), 'it isn’t an Akimbo project');
  assert.equal(projectFromFile('nope', '/x/a.akimbo'), 'it isn’t valid JSON');
});

test('project copies keep a unique numeric suffix even at the file name limit', () => {
  const base = 'a'.repeat(50);
  const projects = [base.slice(0, 48), base.slice(0, 46) + '-2'].map(id => ({ id, name: base, updated: 0 }));
  assert.deepEqual(freshName(base, projects), { name: base + ' 3', id: base.slice(0, 46) + '-3' });
  assert.equal(freshName('雪', [{ id: 'project', name: '雪', updated: 0 }]).id, 'project-2');
});
