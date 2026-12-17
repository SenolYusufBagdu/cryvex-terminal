// SPDX-License-Identifier: Apache-2.0
// Electron preload'un açtığı yüzey (tarayıcıda yoktur).
interface BgdWindowApi {
  minimize(): void
  maximize(): void
  fullscreen(): void
  close(): void
  isMaximized(): Promise<boolean>
  onMaximizeChange(cb: (maximized: boolean) => void): () => void
}
interface BgdUpdateState {
  status: 'idle' | 'checking' | 'available' | 'current' | 'downloading' | 'downloaded' | 'error' | 'disabled'
  version: string; available: { version: string; notes: string | null } | null; progress: number; error: string | null; checkedAt: number | null
  prefs: { channel: 'stable' | 'beta'; checkOnStart: boolean }; disabled: string | null; repo: string | null
}
interface BgdUpdaterApi {
  state(): Promise<BgdUpdateState>; check(): Promise<BgdUpdateState>; download(): Promise<BgdUpdateState>; install(): Promise<void>
  setPrefs(p: { channel: 'stable' | 'beta'; checkOnStart: boolean }): Promise<BgdUpdateState>; onChange(cb: (s: BgdUpdateState) => void): () => void
}
interface Window {
  bgd?: { platform: string; versions: { electron: string; chrome: string }; window?: BgdWindowApi; updater?: BgdUpdaterApi }
}
