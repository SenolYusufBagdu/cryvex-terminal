// SPDX-License-Identifier: Apache-2.0
import type { Toast } from '../alerts/useAlerts.ts'

export function Toasts({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  if (toasts.length === 0) return null
  return (
    <div className="pointer-events-none fixed bottom-8 right-4 z-[60] flex w-80 flex-col gap-2" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} role="alert" className="pointer-events-auto rounded border border-bgd-accent bg-bgd-panel p-3 text-xs shadow-xl">
          <div className="flex items-start justify-between gap-2">
            <div className="font-semibold text-bgd-text">🔔 {t.title}</div>
            <button onClick={() => onDismiss(t.id)} aria-label="Kapat" className="text-bgd-muted hover:text-bgd-text">✕</button>
          </div>
          <div className="mt-1 text-bgd-muted">{t.body}</div>
          {t.late && <div className="mt-1 text-bgd-warn">Bağlantı kesintisi nedeniyle geç tespit edildi</div>}
        </div>
      ))}
    </div>
  )
}
