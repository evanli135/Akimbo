// Pure helpers for the native app (menu.ts, updates.ts), kept free of Electron so tests can run them.

/** Project files Akimbo opens: `.akimbo` (shared, double-clickable) and `.akimbo.json` (how it stores them). */
export const isProjectFile = (path: string) => /\.akimbo(\.json)?$/i.test(path);

/** Files named on the command line (Windows/Linux file associations pass them this way). */
export const filesIn = (argv: string[]) => argv.slice(1).filter((a) => !a.startsWith('-') && isProjectFile(a));

/** `codesign -dv` output → signed by a developer team (not ad-hoc, not unsigned)? macOS lets only those update themselves. */
export function hasTeam(codesignOutput: string): boolean {
  const team = /^TeamIdentifier=(.+)$/m.exec(codesignOutput)?.[1]?.trim();
  return !!team && team !== 'not set';
}
