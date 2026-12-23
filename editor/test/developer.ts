// A developer at the editor, for tests: every step is an action the UI dispatches (New subclass,
// a field in the Inspector, a contract typed in the Behaviors tab, Paint, placing a node), so a
// test built with it proves the steps work in the editor, not just in the engine.
import assert from 'node:assert/strict';
import { reducer, initialState, activeStage, type EditorAction, type EditorState } from '../src/renderer/src/model/store';
import { classDefault, syncProject } from '../src/renderer/src/model/kinds';
import { parseBehavior } from '../src/renderer/src/model/script/contract';
import { validateBehavior } from '../src/renderer/src/model/validate';
import { newField } from '../src/renderer/src/model/extend';
import { paintCell } from '../src/renderer/src/model/terrain';
import { sampleProject } from '../src/renderer/src/model/project';
import type { FieldDef, FieldValue, Project, SceneNode } from '../src/renderer/src/model/types';

/** Starts where the editor's **New project** does: a copy of the sample game. */
export function developer(name?: string, id?: string) {
  const start: Project | undefined = name ? { ...structuredClone(sampleProject()), name, id: id ?? name } : undefined;
  let s: EditorState = initialState(start);
  syncProject(s.project);
  const run = (a: EditorAction) => {
    const before = s.refused?.n;
    s = reducer(s, a);
    syncProject(s.project); // the app re-syncs the registry on every render
    assert.equal(s.refused?.n, before, `the editor refused ${a.type}: ${s.refused?.text}`);
  };
  const nodes = () => Object.values(activeStage(s).nodes);
  const d = {
    run,
    get state() {
      return s;
    },
    get project() {
      return s.project;
    },
    /** Library → right-click a class → **New subclass**, then rename it. */
    newClass(base: string, name: string) {
      if (!s.project.registered?.includes(base) && !s.project.classes.some((c) => c.kind === base)) run({ type: 'registerClass', kind: base });
      run({ type: 'addClass', base });
      const made = (s.selection as { kind: string }).kind;
      run({ type: 'renameClass', kind: made, name });
    },
    /** The class's big picture in the Inspector → pick a sprite sheet. */
    sprite(kind: string, sheet: string) {
      run({ type: 'setClassSprite', kind, sprite: sheet });
    },
    /** A field of the class, set in its Traits tab (every instance follows). */
    set(kind: string, values: Record<string, FieldValue>) {
      for (const [key, value] of Object.entries(values)) run({ type: 'setClassDefault', kind, key, value });
    },
    /** Traits → **Add field to <class>**. */
    field(kind: string, key: string, type: FieldDef['type'], extra: Partial<FieldDef> = {}) {
      run({ type: 'addField', kind, field: newField(key, type, extra) });
    },
    /** Behaviors → **+ Behavior** → blank, the contract typed as Akimbo Script, then **Publish**. */
    behavior(kind: string, script: string) {
      const parsed = parseBehavior(script);
      assert.deepEqual(parsed.issues.map((i) => i.message), [], `script for ${parsed.behavior.name}`);
      run({ type: 'addBehavior', kind, template: 'blank' });
      const draft = s.project.behaviors[kind].at(-1)!;
      const { id: _id, ...contract } = parsed.behavior;
      run({ type: 'updateBehavior', kind, id: draft.id, patch: { ...contract, draft: false } });
      const b = s.project.behaviors[kind].find((x) => x.name === parsed.behavior.name)!;
      const issues = validateBehavior(kind, b, s.project);
      assert.deepEqual(issues.map((e) => `${e.level}: ${e.message}`), [], `${kind}.${b.name} is a contract the editor accepts`);
    },
    /** Drag a class from the Browser onto the stage, then set the instance's values. */
    place(kind: string, values: Record<string, FieldValue>, name?: string): string {
      run({ type: 'addNode', kind, parentId: activeStage(s).rootId, values });
      const id = (s.selection as { id: string }).id;
      if (name) run({ type: 'rename', id, name });
      return id;
    },
    /** The Paint tool (`B`) on a tilemap: pick a block, click cells. */
    paint(mapName: string, kind: string, cells: [number, number][]) {
      // The Paint strip lists every block; using a library one adds it to the project.
      if (!s.project.registered?.includes(kind) && !s.project.classes.some((c) => c.kind === kind)) run({ type: 'registerClass', kind });
      for (const [x, y] of cells) {
        const map = nodes().find((n) => n.kind === 'Tilemap' && n.name === mapName)!;
        const values = paintCell(map, x, y, kind);
        assert.ok(values, `paint ${kind} at ${x},${y}`);
        run({ type: 'setFields', target: 'node', id: map.id, values: values!, label: 'Paint' });
      }
    },
    node(name: string): SceneNode {
      const n = nodes().find((x) => x.name === name);
      assert.ok(n, `a node called ${name}`);
      return n!;
    },
    global(kind: string): SceneNode {
      return Object.values(s.project.globals).find((g) => g.kind === kind)!;
    },
    /** Keyboard (Browser → Global) → Bindings → add an input. */
    bind(input: string, keys: string[]) {
      const kb = d.global('Keyboard');
      run({ type: 'setField', target: 'global', id: kb.id, key: 'bindings', value: { ...((kb.values.bindings ?? classDefault('Keyboard', 'bindings')) as object), [input]: keys } });
    },
  };
  return d;
}
