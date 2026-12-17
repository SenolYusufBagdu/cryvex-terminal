// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import type { ChartType } from '../services/constants.ts'
import { ObjectsTab, MagnetTab } from '../settings/objectsTabs.tsx'
import { UpdateTab } from '../settings/UpdateTab.tsx'
import { LogsTab } from '../settings/LogsTab.tsx'
import { ShortcutsTab } from '../settings/ShortcutsTab.tsx'
import { BidAskTab, CandlesTab, ChartTab, LookTab, PriceScaleTab, TemplatesTab, TimeScaleTab, TimezoneTab } from '../settings/panels.tsx'

export type SettingsTab = 'look' | 'chart' | 'candles' | 'price' | 'time' | 'bidask' | 'shortcuts' | 'timezone' | 'templates' | 'objects' | 'magnet' | 'logs' | 'update'
const TABS: { id: SettingsTab; label: string }[] = [
  { id: 'look', label: 'Görünüm' }, { id: 'chart', label: 'Grafik' }, { id: 'candles', label: 'Mumlar' }, { id: 'price', label: 'Fiyat Skalası' },
  { id: 'time', label: 'Zaman Skalası' }, { id: 'bidask', label: 'Bid / Ask' }, { id: 'shortcuts', label: 'Klavye Kısayolları' }, { id: 'timezone', label: 'Saat Dilimi' }, { id: 'objects', label: 'Nesneler' }, { id: 'magnet', label: 'Magnet' }, { id: 'templates', label: 'Şablonlar' }, { id: 'logs', label: 'Günlükler' }, { id: 'update', label: 'Güncelleme' },
]

interface Props {
  open: boolean
  onClose: () => void
  initialTab?: SettingsTab
  chartType: ChartType
  onChartType: (t: ChartType) => void
  exchangeLabel: string
}

/** Ayarlar penceresi: değişiklikler anında uygulanır ve kaydedilir (grafik arkada canlı önizleme olarak görünür). */
export function SettingsDialog({ open, onClose, initialTab, chartType, onChartType, exchangeLabel }: Props) {
  const [tab, setTab] = useState<SettingsTab>(initialTab ?? 'look')
  useEffect(() => { if (open && initialTab) setTab(initialTab) }, [open, initialTab])
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/30" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-label="Ayarlar" className="flex h-[min(660px,90vh)] w-[min(800px,95vw)] flex-col rounded-lg border border-bgd-border bg-bgd-panel shadow-2xl">
        <header className="flex h-10 items-center justify-between border-b border-bgd-border px-4">
          <h2 className="text-sm font-semibold text-bgd-text">Ayarlar <span className="ml-2 text-[12px] font-normal text-bgd-muted">değişiklikler anında uygulanır ve kaydedilir</span></h2>
          <button aria-label="Kapat" onClick={onClose} className="text-bgd-muted hover:text-bgd-text"><X size={16} /></button>
        </header>
        <div className="flex min-h-0 flex-1">
          <nav className="w-36 shrink-0 overflow-auto border-r border-bgd-border p-2" aria-label="Ayar sekmeleri" role="tablist">
            {TABS.map((x) => <button key={x.id} role="tab" aria-selected={tab === x.id} onClick={() => setTab(x.id)} className={`block w-full rounded px-2 py-1.5 text-left text-xs ${tab === x.id ? 'bg-bgd-raised text-bgd-text' : 'text-bgd-muted hover:text-bgd-text'}`}>{x.label}</button>)}
          </nav>
          <div className="min-w-0 flex-1 overflow-auto p-4 text-xs" role="tabpanel">
            {tab === 'look' && <LookTab />}
            {tab === 'chart' && <ChartTab />}
            {tab === 'candles' && <CandlesTab chartType={chartType} onChartType={onChartType} />}
            {tab === 'price' && <PriceScaleTab />}
            {tab === 'time' && <TimeScaleTab />}
            {tab === 'bidask' && <BidAskTab exchangeLabel={exchangeLabel} />}
            {tab === 'shortcuts' && <ShortcutsTab />}
            {tab === 'timezone' && <TimezoneTab />}
            {tab === 'objects' && <ObjectsTab />}
            {tab === 'magnet' && <MagnetTab />}
            {tab === 'logs' && <LogsTab />}
            {tab === 'update' && <UpdateTab />}
            {tab === 'templates' && <TemplatesTab chartType={chartType} onApplyType={onChartType} />}
          </div>
        </div>
      </div>
    </div>
  )
}
