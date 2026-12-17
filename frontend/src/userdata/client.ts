// SPDX-License-Identifier: Apache-2.0
// Gerçek arka uç istemcisi + uygulama genelinde tek eşitleyici. Arka uç yoksa uygulama yerel kayıtla çalışmaya devam eder.
import { getJson, send } from '../services/api.ts'
import { Syncer, WorkspaceActions, bootstrap, type BootResult, type UdApi, type StorageLike } from './engine.ts'

export const userdataApi: UdApi = {
  listWorkspaces: () => getJson('/api/workspaces', {}),
  createWorkspace: (name, data) => send('POST', '/api/workspaces', { name, data }),
  updateWorkspace: (id, name, data) => send('PUT', `/api/workspaces/${encodeURIComponent(id)}`, { name, data }),
  deleteWorkspace: async (id) => { await send('DELETE', `/api/workspaces/${encodeURIComponent(id)}`) },
  duplicateWorkspace: (id) => send('POST', `/api/workspaces/${encodeURIComponent(id)}/duplicate`),
  setDefault: async (id) => { await send('PUT', '/api/workspaces-default', { id }) },
  drawings: () => getJson('/api/drawings', {}),
  putDrawings: async (scope, items) => { await send('PUT', `/api/drawings?scope=${encodeURIComponent(scope)}`, items) },
  getState: (key) => getJson(`/api/state/${key}`, {}),
  putState: async (key, value) => { await send('PUT', `/api/state/${key}`, { value }) },
}

let storage: StorageLike | null = null
try { storage = typeof localStorage !== 'undefined' ? localStorage : null } catch { storage = null }
const noStorage: StorageLike = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined }
const st = storage ?? noStorage

export const syncer = new Syncer(st, userdataApi)
export const workspaceActions = new WorkspaceActions(st, userdataApi, syncer, () => window.location.reload())

/** Arka uç Electron tarafından başlatılırken biraz gecikebilir: kısa süre yeniden dener, sonra yerel kayıtla açar. */
export async function startUserData(): Promise<BootResult> {
  let r: BootResult = { online: false, restored: 'none', drawingsFromBackend: 0, drawingsMigrated: 0 }
  for (let i = 0; i < 6; i++) {
    r = await bootstrap(st, userdataApi)
    if (r.online) break
    await new Promise((res) => setTimeout(res, 500))
  }
  if (r.online) {
    try { await workspaceActions.list(); syncer.seed(await userdataApi.drawings()) } catch { /* ilk turda yeniden denenir */ }
  }
  syncer.start()
  window.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void syncer.tick() })
  window.addEventListener('beforeunload', () => { void syncer.tick() })
  return r
}
