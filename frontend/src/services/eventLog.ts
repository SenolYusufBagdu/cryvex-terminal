// SPDX-License-Identifier: Apache-2.0
// İstemci olay günlüğü (alt panel "Veri Günlükleri"): bağlantı değişimleri, REST/akış hataları, yeniden eşitlemeler.
// Yalnızca GERÇEKTEN olan olaylar yazılır; sahte kayıt üretilmez. Bellekte tutulur (en fazla MAX).
import { useSyncExternalStore } from 'react'

export type LogLevel = 'info' | 'warn' | 'error'
export interface LogEntry {
  id: number
  ts: number
  level: LogLevel
  source: string
  message: string
  /** Art arda aynı mesaj tekrarlanırsa sayaç artar (günlük taşmasın) */
  count: number
}

const MAX = 500
let entries: LogEntry[] = []
let nextId = 1
let version = 0
const listeners = new Set<() => void>()

export function logEvent(level: LogLevel, source: string, message: string, now: number = Date.now()): void {
  const last = entries[0]
  if (last && last.level === level && last.source === source && last.message === message && now - last.ts < 60_000) {
    entries = [{ ...last, count: last.count + 1, ts: now }, ...entries.slice(1)]
  } else {
    entries = [{ id: nextId++, ts: now, level, source, message, count: 1 }, ...entries].slice(0, MAX)
  }
  version += 1
  listeners.forEach((l) => l())
}

export function getLog(): LogEntry[] { return entries }
export function clearLog(): void { entries = []; version += 1; listeners.forEach((l) => l()) }
export function subscribeLog(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn) }

export function useEventLog(): LogEntry[] {
  useSyncExternalStore(subscribeLog, () => version)
  return entries
}
