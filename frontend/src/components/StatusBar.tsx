// SPDX-License-Identifier: Apache-2.0
import { tzLabel } from '../services/tz.ts'
import type { ConnectionStatus } from '../services/useConnectionStatus.ts'

interface Props {
  exchangeLabel: string
  status: ConnectionStatus
}

interface Badge {
  dot: string
  text: string
}

function badge(label: string, { backend, stream }: ConnectionStatus): Badge {
  if (backend === 'connecting') return { dot: 'bg-bgd-warn', text: 'Backend\'e bağlanılıyor…' }
  if (backend !== 'open') return { dot: 'bg-bgd-down', text: 'Backend bağlı değil — canlı veri yok (backend çalışıyor mu?)' }
  if (!stream || stream.state === 'idle') return { dot: 'bg-bgd-muted', text: `${label}: canlı akış yok (abonelik bekleniyor)` }
  if (stream.state === 'connected') return { dot: 'bg-bgd-up', text: `${label}: gerçek zamanlı akış` }
  if (stream.state === 'connecting') return { dot: 'bg-bgd-warn', text: `${label}: akışa bağlanılıyor…` }
  return { dot: 'bg-bgd-warn', text: `${label}: akış koptu, yeniden bağlanılıyor (deneme ${stream.attempt}) — veriler gecikmeli olabilir` }
}

export function StatusBar({ exchangeLabel, status }: Props) {
  const b = badge(exchangeLabel, status)
  return (
    <footer className="flex h-6 shrink-0 items-center gap-4 border-t border-bgd-border bg-bgd-panel px-3 text-[12px] text-bgd-muted">
      <span className="flex items-center gap-1.5" title={status.stream?.detail ?? undefined}>
        <span className={`h-2 w-2 rounded-full ${b.dot}`} />
        {b.text}
      </span>
      {status.lastError && (
        <span className="flex min-w-0 items-center gap-1.5 text-bgd-warn" title={status.lastError}>
          <span className="truncate">⚠ {status.lastError}</span>
          <button onClick={status.dismissError} className="shrink-0 rounded px-1 hover:bg-bgd-raised" aria-label="Uyarıyı kapat">
            ×
          </button>
        </span>
      )}
      <span className="ml-auto shrink-0" title="Grafik: TradingView Lightweight Charts™ (Apache-2.0) — tradingview.com">Grafik: Lightweight Charts™ · Kaynak: {exchangeLabel} · Zaman: {tzLabel()}</span>
    </footer>
  )
}
