// The project menu in the top bar: switch between project files, start a new one,
// duplicate or rename this one (model/projectFiles.ts, main/projects.ts).
import { useState, type Dispatch } from 'react';
import { Icon } from './icons';
import { openMenu, type MenuEntry } from './ContextMenu';
import type { EditorAction, EditorState } from '../model/store';
import { sampleProject } from '../model/project';
import { hasProjectFiles, listProjects, projectId, readProjectFile, revealProjects } from '../model/projectFiles';
import type { Project } from '../model/types';
import { copyOf, openProject } from './openCopy';

export function ProjectSwitch({ state, dispatch }: { state: EditorState; dispatch: Dispatch<EditorAction> }) {
  const [renaming, setRenaming] = useState(false);
  const project = state.project;
  const here = projectId(project);

  const open = (p: Project) => openProject(project, p, dispatch);

  const menu = (e: React.MouseEvent) => {
    if (!hasProjectFiles()) return;
    const files = listProjects();
    const items: MenuEntry[] = [
      { label: 'Projects', disabled: true },
      ...files.map((f): MenuEntry => ({
        label: f.name,
        icon: 'directory',
        checked: f.id === here,
        onSelect: () => {
          if (f.id === here) return;
          const p = readProjectFile(f.id);
          if (p) open({ ...p, id: f.id });
        },
      })),
      ...(files.some((f) => f.id === here) ? [] : [{ label: project.name, icon: 'directory', checked: true } as MenuEntry]),
      'sep',
      { label: 'New project', icon: 'plus', hint: 'Starts from the sample game', onSelect: () => open(copyOf(sampleProject(), 'Untitled')) },
      { label: 'Duplicate project', icon: 'frames', onSelect: () => open(copyOf(project, `${project.name} copy`)) },
      { label: 'Rename project…', icon: 'brush', onSelect: () => setRenaming(true) },
      'sep',
      { label: 'Show project files', icon: 'directory', hint: 'Each project is one .akimbo.json file', onSelect: () => revealProjects(here) },
    ];
    openMenu(e, items);
  };

  if (renaming) {
    return (
      <input
        className="text-input project-rename"
        autoFocus
        defaultValue={project.name}
        aria-label="Project name"
        onBlur={(e) => {
          dispatch({ type: 'renameProject', name: e.currentTarget.value });
          setRenaming(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') setRenaming(false);
        }}
      />
    );
  }
  return (
    <button className="project-switch" title={hasProjectFiles() ? 'Projects: switch, new, duplicate, rename' : project.name} onClick={menu}>
      <span>{project.name}</span>
      <Icon name="chevronDown" size={12} />
    </button>
  );
}
