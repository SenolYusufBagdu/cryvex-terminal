// SPDX-License-Identifier: Apache-2.0
// Arayüz hatalarını YALNIZCA yerel backend'e (127.0.0.1) yazar; hiçbir harici hizmete gönderilmez. Hız sınırlı + tekrar bastırmalı.
import { BACKEND_HTTP } from './marketSocket.ts'

const WINDOW_MS = 60_000
const MAX_PER_WINDOW = 20
let stamps: number[] = []
const seen = new Map<string, number>()

export function shouldSend(msg: string, now: number): boolean {
  stamps = stamps.filter((t) => now - t < WINDOW_MS)
  if (stamps.length >= MAX_PER_WINDOW) return false
  const last = seen.get(msg)
  if (last !== undefined && now - last < 5_000) return false   // aynı hata art arda yazılmaz
  seen.set(msg, now); stamps.push(now)
  if (seen.size > 200) seen.clear()
  return true
}

export function reportClientError(message: string, source = 'ui', level: 'ERROR' | 'WARNING' = 'ERROR'): void {
  const msg = message.slice(0, 3500)
  if (!shouldSend(msg, Date.now())) return
  try {
    void fetch(new URL('/api/logs/client', BACKEND_HTTP), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ level, message: msg, source }) }).catch(() => {})
  } catch { /* günlük yazılamasa da uygulama etkilenmez */ }
}

export function installClientErrorLog(): void {
  window.addEventListener('error', (e) => reportClientError(`${e.message} @ ${e.filename?.split('/').pop() ?? '?'}:${e.lineno}:${e.colno}${e.error?.stack ? '\n' + String(e.error.stack).split('\n').slice(0, 6).join('\n') : ''}`, 'window'))
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason
    reportClientError(`Yakalanmamış söz reddi: ${r instanceof Error ? `${r.message}\n${(r.stack ?? '').split('\n').slice(0, 6).join('\n')}` : String(r)}`, 'promise')
  })
}
