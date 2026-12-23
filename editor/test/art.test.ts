// Project art (model/art.ts): the developer's own sprites and clips, drawn or imported
// in the Art Studio, used like built-in art by classes and the engine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankRows, cleanSheetName, fill, newSheet, resize, setPixel, shift, sliceImage } from '../src/renderer/src/model/art';
import { initialState, reducer } from '../src/renderer/src/model/store';
import { syncProject } from '../src/renderer/src/model/kinds';
import { clipNames, clipOf } from '../src/renderer/src/components/pixelart';
import { rasterizeProject } from '../src/renderer/src/engine/sprites';

test('painting: pixels, fill, shift', () => {
  let r = blankRows(4, 3);
  r = setPixel(r, 1, 1, 'a');
  assert.deepEqual(r, ['....', '.a..', '....']);
  assert.equal(setPixel(r, 9, 9, 'a'), r, 'off the canvas changes nothing');
  assert.deepEqual(fill(['a..a', 'a..a'], 1, 0, 'b'), ['abba', 'abba'], 'fill stops at other colours');
  assert.deepEqual(shift(['ab', '..'], 0, 1), ['..', 'ab']);
});

test('resizing keeps every frame standing on its bottom row', () => {
  const s = { ...newSheet(2, 2), rows: ['..', 'ab'] };
  const big = resize(s, 4, 4);
  assert.deepEqual(big.rows, ['....', '....', '....', '.ab.']);
  assert.equal(big.clips.idle.frames[0].length, 4);
});

test('importing a PNG strip cuts it into frames and builds a palette', () => {
  // 4×2 image: two 2×2 frames. Red, green; then transparent, blue.
  const px = [
    [255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 0, 0], [0, 0, 255, 255],
    [255, 0, 0, 255], [255, 0, 0, 255], [0, 0, 0, 0], [0, 0, 0, 0],
  ];
  const img = { width: 4, height: 2, data: new Uint8ClampedArray(px.flat()) } as unknown as ImageData;
  const cut = sliceImage(img, 2, 2, {});
  assert.equal(cut.frames.length, 2);
  const key = (c: string) => Object.entries(cut.palette).find(([, v]) => v === c)![0];
  assert.deepEqual(cut.frames[0], [key('#ff0000') + key('#00ff00'), key('#ff0000') + key('#ff0000')]);
  assert.deepEqual(cut.frames[1], ['.' + key('#0000ff'), '..']);
  assert.equal(cut.merged, 0);
});

test('a sheet in the project is art like any other: clips, engine sprites, a class sprite', () => {
  let s = initialState();
  syncProject(s.project);
  const hero = { ...newSheet(16, 16), clips: { idle: { fps: 4, loop: true, frames: [blankRows(16, 16)] }, run: { fps: 8, loop: true, frames: [blankRows(16, 16), blankRows(16, 16)] } } };
  s = reducer(s, { type: 'setArt', name: 'hero', sheet: hero });
  syncProject(s.project);
  assert.deepEqual(clipNames('hero'), ['idle', 'run'], 'clip pickers see its clips');
  assert.equal(clipOf('hero', 'run')?.frames.length, 2);
  const r = rasterizeProject(s.project.art!);
  assert.ok(r.sprites.some((x) => x.name === 'hero@run#1'), 'the engine gets every frame');
  assert.ok(r.clips.some((c) => c.name === 'hero@run' && c.frames === 2));
  // Delete is an ordinary, undoable edit.
  s = reducer(s, { type: 'setArt', name: 'hero', sheet: null });
  assert.equal(s.project.art?.hero, undefined);
  syncProject(s.project);
  assert.deepEqual(clipNames('hero'), []);
});

test('sheet names are plain words', () => {
  assert.equal(cleanSheetName('Fire Flower'), 'fire_flower');
  assert.equal(cleanSheetName('BigHero 2'), 'big_hero_2');
});

test('every slime death is a one-shot 16×16 burst that thins out and only uses its palette', async () => {
  const { ANIMATIONS, SPRITES, SPRITE_GROUPS } = await import('../src/renderer/src/components/pixelart');
  const names = ['slime_death', 'cinder_death', 'rime_death', 'blight_death', 'regent_death'] as const;
  assert.deepEqual(SPRITE_GROUPS.find((g) => g.id === 'deaths')?.names, names);
  const lit = (rows: string[]) => rows.join('').replace(/\./g, '').length;
  for (const n of names) {
    const clip = (ANIMATIONS as Record<string, any>)[n].death;
    assert.equal(clip.loop, false, `${n} plays once`);
    const palette = (SPRITES as Record<string, any>)[n].palette;
    for (const f of clip.frames as string[][]) {
      assert.equal(f.length, 16);
      for (const row of f) {
        assert.equal(row.length, 16);
        for (const ch of row) assert.ok(ch === '.' || ch in palette, `${n}: unknown key ${ch}`);
      }
    }
    const counts = (clip.frames as string[][]).map(lit);
    assert.ok(counts[counts.length - 1] < Math.max(...counts) / 2, `${n} fades out: ${counts}`);
    assert.ok(Math.max(...counts) > 40, `${n} is big enough to read as an explosion`);
  }
});

test('every built-in sheet is well formed: even rows, palette keys only, frames its own size, grouped once', async () => {
  const { ANIMATIONS, SPRITES, SPRITE_GROUPS } = await import('../src/renderer/src/components/pixelart');
  const bad: string[] = [];
  const check = (where: string, rows: string[], palette: Record<string, string>, w: number, h: number) => {
    if (rows.length !== h) bad.push(`${where}: ${rows.length} rows, expected ${h}`);
    rows.forEach((r, y) => {
      if (r.length !== w) bad.push(`${where} row ${y}: ${r.length} wide, expected ${w} ("${r}")`);
      for (const ch of r) if (ch !== '.' && !(ch in palette)) bad.push(`${where} row ${y}: key "${ch}" isn't in the palette`);
    });
  };
  for (const [name, s] of Object.entries(SPRITES as Record<string, { rows: string[]; palette: Record<string, string> }>)) {
    const w = s.rows[0].length;
    check(name, s.rows, s.palette, w, s.rows.length);
    const clips = (ANIMATIONS as Record<string, Record<string, { frames: string[][] }>>)[name] ?? {};
    for (const [clip, c] of Object.entries(clips)) c.frames.forEach((f, i) => check(`${name}@${clip}#${i}`, f, s.palette, w, s.rows.length));
  }
  for (const sheet of Object.keys(ANIMATIONS)) if (!(sheet in SPRITES)) bad.push(`${sheet}: clips without a sprite`);
  const grouped = SPRITE_GROUPS.flatMap((g) => g.names as string[]);
  for (const n of grouped) if (!(n in SPRITES)) bad.push(`group names a missing sprite: ${n}`);
  const twice = grouped.filter((n, i) => grouped.indexOf(n) !== i);
  if (twice.length) bad.push(`grouped twice: ${twice.join(', ')}`);
  assert.deepEqual(bad, []);
});

test('the Power Lab player variants are in the built-in library', async () => {
  const { ANIMATIONS, SPRITE_GROUPS } = await import('../src/renderer/src/components/pixelart');
  const variants = SPRITE_GROUPS.find((g) => g.id === 'variants')!.names as string[];
  for (const n of ['fire_player', 'hammer_player', 'umbrella_player', 'fireball', 'thrown_hammer']) assert.ok(variants.includes(n), n);
  for (const n of ['fire_player', 'hammer_player', 'umbrella_player', 'frost_player', 'royal_player'])
    assert.deepEqual(Object.keys((ANIMATIONS as Record<string, object>)[n]).sort(), ['fall', 'idle', 'jump', 'run'], `${n} plays like the player`);
});
