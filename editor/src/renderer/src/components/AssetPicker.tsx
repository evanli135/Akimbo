// The `asset` field: a button showing the current asset that opens a picker.
// Images pick from the pixel-art sheet by group (SPRITE_GROUPS), tilesets from
// the styles the kernel draws (TILESETS). Both come from pixelart.ts, so a new
// sprite or style shows up here without touching this file. Audio has no
// library yet, so its button only shows the path.

import { useRef, useState } from 'react';
import { Icon, type IconId } from './icons';
import { SPRITES, SPRITE_GROUPS, TILESETS } from './pixelart';
import { useDismiss, useFloating } from './Dropdown';
import type { FieldDef } from '../model/types';
import { projectArt } from '../model/art';
import { requestUi } from './actions';

type AssetType = NonNullable<FieldDef['assetType']>;

const KIND_ICON: Record<AssetType, IconId> = { image: 'image', tileset: 'tilemap', audio: 'audio' };

const isSpriteName = (v: string) => v in SPRITES || v in projectArt();
const tilesetOf = (v: string) => TILESETS.find((t) => t.path === v) ?? TILESETS.find((t) => v.includes(t.style));

/** "mushroom" → "Mushroom", "tile_snow" → "Tile snow". */
const pretty = (name: string) => name.charAt(0).toUpperCase() + name.slice(1).replace(/_/g, ' ');

export function AssetInput({ value, assetType = 'image', onChange }: { value: string; assetType?: AssetType; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const pickable = assetType !== 'audio';
  const tileset = assetType === 'tileset' ? tilesetOf(value) : undefined;
  const sprite = assetType === 'image' && isSpriteName(value) ? value : undefined;
  const label = tileset ? `${tileset.label} · ${value}` : value;

  return (
    <>
      <button
        ref={button}
        className={`asset-input ${value ? '' : 'empty'} ${open ? 'open' : ''}`}
        title={value || 'No asset'}
        disabled={!pickable}
        onClick={() => setOpen((o) => !o)}
      >
        <span className={`asset-thumb ${sprite || tileset ? 'art' : ''}`}>
          {sprite ? <Icon name={sprite} size={16} art /> : tileset ? <Icon name={tileset.top} size={16} art /> : <Icon name={KIND_ICON[assetType]} size={20} />}
        </span>
        <span className="asset-path">{label || `Choose ${assetType}…`}</span>
        {pickable && <Icon name="chevronDown" size={12} exact className="asset-caret" />}
      </button>
      {open && pickable && (
        <AssetMenu
          anchor={button.current}
          assetType={assetType}
          value={value}
          onPick={(v) => {
            onChange(v);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** What picking nothing means here, e.g. "Class default" showing the class's sprite. */
export interface NoneChoice {
  label: string;
  hint: string;
  sprite?: string;
}

export function AssetMenu({
  anchor,
  assetType,
  value,
  onPick,
  onClose,
  none = { label: 'None', hint: 'draw the class’s own sprite' },
  title = 'Texture',
}: {
  anchor: HTMLElement | null;
  assetType: AssetType;
  value: string;
  onPick: (v: string) => void;
  onClose: () => void;
  none?: NoneChoice;
  title?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const style = useFloating(anchor, ref, { align: 'right', maxHeight: 520 });
  useDismiss(ref, anchor, onClose);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();

  if (assetType === 'tileset') {
    const current = tilesetOf(value);
    return (
      <div className="menu asset-menu" ref={ref} style={style}>
        <div className="menu-title">Tileset</div>
        <div className="asset-tilesets">
          {TILESETS.map((t) => (
            <button key={t.style} className={`asset-tileset ${current?.style === t.style ? 'on' : ''}`} onClick={() => onPick(t.path)} title={t.path}>
              <span className="asset-tiles">
                <Icon name={t.top} size={24} art />
                <Icon name={t.fill} size={24} art />
              </span>
              <span className="asset-tileset-text">
                <span>{t.label}</span>
                <small>{t.path}</small>
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const mine = { id: 'mine', label: 'Your art', names: Object.keys(projectArt()).sort() as string[] };
  const groups = [mine, ...SPRITE_GROUPS]
    .map((g) => ({ ...g, names: (g.names as string[]).filter((n) => !q || n.toLowerCase().includes(q) || g.label.toLowerCase().includes(q)) }))
    .filter((g) => g.names.length > 0);
  const studio = (what: string) => {
    onClose();
    requestUi(what as 'art');
  };
  return (
    <div className="menu asset-menu" ref={ref} style={style}>
      <div className="menu-title">{title}</div>
      <input className="menu-search" autoFocus placeholder="Filter sprites" value={query} onChange={(e) => setQuery(e.target.value)} spellCheck={false} />
      <div className="asset-groups">
        {!q && (
          <button className={`asset-none ${!value ? 'on' : ''}`} onClick={() => onPick('')}>
            {none.sprite && isSpriteName(none.sprite) ? <Icon name={none.sprite} size={16} art /> : <Icon name="x" size={12} exact />} {none.label} <small>{none.hint}</small>
          </button>
        )}
        {!q && (
          <div className="asset-studio-row">
            <button className="mini-btn" onClick={() => studio('art:new')} title="Draw your own sprite, or import a PNG">
              <Icon name="brush" size={12} /> New art…
            </button>
            {value in projectArt() && (
              <button className="mini-btn ghost" onClick={() => studio(`art:${value}`)} title={`Edit ${value} in the Art Studio`}>
                Edit {value}…
              </button>
            )}
          </div>
        )}
        {groups.map((g) => (
          <div key={g.id} className="asset-group">
            <div className="ap-group-label">{g.label}</div>
            <div className="asset-grid">
              {g.names.map((n) => (
                <button key={n} className={`asset-cell ${value === n ? 'on' : ''}`} title={pretty(n)} onClick={() => onPick(n)}>
                  <Icon name={n} size={32} art />
                  <span>{n}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
        {groups.length === 0 && <div className="asset-empty">No sprite matches “{query}”.</div>}
      </div>
    </div>
  );
}
