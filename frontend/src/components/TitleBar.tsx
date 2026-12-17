// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from 'react'
import { Minus, Palette, Settings, Square, Copy, X } from 'lucide-react'
import { Menu, type MenuItem } from './Menu'
import { NotificationCenter } from './NotificationCenter'
import type { ConnectionStatus } from '../services/useConnectionStatus.ts'
import type { ThemeDef } from '../theme/tokens.ts'

export interface MenuModel {
  file: MenuItem[]
  view: MenuItem[]
  chart: MenuItem[]
  help: MenuItem[]
}

interface Props {
  /** Menü ile sağ düğmeler arasındaki alan (grafik sekmeleri) */
  center?: React.ReactNode
  menus: MenuModel
  exchangeLabel: string
  status: ConnectionStatus
  themes: ThemeDef[]
  activeThemeId: string
  onSelectTheme: (id: string) => void
  onOpenThemeEditor: () => void
  onOpenSettings: () => void
  onOpenNotifications: () => void
}

function statusChip(label: string, { backend, stream }: ConnectionStatus) {
  if (backend === 'connecting') return { dot: 'bg-bgd-warn', text: 'Bağlanıyor…' }
  if (backend !== 'open') return { dot: 'bg-bgd-down', text: 'Backend yok' }
  if (!stream || stream.state === 'idle') return { dot: 'bg-bgd-muted', text: 'Akış bekleniyor' }
  if (stream.state === 'connected') return { dot: 'bg-bgd-up', text: `${label} canlı` }
  if (stream.state === 'connecting') return { dot: 'bg-bgd-warn', text: 'Akışa bağlanıyor…' }
  return { dot: 'bg-bgd-warn', text: `Yeniden bağlanıyor (${stream.attempt})` }
}

const topBtn = 'flex h-7 items-center rounded px-2 text-xs text-bgd-muted hover:bg-bgd-raised hover:text-bgd-text'

export function TitleBar({ center, menus, exchangeLabel, status, themes, activeThemeId, onSelectTheme, onOpenThemeEditor, onOpenSettings, onOpenNotifications }: Props) {
  const win = window.bgd?.window
  const [maximized, setMaximized] = useState(false)
  useEffect(() => {
    if (!win) return
    void win.isMaximized().then(setMaximized)
    return win.onMaximizeChange(setMaximized)
  }, [win])
  const chip = statusChip(exchangeLabel, status)
  const themeItems: MenuItem[] = [
    { type: 'header', label: 'Tema' },
    ...themes.map((t): MenuItem => ({ label: t.name, checked: t.id === activeThemeId, onClick: () => onSelectTheme(t.id) })),
    { type: 'sep' },
    { label: 'Tema düzenleyici…', onClick: onOpenThemeEditor },
  ]
  return (
    <header className="drag flex h-9 shrink-0 select-none items-center border-b border-bgd-border bg-bgd-panel pl-3" data-testid="titlebar">
      <div className="flex items-center gap-2 pr-3">
        <img src={`${import.meta.env.BASE_URL}brand/cryvex-mark${themes.find((t) => t.id === activeThemeId)?.mode === 'light' ? '-light' : ''}.png`} alt="" width={26} height={19} className="h-[19px] w-auto" draggable={false} />
        <span className="text-[12px] font-bold tracking-[0.22em] text-bgd-strong">CRYVEX <span className="font-medium text-bgd-muted">TERMINAL</span></span>
      </div>
      <nav className="flex items-center" aria-label="Ana menü">
        <Menu label="Dosya" trigger="Dosya" items={menus.file} className={topBtn} />
        <Menu label="Görünüm" trigger="Görünüm" items={menus.view} className={topBtn} />
        <Menu label="Grafik" trigger="Grafik" items={menus.chart} className={topBtn} />
        <Menu label="Yardım" trigger="Yardım" items={menus.help} className={topBtn} />
      </nav>
      {center ?? <div className="flex-1" />}
      <div className="no-drag mr-2 flex items-center gap-1.5 rounded border border-bgd-border px-2 py-0.5 text-[12px] text-bgd-muted" title="Veri bağlantısı" data-testid="conn-chip">
        <span className={`h-1.5 w-1.5 rounded-full ${chip.dot}`} />{chip.text}
      </div>
      <NotificationCenter onOpenAll={onOpenNotifications} />
      <Menu label="Tema seç" trigger={<Palette size={15} />} items={themeItems} align="right" className="flex h-7 w-7 items-center justify-center rounded text-bgd-muted hover:bg-bgd-raised hover:text-bgd-text" />
      <button aria-label="Ayarlar" title="Ayarlar" onClick={onOpenSettings} className="no-drag flex h-7 w-7 items-center justify-center rounded text-bgd-muted hover:bg-bgd-raised hover:text-bgd-text"><Settings size={15} /></button>
      {win && (
        <div className="no-drag ml-1 flex h-9">
          <button aria-label="Küçült" onClick={() => win.minimize()} className="flex w-11 items-center justify-center text-bgd-muted hover:bg-bgd-raised hover:text-bgd-text"><Minus size={14} /></button>
          <button aria-label={maximized ? 'Önceki boyut' : 'Büyüt'} onClick={() => win.maximize()} className="flex w-11 items-center justify-center text-bgd-muted hover:bg-bgd-raised hover:text-bgd-text">{maximized ? <Copy size={12} /> : <Square size={12} />}</button>
          <button aria-label="Kapat" onClick={() => win.close()} className="flex w-11 items-center justify-center text-bgd-muted hover:bg-bgd-down hover:text-white"><X size={15} /></button>
        </div>
      )}
      {!win && <div className="w-2" />}
    </header>
  )
}
