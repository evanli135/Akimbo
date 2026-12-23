// The save picker next to Play: which save file Play reads and writes, so a
// developer can keep several test saves ("World 2", "Boss, 1 life") and jump
// between them. It edits the Save global's Slot and Resume fields; the files
// themselves live in savegame.ts.

import { useEffect, useState, type Dispatch, type MouseEvent } from 'react';
import { classDefault, hasKind, isKindOf } from '../model/kinds';
import { clearSave, copySave, describeSave, freeSlot, listSaves, readSave, SAVE_EVENT, saveSlot, writeSave } from '../model/savegame';
import type { EditorAction, EditorState } from '../model/store';
import { openMenu, type MenuEntry } from './ContextMenu';
import { Icon } from './icons';

/** Re-render whenever any save file changes. */
export function useSaveFiles(): void {
  const [, bump] = useState(0);
  useEffect(() => {
    const on = () => bump((n) => n + 1);
    window.addEventListener(SAVE_EVENT, on);
    return () => window.removeEventListener(SAVE_EVENT, on);
  }, []);
}

export function SaveSwitcher({ state, dispatch }: { state: EditorState; dispatch: Dispatch<EditorAction> }) {
  useSaveFiles();
  const project = state.project;
  const node = Object.values(project.globals).find((g) => hasKind(g.kind) && isKindOf(g.kind, 'Save'));
  const slot = saveSlot(project);
  const file = readSave(project, slot);
  const playing = state.play !== 'stopped';

  const setSave = (key: string, value: number | boolean) => node && dispatch({ type: 'setField', target: 'global', id: node.id, key, value });

  const open = (e: MouseEvent) => {
    if (!node) {
      openMenu(e, [
        { heading: 'No save file yet' },
        { label: 'Add Save to this project', icon: 'save', hint: 'Adds the Save global: progress that survives quitting, in switchable slots.', onSelect: () => dispatch({ type: 'registerClass', kind: 'Save' }) },
      ]);
      return;
    }
    const resume = Boolean(node.values.resume ?? classDefault(node.kind, 'resume'));
    const saves = listSaves(project);
    if (!saves.some((s) => s.slot === slot)) saves.push({ slot, file });
    saves.sort((a, b) => a.slot - b.slot);
    const name = file.name || `Slot ${slot}`;
    const stages = project.stages;

    const items: MenuEntry[] = [
      { heading: 'Play uses' },
      ...saves.map(({ slot: n, file: f }): MenuEntry => ({
        label: describeSave(project, n, f),
        icon: 'save',
        checked: n === slot,
        hint: f.saved_at ? `Slot ${n}, saved ${new Date(f.saved_at).toLocaleString()}` : `Slot ${n}: nothing saved yet`,
        onSelect: () => setSave('slot', n),
      })),
      { label: 'New empty save', icon: 'plus', hint: 'A fresh file in the next free slot: test a first play-through.', onSelect: () => setSave('slot', freeSlot(project)) },
      'sep',
      { heading: name },
      { label: 'Resume from this save', icon: 'play', checked: resume, hint: 'On: Play starts at the save\'s last stage with its score and lives. Off: Play starts in the stage open in the editor.', onSelect: () => setSave('resume', !resume) },
      {
        label: 'Start at stage',
        icon: 'stage',
        hint: 'Set this save\'s progress by hand: the stages before it count as cleared.',
        submenu: stages.map((st, i): MenuEntry => ({
          label: st.name,
          icon: 'stage',
          checked: file.saved_at > 0 && file.last_stage === st.id,
          onSelect: () => {
            writeSave(project, { last_stage: st.id, cleared: stages.slice(0, i).map((x) => x.id) }, slot);
            if (!resume) setSave('resume', true);
          },
        })),
      },
      {
        label: 'Duplicate',
        icon: 'copy',
        disabled: !file.saved_at,
        hint: file.saved_at ? 'Copy this save to a new slot and switch to the copy, so you can test from here without losing it.' : 'Nothing saved in this slot yet.',
        onSelect: () => {
          const to = freeSlot(project);
          copySave(project, slot, to, `${name} copy`);
          setSave('slot', to);
        },
      },
      { label: 'Rename…', icon: 'brush', hint: 'Name it in the Save Inspector.', onSelect: () => dispatch({ type: 'select', selection: { type: 'global', id: node.id } }) },
      {
        label: 'Clear',
        icon: 'trash',
        danger: true,
        disabled: !file.saved_at && !file.name,
        onSelect: () => window.confirm(`Clear ${name}? Its progress is lost.`) && clearSave(project, slot),
      },
    ];
    openMenu(e, items);
  };

  const label = !node ? 'No save' : file.name || `Slot ${slot}`;
  return (
    <button
      className="save-switch"
      disabled={playing}
      title={playing ? 'Stop to switch saves' : node ? `Play uses ${describeSave(project, slot, file)}. Click to switch, copy or edit saves.` : 'Add a save file'}
      onClick={open}
      onContextMenu={open}
    >
      <Icon name="save" size={14} />
      <span>{label}</span>
      <Icon name="chevronDown" size={12} />
    </button>
  );
}
