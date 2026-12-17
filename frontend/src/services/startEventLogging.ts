// SPDX-License-Identifier: Apache-2.0
// Gerçek bağlantı olaylarını günlüğe ve (önemliyse) bildirim merkezine yazar. Yalnızca olan olaylar kaydedilir.
import { marketSocket } from './marketSocket.ts'
import { logEvent } from './eventLog.ts'
import { notificationStore } from './notifications.ts'
import { describeEntry } from '../alerts/useAlerts.ts'

let started = false
export function startEventLogging(): void {
  if (started) return
  started = true
  const sock = marketSocket()
  let wasOpen = false
  sock.onState((s) => {
    if (s === 'open') {
      logEvent('info', 'ws', wasOpen ? 'Backend bağlantısı yeniden kuruldu' : 'Backend bağlantısı kuruldu')
      if (wasOpen) notificationStore().add({ id: `sys-up-${Date.now()}`, ts: Date.now(), kind: 'system', title: 'Bağlantı yeniden kuruldu', body: 'Backend ile bağlantı geri geldi.' })
      wasOpen = true
    } else if (s === 'closed') {
      logEvent('warn', 'ws', 'Backend bağlantısı kapandı')
      if (wasOpen) notificationStore().add({ id: `sys-down-${Date.now()}`, ts: Date.now(), kind: 'system', title: 'Bağlantı koptu', body: 'Backend ile bağlantı kesildi; otomatik yeniden bağlanılıyor.' })
    }
  })
  sock.on((m) => {
    if (m.type === 'status') logEvent(m.state === 'connected' ? 'info' : 'warn', m.exchange, `Akış ${m.state}${m.detail ? ` — ${m.detail}` : ''}${m.resync ? ' (yeniden eşitleme)' : ''}`)
    else if (m.type === 'error') logEvent('error', m.exchange ?? 'app', m.message)
    else if (m.type === 'resync') logEvent('info', 'ws', 'Bağlantı sonrası veriler yeniden eşitlendi')
    else if (m.type === 'alert') {
      const { title, body } = describeEntry(m.entry)
      logEvent('info', 'alert', `${title} — ${body}`)
      notificationStore().add({ id: `alert-${m.entry.id}`, ts: m.entry.triggered_at, kind: 'alert', title, body })
    } else if (m.type === 'alert_delivery' && (m.telegram === 'failed')) logEvent('error', 'telegram', `Telegram gönderilemedi: ${m.error ?? 'bilinmeyen hata'}`)
  })
}
