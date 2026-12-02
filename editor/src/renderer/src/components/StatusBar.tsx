import { Icon } from './icons';
import { activeStage, selectedNode, type EditorState } from '../model/store';

export function StatusBar({ state }: { state: EditorState }) {
  const stage = activeStage(state);
  const sel = state.selection;
  const node = selectedNode(state);
  const path =
    sel?.type === 'class' ? `class ${sel.kind}` : sel?.type === 'global' && node ? `global / ${node.name}` : node ? `${stage.name} / ${node.parent === null ? stage.name : node.name}` : null;
  let verified = 0;
  let total = 0;
  for (const list of Object.values(state.project.behaviors))
    for (const b of list) {
      if (b.draft) continue;
      total++;
      if (b.status === 'verified') verified++;
    }

  return (
    <footer className="statusbar">
      <span className="sb-item">
        <span className={`sb-dot ${state.play === 'stopped' ? 'on' : 'live'}`} />
        <Icon name="kernel" size={16} />
        Rust kernel · wasm · {state.play === 'stopped' ? 'editing' : state.play}
      </span>
      <span className="sb-item">
        <Icon name="lock" size={16} />
        {verified}/{total} behaviors locked
      </span>
      <span className="sb-spacer" />
      {path && <span className="sb-item mono">{path}</span>}
      <span className="sb-item">
        <Icon name="branch" size={16} />
        main
      </span>
      <span className="sb-item mono">v0.1.0</span>
    </footer>
  );
}
