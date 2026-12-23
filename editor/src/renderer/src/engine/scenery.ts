// The painted backdrops the kernel can draw behind a stage (ENGINE.md, "Renderer",
// kernel `render.rs` `sky`). Their pictures live with the picker (components/SceneryPicker.tsx).

import type { FieldValue, SceneNode, Stage } from '../model/types';
import { classDefault } from '../model/kinds';
import { tilemapsOf } from '../model/terrain';
import { TILESETS } from '../components/pixelart';

export type SceneryId = 'Auto' | 'Twilight' | 'Cavern' | 'None';

export interface SceneryDef {
  id: SceneryId;
  label: string;
  description: string;
  /** Parts that can be switched off, as the kernel names them, with a display label. */
  layers: { id: string; label: string }[];
}

export const SCENERIES: SceneryDef[] = [
  { id: 'Auto', label: 'Match tileset', description: 'Twilight, or the cavern when a tilemap uses the cave tileset.', layers: [] },
  {
    id: 'Twilight',
    label: 'Twilight',
    description: 'Starry sky, moon, snowy peaks, hilltop castles and a pine forest.',
    layers: [
      { id: 'stars', label: 'Stars' },
      { id: 'moon', label: 'Moon' },
      { id: 'mountains', label: 'Mountains' },
      { id: 'castles', label: 'Castles' },
      { id: 'forest', label: 'Forest' },
      { id: 'fireflies', label: 'Fireflies' },
    ],
  },
  {
    id: 'Cavern',
    label: 'Cavern',
    description: 'Stalactites, glowing crystals and drifting motes.',
    layers: [
      { id: 'rocks', label: 'Rocks' },
      { id: 'crystals', label: 'Crystals' },
      { id: 'motes', label: 'Motes' },
    ],
  },
  { id: 'None', label: 'Plain colour', description: 'Just the tint, nothing painted.', layers: [] },
];

export const sceneryDef = (id: string): SceneryDef => SCENERIES.find((s) => s.id === id) ?? SCENERIES[0];

const value = (n: SceneNode, key: string, d: FieldValue): FieldValue => n.values[key] ?? classDefault(n.kind, key) ?? d;

/** What `Auto` turns into on this stage, the same rule the kernel uses. */
export function resolveScenery(id: string, stage: Stage): Exclude<SceneryId, 'Auto'> {
  if (id === 'Twilight' || id === 'Cavern' || id === 'None') return id;
  const cave = tilemapsOf(stage).some((m) => {
    const ts = String(value(m, 'tileset', ''));
    return TILESETS.find((t) => t.path === ts || ts.includes(t.style))?.style === 'cave';
  });
  return cave ? 'Cavern' : 'Twilight';
}

/** `scenery_layers` holds the layers switched off, comma-separated. */
export const hiddenLayers = (v: FieldValue | undefined): string[] => String(v ?? '').split(',').map((s) => s.trim()).filter(Boolean);
