# Akimbo

## Building the app

```sh
npm run dist             # build the engine + editor, package for this OS into dist/
npm run smoke:packaged   # open the packaged app on the sample project and check it works
npm run smoke            # the same check against the unpackaged build (out/)
npm run icons            # redraw build/icon.png + icon.icns from the mascot in src/shared/logo.ts
```

The smoke test (`src/main/smoke.ts`) runs the app with `--smoke-test` in a throwaway
profile. It checks that the wasm engine loads, the stage renders, Play runs, and the
engine source that Ship builds from is bundled. It prints one JSON line and exits 0 or 1.

CI (`.github/workflows/ci.yml`) does all of this for macOS, Windows and Linux on every
push. A `v*` tag also drafts a GitHub release with the installers. Builds are unsigned
until signing secrets are added (see `electron-builder.yml`).

## Releases and updates

1. Bump `version` in `package.json`, then push a tag: `git tag v0.2.0 && git push --tags`.
2. CI drafts a GitHub release with the installers and the update feeds (`latest*.yml`, `*.blockmap`).
3. Publish the draft. Installed apps see it within a few hours, or right away from **Check for Updates…**.

Installed apps check shortly after launch and every 6 hours (`src/main/updates.ts`).
Windows, Linux (AppImage) and a Developer ID-signed Mac app download the update in the
background and offer **Restart to update**; quitting installs it too. macOS won't let an
unsigned app replace itself, so until the Mac build is signed it shows "Akimbo X is out"
with a link to the release instead.

- `AKIMBO_UPDATE_FEED=http://…` points the app at another feed (a folder with `latest*.yml`
  and the installers), to try a release before publishing it.
- `AKIMBO_NO_UPDATES=1` turns checks off. Dev builds and smoke tests never check.

## The native app

- **Menu:** File (New, Open…, Open Recent, Export Project…, Show Project Files), Edit, View,
  Window, Help (Guide, Docs, Shortcuts, Release Notes, Report an Issue), plus About and
  Check for Updates. Menu items send commands the editor carries out exactly as its own
  buttons would (`src/main/menu.ts`, `NativeApp.tsx`). Packaged builds have no Reload or DevTools.
- **Project files:** **Export Project…** saves a `.akimbo` file. Double-clicking one,
  dropping it on the Dock icon or choosing it in **Open…** opens a copy in Akimbo under a
  fresh name: the file and your existing projects are never overwritten. `.akimbo.json`
  files (how projects are stored, and the Guide's examples) open the same way from **Open…**.
- One Akimbo runs at a time: opening a file while it runs hands it to the open window.
