// The Stage's backdrop: pick a scenery (a picture card per style) and switch its layers.

import { classDefault } from '../model/kinds';
import type { FieldValue, Stage } from '../model/types';
import { hiddenLayers, resolveScenery, SCENERIES, sceneryDef } from '../engine/scenery';
import { Icon } from './icons';
// Stills of the kernel's own drawing at the default tint, rendered by
// `cargo run -p akimbo-kernel --example scenery_thumbs`.
import twilight from '../assets/scenery/twilight.png';
import cavern from '../assets/scenery/cavern.png';

const PICTURES: Record<string, string> = { Twilight: twilight, Cavern: cavern };

/** A field of the Stage being edited (its own value, else the class default). */
function stageValue(stage: Stage, nodeId: string | undefined, key: string): FieldValue | undefined {
  const node = nodeId ? stage.nodes[nodeId] : undefined;
  return node?.values[key] ?? classDefault('Stage', key);
}

export function SceneryPicker({ value, onChange, stage, nodeId }: { value: string; onChange: (v: string) => void; stage: Stage; nodeId?: string }) {
  const tint = String(stageValue(stage, nodeId, 'background') ?? '#1b2547');
  const auto = resolveScenery('Auto', stage);
  const current = sceneryDef(value);
  return (
    <div className="scenery-picker">
      <div className="scenery-cards" role="radiogroup" aria-label="Scenery">
        {SCENERIES.map((s) => {
          const shows = s.id === 'Auto' ? sceneryDef(auto) : s;
          return (
            <button key={s.id} role="radio" aria-checked={value === s.id} className={`scenery-card ${value === s.id ? 'on' : ''}`} title={s.description} onClick={() => onChange(s.id)}>
              <span className="scenery-pic" style={{ backgroundColor: tint, backgroundImage: PICTURES[shows.id] ? `url(${PICTURES[shows.id]})` : undefined }}>
                {s.id === 'Auto' && <em className="scenery-badge">{shows.label}</em>}
              </span>
              <span className="scenery-name">{s.label}</span>
            </button>
          );
        })}
        <button className="scenery-card soon" disabled title="Use your own image as the stage's backdrop. Coming soon.">
          <span className="scenery-pic">
            <Icon name="image" size={16} exact />
            <em className="scenery-badge">Soon</em>
          </span>
          <span className="scenery-name">Your picture</span>
        </button>
      </div>
      <div className="scenery-note">{current.id === 'Auto' ? `${current.description} Now: ${auto}.` : current.description}</div>
    </div>
  );
}

/** Chips for the current scenery's layers: lit = drawn. Stores the switched-off ones. */
export function SceneryLayers({ value, onChange, stage, nodeId }: { value: string; onChange: (v: string) => void; stage: Stage; nodeId?: string }) {
  const style = resolveScenery(String(stageValue(stage, nodeId, 'scenery') ?? 'Auto'), stage);
  const layers = sceneryDef(style).layers;
  const hidden = hiddenLayers(value);
  if (layers.length === 0) return <span className="hint-note">Nothing to switch off.</span>;
  const toggle = (id: string) => onChange((hidden.includes(id) ? hidden.filter((h) => h !== id) : [...hidden, id]).join(','));
  return (
    <div className="scenery-layers">
      {layers.map((l) => (
        <button key={l.id} className={`scenery-layer ${hidden.includes(l.id) ? '' : 'on'}`} aria-pressed={!hidden.includes(l.id)} onClick={() => toggle(l.id)}>
          {l.label}
        </button>
      ))}
    </div>
  );
}
