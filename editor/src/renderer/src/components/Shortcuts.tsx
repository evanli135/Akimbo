import { useEffect, type Dispatch } from 'react';
import type { EditorAction, EditorState } from '../model/store';
import { ACTIONS, keyLabel, type Action } from './actions';
import { Icon } from './icons';

const GROUPS: Action['group'][] = ['Edit', 'Playback', 'Nodes', 'Classes', 'View', 'Help'];

/** Every hotkey, grouped. Opened with ? or from any right-click menu. */
export function Shortcuts({ state, dispatch, onClose }: { state: EditorState; dispatch: Dispatch<EditorAction>; onClose: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === '?') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [onClose]);

  return (
    <div className="shortcuts-scrim" onPointerDown={onClose}>
      <div className="shortcuts menu" onPointerDown={(e) => e.stopPropagation()}>
        <div className="menu-title shortcuts-title">
          <span>Keyboard shortcuts</span>
          <span className="shortcuts-note">Right-click any widget for its actions</span>
          <button className="icon-btn sm" onClick={onClose} title="Close (Esc)">
            <Icon name="x" size={14} exact />
          </button>
        </div>
        <div className="shortcuts-grid">
          {GROUPS.map((g) => (
            <section key={g}>
              <h4>{g}</h4>
              {ACTIONS.filter((a) => a.group === g).map((a) => {
                const ok = !a.when || a.when({ state, dispatch });
                return (
                  <button
                    key={a.id}
                    className={`shortcut-row ${ok ? '' : 'off'}`}
                    disabled={!ok}
                    onClick={() => {
                      onClose();
                      a.run({ state, dispatch });
                    }}
                  >
                    <span>{a.label}</span>
                    <kbd className="cm-key">{keyLabel(a.keys)}</kbd>
                  </button>
                );
              })}
            </section>
          ))}
        </div>
        <div className="shortcuts-foot">While the game is playing, keys go to the game; only {keyLabel('Mod+1').replace('1', '')} shortcuts and Esc reach the editor.</div>
      </div>
    </div>
  );
}
