import { VECTOR } from './glyphs';
import { getKind } from '../model/kinds';
import { Icon } from './icons';
import type { Appearance } from '../model/types';

/**
 * A node kind's icon, tinted by its category: the vector icon for scanning
 * lists, or with `art` the kind's pixel-art sprite.
 */
export function KindIcon({ kind, size = 14, chip, art, look, open }: { kind: string; size?: number; chip?: boolean; art?: boolean; look?: Appearance; open?: boolean }) {
  const def = getKind(kind);
  const name = look?.icon ?? def.glyph ?? def.icon;
  // An expanded row shows the glyph's open variant when it has one (a folder opens).
  const glyph = open && VECTOR[`${name}Open`] ? `${name}Open` : name;
  const color = look?.color ?? def.color;
  return (
    <span className={`kind-icon cat-${def.category} ${art ? 'art' : ''} ${chip ? 'chip' : ''}`} style={color ? { color } : undefined}>
      {art ? <Icon name={def.icon} size={size} art /> : <Icon name={glyph} size={Math.max(14, Math.round(size * 0.84))} exact />}
    </span>
  );
}
