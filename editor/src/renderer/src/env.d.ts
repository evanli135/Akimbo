/// <reference types="vite/client" />

interface Window {
  /** The preload bridge (src/preload/index.ts). Absent when the renderer runs outside Electron. */
  akimbo?: import('../../preload').AkimboApi;
}
