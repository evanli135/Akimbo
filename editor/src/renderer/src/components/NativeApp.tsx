// The editor's side of the native app (main/menu.ts, main/updates.ts): menu commands,
// project files opened from outside (File ▸ Open, a double-clicked .akimbo file), and the
// update card. Menu commands do exactly what the editor's own buttons do.
import { useEffect, useRef, useState, type Dispatch } from 'react';
import type { EditorAction, EditorState } from '../model/store';
import { sampleProject } from '../model/project';
import { projectFromFile, projectId, revealProjects } from '../model/projectFiles';
import { copyOf, openProject } from './openCopy';
import { requestUi } from './actions';
import type { UpdateState } from '../../../main/updates';
import type { OpenedFile } from '../../../main/menu';

const native = () => (typeof window !== 'undefined' ? window.akimbo?.app : undefined);

export function NativeApp({ state, dispatch }: { state: EditorState; dispatch: Dispatch<EditorAction> }) {
  const live = useRef(state);
  live.current = state;
  const [note, setNote] = useState<{ text: string; bad?: boolean; n: number } | null>(null);
  const [update, setUpdate] = useState<UpdateState>({ kind: 'idle' });
  const [hidden, setHidden] = useState<string | null>(null); // the version the user dismissed

  const say = (text: string, bad?: boolean) => setNote({ text, bad, n: Date.now() });
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 5000);
    return () => clearTimeout(t);
  }, [note]);

  useEffect(() => {
    const app = native();
    if (!app) return;
    const open = (f: OpenedFile) => {
      const p = projectFromFile(f.json, f.path);
      if (typeof p === 'string') return say(`Couldn’t open ${f.path.split(/[\\/]/).pop()}: ${p}.`, true);
      // A copy under a fresh name: opening a file never overwrites a project, or the file.
      openProject(live.current.project, copyOf(p, p.name), dispatch);
      say(`Opened a copy of “${p.name}”. The file itself is left as it was.`);
    };
    const offs = [
      app.onOpenFile(open),
      app.onCommand((c) => {
        const project = live.current.project;
        if (c === 'newProject') openProject(project, copyOf(sampleProject(), 'Untitled'), dispatch);
        else if (c === 'showProjects') revealProjects(projectId(project));
        else if (c === 'exportProject')
          void app.exportProject(project.name, JSON.stringify(project, null, 2)).then((path) => path && say(`Exported “${project.name}” to ${path}`));
        else requestUi(c);
      }),
      app.onUpdate(setUpdate),
    ];
    void app.ready().then((files) => files.forEach(open));
    void app.update().then(setUpdate);
    return () => offs.forEach((off) => off());
  }, [dispatch]);

  const version = 'version' in update ? update.version : null;
  const card =
    (update.kind === 'ready' || update.kind === 'available') && version !== hidden ? (
      <div className="update-card" role="status">
        <div className="update-card-text">
          <b>Akimbo {version}</b> {update.kind === 'ready' ? 'is ready to install.' : 'is out.'}
          <span className="update-card-sub">{update.kind === 'ready' ? 'It installs when you restart, or next time you quit.' : 'Download it from the release page.'}</span>
        </div>
        <div className="update-card-actions">
          <button className="btn" onClick={() => setHidden(version)}>
            Later
          </button>
          <button className="btn primary" onClick={() => void (update.kind === 'ready' ? native()?.installUpdate() : native()?.openReleases())}>
            {update.kind === 'ready' ? 'Restart to update' : 'Download'}
          </button>
        </div>
      </div>
    ) : null;

  return (
    <>
      {card}
      {note && (
        <div className="refused" role="alert" onClick={() => setNote(null)}>
          <span className={`toast${note.bad ? ' bad' : ''}`}>{note.text}</span>
        </div>
      )}
    </>
  );
}
