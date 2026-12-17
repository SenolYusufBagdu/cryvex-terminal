// SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from 'react'

interface Props {
  title: string
  children: ReactNode
  actions?: ReactNode
  className?: string
  /** İçerik kutusu sınıfları. Grafik gibi tam doldurması gereken içerikler 'relative overflow-hidden' verir. */
  contentClassName?: string
}

export function Panel({ title, children, actions, className = '', contentClassName = 'overflow-auto' }: Props) {
  return (
    <section className={`flex min-h-0 min-w-0 flex-col bg-bgd-panel ${className}`}>
      <header className="flex h-8 shrink-0 items-center justify-between border-b border-bgd-border px-3">
        <h2 className="text-[12px] font-semibold uppercase tracking-wider text-bgd-muted">{title}</h2>
        {actions}
      </header>
      <div className={`min-h-0 flex-1 ${contentClassName}`}>{children}</div>
    </section>
  )
}

/** Henüz uygulanmamış bir modül için dürüst yer tutucu: çalışıyormuş gibi görünmez. */
export function NotImplemented({ stage, note }: { stage: number; note?: string }) {
  return (
    <div className="flex h-full min-h-[64px] flex-col items-center justify-center gap-1 px-4 py-3 text-center">
      <span className="rounded border border-bgd-border px-2 py-0.5 text-[11px] uppercase tracking-wider text-bgd-warn">
        Aşama {stage}'de eklenecek
      </span>
      {note && <p className="text-[12px] text-bgd-muted">{note}</p>}
    </div>
  )
}
