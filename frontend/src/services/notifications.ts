// SPDX-License-Identifier: Apache-2.0
// Bildirim merkezi deposu: tetiklenen alarmlar ve önemli sistem olayları. localStorage'da kalıcıdır.
import { useSyncExternalStore } from 'react'

export interface NotificationItem {
  id: string
  ts: number
  kind: 'alert' | 'system'
  title: string
  body: string
  read: boolean
}

export const NOTIF_KEY = 'bgd.notifications.v1'
const MAX = 200

interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void }

export class NotificationStore {
  private items: NotificationItem[] = []
  private listeners = new Set<() => void>()
  private version = 0
  private readonly storage: StorageLike | null

  constructor(storage: StorageLike | null = null) {
    this.storage = storage
    try {
      const raw = storage?.getItem(NOTIF_KEY)
      const arr = raw ? JSON.parse(raw) : []
      if (Array.isArray(arr)) {
        this.items = arr
          .filter((x) => x && typeof x.id === 'string' && typeof x.ts === 'number' && typeof x.title === 'string')
          .map((x) => ({ id: x.id, ts: x.ts, kind: x.kind === 'alert' ? 'alert' : 'system', title: String(x.title), body: String(x.body ?? ''), read: !!x.read }) as NotificationItem)
          .slice(0, MAX)
      }
    } catch (e) {
      console.error('[BGD] bildirimler okunamadı:', e)
    }
  }

  getItems = (): NotificationItem[] => this.items
  getVersion = (): number => this.version
  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn) }
  unread(): number { return this.items.filter((i) => !i.read).length }

  private commit(items: NotificationItem[]) {
    this.items = items.slice(0, MAX)
    this.version += 1
    try { this.storage?.setItem(NOTIF_KEY, JSON.stringify(this.items)) } catch (e) { console.error('[BGD] bildirimler kaydedilemedi:', e) }
    this.listeners.forEach((l) => l())
  }

  /** Aynı id ikinci kez eklenmez (alarm olayı hem WebSocket'ten hem yeniden yüklemeden gelebilir). */
  add(n: Omit<NotificationItem, 'read'>): void {
    if (this.items.some((i) => i.id === n.id)) return
    this.commit([{ ...n, read: false }, ...this.items])
  }
  markAllRead(): void { if (this.unread()) this.commit(this.items.map((i) => ({ ...i, read: true }))) }
  clear(): void { this.commit([]) }
}

let singleton: NotificationStore | null = null
export function notificationStore(): NotificationStore {
  if (!singleton) {
    let st: StorageLike | null = null
    try { st = typeof localStorage !== 'undefined' ? localStorage : null } catch { st = null }
    singleton = new NotificationStore(st)
  }
  return singleton
}

export function useNotifications() {
  const s = notificationStore()
  useSyncExternalStore(s.subscribe, s.getVersion)
  return { items: s.getItems(), unread: s.unread(), store: s }
}
