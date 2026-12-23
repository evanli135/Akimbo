// The pop-out a block's drop plays (ENGINE.md, "Blocks"). The kernel places the item and sends it
// `Dropped`; these two behaviors are the library default for what happens next. They are ordinary
// behaviors: change their intent, replace them, or subclass and write your own.
import { behavior, item, type Behavior } from './contracts';
import type { FieldDef } from './types';

export const POP_FIELDS: FieldDef[] = [
  { key: 'pop_time', label: 'Pop Time', type: 'float', default: 0.4, unit: 's', min: 0.05, max: 5, step: 0.05, hint: 'How long it takes to rise out of a block that dropped it.', group: 'Pop-out' },
  { key: 'rise', label: 'Rise', type: 'float', default: 1, unit: 'tiles', min: 0, max: 8, step: 0.25, hint: 'How far it rises out of the block.', group: 'Pop-out' },
  // Bookkeeping for the pop: the time it began and where from. Not for editing.
  { key: 'pop_start', label: 'Pop Start', type: 'float', default: -1, showIf: () => false, group: 'Pop-out' },
  { key: 'pop_from', label: 'Pop From', type: 'vec2', default: { x: 0, y: 0 }, showIf: () => false, group: 'Pop-out' },
];

export function popBehaviors(): Behavior[] {
  return [
    behavior('PopStart', { kind: 'event', event: 'Dropped' }, {
      intent: 'A block dropped this: remember the time, and the bottom of the block it came from, as the start of the pop-out.',
      rules: [item('writes', { fields: ['pop_start', 'pop_from'] })],
    }),
    behavior('PopRise', { kind: 'tick' }, {
      intent: 'While a pop-out is under way (pop_start is not -1), rise out of the block: from where the pop began, move up `rise` tiles over `pop_time` seconds, then rest on top of it.',
      rules: [item('writes', { fields: ['position'] })],
    }),
  ];
}
