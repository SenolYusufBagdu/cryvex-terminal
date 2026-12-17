// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { PromptHost, askText } from '../components/PromptDialog'
import { AlertDialog } from '../components/AlertDialog'
import { AlertHistory } from '../components/AlertHistory'
import { AlertsPanel } from '../components/AlertsPanel'
import { ActiveAlerts, LogsTab, NotificationsTab, SystemTab } from '../components/BottomTabs'
import { ChartToolbar } from '../components/ChartToolbar'
import { ObjectList } from '../components/ObjectList'
import { SettingsDialog, type SettingsTab } from '../components/SettingsDialog'
import { ShortcutsDialog } from '../components/ShortcutsDialog'
import { StatsPanel } from '../components/StatsPanel'
import { StatusBar } from '../components/StatusBar'
import { SymbolInfoPanel, SymbolInfoSection } from '../components/SymbolInfoPanel'
import { TelegramDialog } from '../components/TelegramDialog'
import { ProvidersDialog } from '../components/ProvidersDialog'
import { Toasts } from '../components/Toasts'
import { TitleBar, type MenuModel } from '../components/TitleBar'
import type { MenuItem } from '../components/Menu'
import { ChartArea } from '../charts/ChartArea'
import { ChartTabs } from '../components/ChartTabs'
import { activePane, activeTab, LAYOUTS, LAYOUT_IDS, prefsOf, type LayoutId } from '../charts/panes.ts'
import { useTabs } from '../charts/tabsStore.ts'
import { formatPrice } from '../services/format.ts'
import { priceLineLevel, withLevel } from '../alerts/forms.ts'
import { useAlerts } from '../alerts/useAlerts.ts'
import type { AlertDto } from '../alerts/types.ts'
import { TIMEFRAMES, exchangeId, isFxExchange, toExchangeSymbol, type Exchange } from '../services/constants'
import { DEFAULT_PREFS, type Prefs } from '../services/prefs.ts'
import { startEventLogging } from '../services/startEventLogging.ts'
import type { Candle } from '../services/types.ts'
import { useConnectionStatus } from '../services/useConnectionStatus.ts'
import { useSymbols } from '../services/useSymbols.ts'
import { ACTIONS, isTypingTarget, shortcutStore, useShortcutMap } from '../shortcuts/shortcuts.ts'
import { useTheme } from '../theme/useTheme.ts'
import { useSettings } from '../settings/chartSettings.ts'
import { WatchlistPanel } from '../watchlist/WatchlistPanel'
import { useTickers } from '../watchlist/useTickers.ts'
import { useWatchlist } from '../watchlist/useWatchlist'
import { ResizeHandle } from './ResizeHandle'
import { BOTTOM_TABS, RIGHT_TABS, LIMITS, useUi, type BottomTab, type RightTab } from './uiStore.ts'
import { useWorkspaces, type Workspace } from './workspaces.ts'
import { WorkspaceDialog } from '../components/WorkspaceDialog.tsx'
import { CommandPalette } from '../components/CommandPalette.tsx'
import { emitCommand } from '../commands/bus.ts'
import { symbolMatches, type Command } from '../commands/palette.ts'
import { CATALOG } from '../indicators/catalog.ts'
import { TOOLS } from '../drawings/types.ts'
import { ConnectionsDialog } from '../components/ConnectionsDialog.tsx'
import { MtfPanel } from '../components/MtfPanel.tsx'
import { BacktestDialog } from '../components/BacktestDialog.tsx'
import { NotifySettingsDialog } from '../components/NotifySettingsDialog.tsx'
import { workspaceActions } from '../userdata/client.ts'

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.max(lo, Math.min(hi, v))

function TabBar<T extends string>({ tabs, active, onSelect, onClose, label }: { tabs: readonly { id: T; label: string }[]; active: T; onSelect: (t: T) => void; onClose: () => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex h-8 shrink-0 items-center border-b border-bgd-border bg-bgd-panel">
      <div className="flex min-w-0 flex-1 overflow-x-auto">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={active === t.id} onClick={() => onSelect(t.id)}
            className={`h-8 shrink-0 whitespace-nowrap border-b-2 px-2.5 text-xs transition-colors ${active === t.id ? 'border-bgd-accent text-bgd-text' : 'border-transparent text-bgd-muted hover:text-bgd-text'}`}>{t.label}</button>))}
      </div>
      <button aria-label={`${label} kapat`} title="Kapat" onClick={onClose} className="mx-1 flex h-6 w-6 shrink-0 items-center justify-center rounded text-bgd-muted hover:bg-bgd-raised hover:text-bgd-text"><X size={14} /></button>
    </div>
  )
}

export function TerminalLayout() {
  const { ui, store: ui$ } = useUi()
  const theme = useTheme()
  const { map: sc } = useShortcutMap()
  useSettings() // ayar değişince (saat dilimi etiketleri vb.) tüm yerleşim yeniden çizilir
  const { workspaces, store: ws$ } = useWorkspaces()
  const { state: tabsState, store: tabs$ } = useTabs()
  const curTab = activeTab(tabsState)
  // Etkin panonun tercihleri: araç çubuğu, izleme listesi, paneller ve alarmlar bunu kullanır
  const prefs = useMemo(() => prefsOf(activePane(curTab)), [curTab])
  const setPrefs = useCallback((u: (s: Prefs) => Prefs) => {
    const t = activeTab(tabs$.getState())
    tabs$.setActivePrefs(u(prefsOf(activePane(t))))
  }, [tabs$])
  const [symbolsRetry, setSymbolsRetry] = useState(0)
  const [indicatorsOpen, setIndicatorsOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState<SettingsTab | undefined>()
  const openSettings = useCallback((tab?: SettingsTab) => { setSettingsTab(tab); setSettingsOpen(true) }, [])
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const alerts = useAlerts()
  const [alertDlg, setAlertDlg] = useState<{ open: boolean; editing: AlertDto | null; preset?: { price: number; condition: 'price_above' | 'price_below' } | null }>({ open: false, editing: null })
  const [telegramOpen, setTelegramOpen] = useState(false)
  const [providersOpen, setProvidersOpen] = useState(false)
  const [wsOpen, setWsOpen] = useState(false)
  const [notifyOpen, setNotifyOpen] = useState(false)
  const [connOpen, setConnOpen] = useState(false)
  const [btOpen, setBtOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [wsList, setWsList] = useState<{ id: string; name: string }[]>([])
  const [alertMsg, setAlertMsg] = useState<string | null>(null)
  const [candles, setCandles] = useState<Candle[]>([])
  const [dragging, setDragging] = useState(false)

  useEffect(() => { startEventLogging() }, [])
  useEffect(() => {
    const up = () => setDragging(false)
    window.addEventListener('pointerup', up)
    return () => window.removeEventListener('pointerup', up)
  }, [])

  // Eski kayıtlı tercihler (renk/tema alanları) geçersiz olabilir: yalnızca geçerli alanlar kullanılır.
  const safePrefs: Prefs = useMemo(() => ({ ...DEFAULT_PREFS, ...prefs }), [prefs])
  const exId = exchangeId(safePrefs.exchange)
  const symbols = useSymbols(exId, symbolsRetry)
  const watch = useWatchlist(exId)

  // Borsa değişince aynı temel varlık o borsanın standart paritesine eşlenir (BTC: BTCUSDT <-> BTC-USD).
  const patchPrefs = useCallback(
    (p: Partial<Prefs>) =>
      setPrefs((s) => {
        if (p.exchange && p.exchange !== s.exchange) {
          const exchange: Exchange = p.exchange
          // FX'te kripto temel varlıkları yoktur: EURUSD'ye; FX'ten çıkınca BTC'ye dönülür.
          if (exchange === 'Pyth') return { ...s, ...p, symbol: 'CRYPTO.BTCUSD', base: 'BTC' }
          if (s.exchange === 'Pyth') return { ...s, ...p, base: 'BTC', symbol: toExchangeSymbol(exchange, 'BTC') }
          if (isFxExchange(exchange) && isFxExchange(s.exchange)) return { ...s, ...p }  // FX kaynakları arasında aynı parite korunur
          if (isFxExchange(exchange)) return { ...s, ...p, symbol: 'EURUSD', base: 'EUR' }
          if (isFxExchange(s.exchange)) return { ...s, ...p, base: 'BTC', symbol: toExchangeSymbol(exchange, 'BTC') }
          return { ...s, ...p, symbol: toExchangeSymbol(exchange, s.base) }
        }
        return { ...s, ...p }
      }),
    [setPrefs],
  )
  const onSelect = useCallback((symbol: string, base: string) => patchPrefs({ symbol, base }), [patchPrefs])

  const fullscreen = useCallback(() => {
    const w = window.bgd?.window
    if (w) { w.fullscreen(); return }
    if (document.fullscreenElement) void document.exitFullscreen()
    else void document.documentElement.requestFullscreen().catch((e) => setAlertMsg(`Tam ekran açılamadı: ${e instanceof Error ? e.message : String(e)}`))
  }, [])

  // Uygulama kısayolları (merkezi kısayol deposu; yazı alanlarında ve açık pencerelerde çalışmaz)
  const saveRef = useRef<() => void>(() => {})
  const saveAsRef = useRef<() => void>(() => {})
  useEffect(() => {
    const ids = ACTIONS.filter((a) => a.scope === 'app').map((a) => a.id)
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target) || document.querySelector('[role="dialog"]')) return
      const id = shortcutStore().match(e, ids)
      if (!id) return
      e.preventDefault()
      if (id === 'toggleToolbar') ui$.toggle('toolbar')
      else if (id === 'toggleRight') ui$.toggle('right')
      else if (id === 'toggleBottom') ui$.toggle('bottom')
      else if (id === 'newAlert') setAlertDlg({ open: true, editing: null })
      else if (id === 'saveLayout') saveRef.current()
      else if (id === 'saveWorkspaceAs') saveAsRef.current()
      else if (id === 'commandPalette') setPaletteOpen(true)
      else if (id === 'layout1') tabs$.setLayout('1')
      else if (id === 'layout2') tabs$.setLayout('2x1')
      else if (id === 'layout4') tabs$.setLayout('2x2')
      else if (id === 'newTab') tabs$.addTab()
      else if (id === 'closeTab') tabs$.closeTab(tabs$.getState().active)
      else if (id === 'nextTab') tabs$.cycleTab(1)
      else if (id === 'prevTab') tabs$.cycleTab(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ui$, tabs$])

  // İzleme listesinde olup bu borsada listelenenler fiyat akışına abone olur; seçili sembol her zaman dahildir.
  const tickerSymbols = useMemo(() => {
    const names = new Set(watch.list)
    names.add(safePrefs.symbol)
    return [...names].filter((s) => symbols.bySymbol.has(s))
  }, [watch.list, safePrefs.symbol, symbols.bySymbol])
  const tickers = useTickers(exId, tickerSymbols, symbols.status === 'ready')
  const status = useConnectionStatus(exId)

  const applyWorkspace = useCallback((w: Workspace) => {
    ui$.patch(w.ui)
    if (w.themeId) theme.store.select(w.themeId)
    const p: Partial<Prefs> = {}
    if (w.timeframe) p.timeframe = w.timeframe
    if (w.chartType) p.chartType = w.chartType
    if (Object.keys(p).length) patchPrefs(p)
  }, [ui$, theme.store, patchPrefs])

  /** Ctrl+S / Dosya: etkin çalışma alanına kaydeder; etkin yoksa adı sorup yeni (arka uçta kalıcı) çalışma alanı oluşturur. */
  const saveWorkspace = useCallback(async () => {
    try {
      const w = await workspaceActions.saveActive()
      if (w) return
      const name = await askText('Yeni çalışma alanı adı', '', 'Sembol, zaman dilimi, paneller, göstergeler, izleme listeleri ve görünüm kaydedilir.')
      if (name) await workspaceActions.create(name)
    } catch (e) { setAlertMsg(e instanceof Error ? e.message : String(e)) }
  }, [])

  /** Ctrl+Shift+S: geçerli durumu yeni adla yeni çalışma alanı olarak kaydeder ve etkin yapar. */
  const saveWorkspaceAs = useCallback(async () => {
    try {
      const cur = workspaceActions.activeId()
      const curName = (await workspaceActions.list()).find((w) => w.id === cur)?.name ?? ''
      const name = await askText('Farklı kaydet: çalışma alanı adı', curName ? `${curName} (kopya)` : '', 'Geçerli durum yeni bir çalışma alanı olarak kaydedilir ve etkin olur.')
      if (name) await workspaceActions.create(name)
    } catch (e) { setAlertMsg(e instanceof Error ? e.message : String(e)) }
  }, [])
  saveAsRef.current = () => void saveWorkspaceAs()

  // Komut paleti açılınca çalışma alanı listesi tazelenir
  useEffect(() => {
    if (!paletteOpen) return
    let alive = true
    void workspaceActions.list().then((l) => { if (alive) setWsList(l.map((w) => ({ id: w.id, name: w.name }))) }).catch(() => { /* liste alınamazsa yalnızca bu komutlar görünmez */ })
    return () => { alive = false }
  }, [paletteOpen])

  const getCommands = useCallback((q: string): Command[] => {
    const cmds: Command[] = []
    for (const tf of TIMEFRAMES) cmds.push({ id: `tf:${tf}`, group: 'Zaman dilimi', title: `Zaman dilimi: ${tf}`, keywords: `tf periyot ${tf}`, run: () => patchPrefs({ timeframe: tf }) })
    for (const id of LAYOUT_IDS) cmds.push({ id: `cl:${id}`, group: 'Grafik düzeni', title: `Çoklu grafik: ${LAYOUTS[id].label}`, keywords: 'düzen layout ızgara pano', run: () => tabs$.setLayout(id as LayoutId) })
    cmds.push({ id: 'tab:new', group: 'Grafik düzeni', title: 'Yeni grafik sekmesi', hint: sc.newTab, keywords: 'tab sekme', run: () => tabs$.addTab() })
    for (const w of workspaces) cmds.push({ id: `layout:${w.name}`, group: 'Grafik düzeni', title: `Grafik düzeni: ${w.name}`, keywords: 'düzen layout', run: () => applyWorkspace(w) })
    for (const t of TOOLS) cmds.push({ id: `tool:${t.id}`, group: 'Çizim aracı', title: `Çizim aracı: ${t.name}`, keywords: `${t.group} çizim araç`, run: () => emitCommand({ type: 'tool', id: t.id }) })
    for (const e of CATALOG) cmds.push({ id: `ind:${e.kind}`, group: 'Gösterge', title: `Gösterge ekle: ${e.name}`, keywords: `${e.category} indikatör gösterge`, run: () => emitCommand({ type: 'indicator', kind: e.kind }) })
    for (const w of wsList) cmds.push({ id: `ws:${w.id}`, group: 'Çalışma alanı', title: `Çalışma alanına geç: ${w.name}`, keywords: 'workspace', run: () => { void workspaceActions.switchTo(w.id).catch((e) => setAlertMsg(e instanceof Error ? e.message : String(e))) } })
    cmds.push(
      { id: 'ws:save', group: 'Çalışma alanı', title: 'Çalışma alanını kaydet', hint: sc.saveLayout, run: () => { void saveWorkspace() } },
      { id: 'ws:saveAs', group: 'Çalışma alanı', title: 'Çalışma alanını farklı kaydet…', hint: sc.saveWorkspaceAs, run: () => { void saveWorkspaceAs() } },
      { id: 'ws:manage', group: 'Çalışma alanı', title: 'Çalışma alanlarını yönet…', run: () => setWsOpen(true) },
      { id: 'panel:watchlist', group: 'Panel', title: 'İzleme listesini aç', keywords: 'watchlist', run: () => ui$.patch({ rightOpen: true, rightTab: 'watchlist' }) },
      { id: 'panel:alerts', group: 'Panel', title: 'Alarmlar panelini aç', run: () => ui$.patch({ rightOpen: true, rightTab: 'alerts' }) },
      { id: 'panel:mtf', group: 'Panel', title: 'Çoklu zaman dilimi panelini aç', keywords: 'mtf multi timeframe trend', run: () => ui$.patch({ rightOpen: true, rightTab: 'mtf' }) },
      { id: 'app:backtest', group: 'Uygulama', title: 'Backtest…', keywords: 'strateji backtest test geçmiş', run: () => setBtOpen(true) },
      { id: 'alert:new', group: 'Alarm', title: 'Yeni alarm oluştur', hint: sc.newAlert, run: () => setAlertDlg({ open: true, editing: null }) },
      { id: 'app:settings', group: 'Uygulama', title: 'Ayarları aç', run: () => openSettings() },
      { id: 'app:shot', group: 'Uygulama', title: 'Grafik ekran görüntüsü al', hint: sc.screenshot, keywords: 'screenshot png jpeg görsel', run: () => emitCommand({ type: 'screenshot' }) },
      { id: 'app:conn', group: 'Uygulama', title: 'Bağlantı durumunu göster', keywords: 'connection', run: () => setConnOpen(true) },
      { id: 'app:providers', group: 'Uygulama', title: 'Veri sağlayıcıları…', run: () => setProvidersOpen(true) },
      { id: 'app:notify', group: 'Uygulama', title: 'Bildirim ayarları…', run: () => setNotifyOpen(true) },
    )
    for (const s of symbolMatches(symbols.symbols, q)) cmds.push({ id: `sym:${s.symbol}`, group: 'Sembol', title: `Sembol: ${s.symbol}`, keywords: `${s.base} ${s.quote ?? ''}`, run: () => onSelect(s.symbol, s.base) })
    return cmds
  }, [tabs$, workspaces, wsList, applyWorkspace, patchPrefs, saveWorkspace, saveWorkspaceAs, sc, ui$, symbols.symbols, onSelect, openSettings])

  /** Eski "Grafik düzenleri" menüsü (yalnızca yerleşim/tema/zaman dilimi ön ayarı) korunur; tam çalışma alanlarından ayrıdır. */
  const saveLayoutPreset = useCallback(async () => {
    const name = await askText('Çalışma alanını kaydet', '', 'Panel yerleşimi, tema, zaman dilimi ve grafik türü bir düzen olarak kaydedilir.')
    if (!name) return
    try { ws$.save(name, { ui, themeId: theme.active.id, timeframe: safePrefs.timeframe, chartType: safePrefs.chartType }) } catch (e) { setAlertMsg(e instanceof Error ? e.message : String(e)) }
  }, [ws$, ui, theme.active.id, safePrefs.timeframe, safePrefs.chartType])

  saveRef.current = () => { void saveWorkspace() }

  const workspaceItems: MenuItem[] = useMemo(() => [
    { type: 'header', label: 'Hazır düzenler' },
    ...workspaces.map((w): MenuItem => ({ label: w.name, onClick: () => applyWorkspace(w) })),
    { type: 'sep' },
    { label: 'Çalışma alanlarını yönet…', onClick: () => setWsOpen(true) },
    { label: 'Mevcut düzeni kaydet…', onClick: saveLayoutPreset },
    ...workspaces.filter((w) => !w.builtin).map((w): MenuItem => ({ label: `Sil: ${w.name}`, onClick: () => { if (window.confirm(`"${w.name}" silinsin mi?`)) ws$.remove(w.id) } })),
  ], [workspaces, applyWorkspace, saveLayoutPreset, ws$])

  const menus: MenuModel = useMemo(() => ({
    file: [
      { label: 'Çalışma alanlarını yönet…', onClick: () => setWsOpen(true) },
      { label: 'Çalışma alanını kaydet', shortcut: sc.saveLayout, onClick: saveWorkspace },
      { label: 'Farklı kaydet…', shortcut: sc.saveWorkspaceAs, onClick: saveWorkspaceAs },
      { label: 'Komut paleti…', shortcut: sc.commandPalette, onClick: () => setPaletteOpen(true) },
      { type: 'sep' },
      { label: 'Veri sağlayıcıları…', onClick: () => setProvidersOpen(true) },
      { label: 'Telegram ayarları…', onClick: () => setTelegramOpen(true) },
      { label: 'Bildirim ayarları…', onClick: () => setNotifyOpen(true) },
      { label: 'Bağlantı durumu…', onClick: () => setConnOpen(true) },
      { label: 'Backtest…', onClick: () => setBtOpen(true) },
      { label: 'Ayarlar…', onClick: () => openSettings() },
    ],
    view: [
      { label: 'Çizim araç çubuğu', shortcut: sc.toggleToolbar, checked: ui.toolbar, onClick: () => ui$.toggle('toolbar') },
      { label: 'Sağ panel', shortcut: sc.toggleRight, checked: ui.rightOpen, onClick: () => ui$.toggle('right') },
      { label: 'Alt panel', shortcut: sc.toggleBottom, checked: ui.bottomOpen, onClick: () => ui$.toggle('bottom') },
      { type: 'sep' },
      { label: 'Tam ekran', onClick: fullscreen },
      { label: 'Tema ve renkler…', onClick: () => openSettings('look') },
    ],
    chart: [
      { type: 'header', label: 'Grafik düzeni' },
      ...LAYOUT_IDS.map((id): MenuItem => ({ label: LAYOUTS[id].label, shortcut: id === '1' ? sc.layout1 : id === '2x1' ? sc.layout2 : id === '2x2' ? sc.layout4 : undefined, checked: curTab.layout === id, onClick: () => tabs$.setLayout(id) })),
      { type: 'sep' },
      { label: 'Yeni sekme', shortcut: sc.newTab, onClick: () => tabs$.addTab() },
      { label: 'Sekmeyi kapat', shortcut: sc.closeTab, disabled: tabsState.tabs.length < 2, onClick: () => tabs$.closeTab(tabsState.active) },
      { type: 'sep' },
      { label: 'İndikatörler…', onClick: () => setIndicatorsOpen(true) },
      { label: 'Alarm ekle…', shortcut: sc.newAlert, onClick: () => setAlertDlg({ open: true, editing: null }) },
    ],
    help: [
      { label: 'Klavye kısayolları', onClick: () => setShortcutsOpen(true) },
      { label: 'Kısayolları değiştir…', onClick: () => openSettings('shortcuts') },
    ],
  }), [ui, ui$, saveWorkspace, fullscreen, sc, openSettings, curTab.layout, tabsState.tabs.length, tabsState.active, tabs$])

  const info = symbols.bySymbol.get(safePrefs.symbol)
  const rightContent = (tab: RightTab) => {
    switch (tab) {
      case 'watchlist':
        return <div className="flex h-full min-h-0 flex-col"><div className="min-h-0 flex-1"><WatchlistPanel exchangeLabel={safePrefs.exchange} exchange={exId} store={watch.store} symbols={symbols} list={watch.list} favorites={watch.favorites} tickers={tickers.tickers} tickerError={tickers.error} selected={safePrefs.symbol} onSelect={onSelect} onAdd={watch.add} onRemove={watch.remove} onToggleFavorite={watch.toggleFavorite} onRetrySymbols={() => setSymbolsRetry((n) => n + 1)} /></div><SymbolInfoSection exchangeLabel={safePrefs.exchange} symbol={safePrefs.symbol} info={info} ticker={tickers.tickers.get(safePrefs.symbol)} /></div>
      case 'objects': return <ObjectList alerts={{
        items: alerts.alerts.filter((a) => a.exchange === exId && a.symbol === safePrefs.symbol).flatMap((a) => { const level = priceLineLevel(a); return level === null ? [] : [{ alert: a, level }] }),
        fmt: (n) => formatPrice(n, symbols.bySymbol.get(safePrefs.symbol)?.price_precision),
        onEdit: (a) => setAlertDlg({ open: true, editing: a }), onToggle: (a) => { void alerts.setActive(a.id, !a.active) },
        onDelete: (a) => { if (window.confirm(`"${a.name || a.symbol}" alarmı silinsin mi?`)) void alerts.remove(a.id) } }} />
      case 'info': return <div className="h-full overflow-auto"><SymbolInfoPanel exchangeLabel={safePrefs.exchange} symbol={safePrefs.symbol} info={info} ticker={tickers.tickers.get(safePrefs.symbol)} /></div>
      case 'alerts':
        return <div className="h-full overflow-auto"><AlertsPanel state={alerts} symbol={safePrefs.symbol} exchange={safePrefs.exchange} onNew={() => setAlertDlg({ open: true, editing: null })} onEdit={(a) => setAlertDlg({ open: true, editing: a })} onTelegram={() => setTelegramOpen(true)} onError={setAlertMsg} /></div>
      case 'mtf': return <MtfPanel exchange={exId} symbol={safePrefs.symbol} timeframe={safePrefs.timeframe} precision={info?.price_precision} onSelect={(tf) => patchPrefs({ timeframe: tf })} />
      case 'stats': return <div className="h-full overflow-auto"><StatsPanel candles={candles} timeframe={safePrefs.timeframe} precision={info?.price_precision} /></div>
    }
  }
  const bottomContent = (tab: BottomTab) => {
    switch (tab) {
      case 'history': return <AlertHistory state={alerts} onError={setAlertMsg} />
      case 'active': return <ActiveAlerts alerts={alerts} onEdit={(a) => setAlertDlg({ open: true, editing: a })} onError={setAlertMsg} />
      case 'notifications': return <NotificationsTab />
      case 'logs': return <LogsTab />
      case 'system': return <SystemTab status={status} exchangeLabel={safePrefs.exchange} alerts={alerts} />
    }
  }

  const anim = dragging ? '' : 'transition-[width,height] duration-200 ease-out'
  const grab = () => setDragging(true)

  return (
    <div className="flex h-full select-none flex-col bg-bgd-bg text-bgd-text">
      <TitleBar center={<ChartTabs />} menus={menus} exchangeLabel={safePrefs.exchange} status={status} themes={theme.themes} activeThemeId={theme.active.id}
        onSelectTheme={(id) => theme.store.select(id)} onOpenThemeEditor={() => openSettings('look')} onOpenSettings={() => openSettings()} onOpenNotifications={() => ui$.openBottom('notifications')} />
      <ChartToolbar prefs={safePrefs} symbols={symbols} onChange={patchPrefs} onSelectSymbol={onSelect} toolbarOpen={ui.toolbar} onToggleToolbar={() => ui$.toggle('toolbar')}
        onOpenIndicators={() => setIndicatorsOpen(true)} onOpenSettings={() => openSettings()} onFullscreen={fullscreen} workspaceItems={workspaceItems} />

      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <ChartArea symbolsRetry={symbolsRetry} toolbarOpen={ui.toolbar} indicatorsOpen={indicatorsOpen} onCloseIndicators={() => setIndicatorsOpen(false)} alerts={alerts.alerts} onCandles={setCandles} onAddAlertAt={(price) => { const last = tickers.tickers.get(safePrefs.symbol)?.price; setAlertDlg({ open: true, editing: null, preset: { price, condition: last !== undefined && price < last ? 'price_below' : 'price_above' } }) }} onSaveLayout={() => { void saveWorkspace() }}
            onMoveAlert={async (a, level) => { const inp = withLevel(a, level); if (!inp) throw new Error('Bu alarm bir fiyat seviyesi alarmı değil'); await alerts.update(a.id, inp) }}
            onEditAlert={(a) => setAlertDlg({ open: true, editing: a })}
            onToggleAlert={(a) => { void alerts.setActive(a.id, !a.active) }}
            onDeleteAlert={(a) => { if (window.confirm(`"${a.name || a.symbol}" alarmı silinsin mi?`)) void alerts.remove(a.id) }} />
          <div className={`shrink-0 overflow-hidden ${anim}`} style={{ height: ui.bottomOpen ? ui.bottomH + 4 : 0 }} data-testid="bottom-panel" aria-hidden={!ui.bottomOpen}>
            <div onPointerDownCapture={grab}><ResizeHandle axis="y" label="Alt panel yüksekliği" onDelta={(d) => ui$.patch({ bottomH: clamp(ui$.getState().bottomH - d, LIMITS.bottomH) })} /></div>
            <section className="flex flex-col bg-bgd-panel" style={{ height: ui.bottomH }}>
              <TabBar tabs={BOTTOM_TABS} active={ui.bottomTab} onSelect={(t) => ui$.patch({ bottomTab: t })} onClose={() => ui$.toggle('bottom')} label="Alt panel" />
              <div className="min-h-0 flex-1 overflow-hidden">{ui.bottomOpen && bottomContent(ui.bottomTab)}</div>
            </section>
          </div>
        </div>

        <div className={`flex shrink-0 overflow-hidden ${anim}`} style={{ width: ui.rightOpen ? ui.rightW + 4 : 0 }} data-testid="right-panel" aria-hidden={!ui.rightOpen}>
          <div className="flex shrink-0" onPointerDownCapture={grab}><ResizeHandle axis="x" label="Sağ panel genişliği" onDelta={(d) => ui$.patch({ rightW: clamp(ui$.getState().rightW - d, LIMITS.rightW) })} /></div>
          <section className="flex flex-col bg-bgd-panel" style={{ width: ui.rightW }}>
            <TabBar tabs={RIGHT_TABS} active={ui.rightTab} onSelect={(t) => ui$.patch({ rightTab: t })} onClose={() => ui$.toggle('right')} label="Sağ panel" />
            <div className="min-h-0 flex-1 overflow-hidden">{ui.rightOpen && rightContent(ui.rightTab)}</div>
          </section>
        </div>
      </div>

      <AlertDialog open={alertDlg.open} editing={alertDlg.editing} preset={alertDlg.preset} exchange={exId} exchangeLabel={safePrefs.exchange} symbol={safePrefs.symbol} timeframe={safePrefs.timeframe}
        lastPrice={tickers.tickers.get(safePrefs.symbol)?.price ?? null} onClose={() => setAlertDlg({ open: false, editing: null })}
        onSave={async (a, id) => { if (id) await alerts.update(id, a); else await alerts.create(a) }} />
      <WorkspaceDialog open={wsOpen} onClose={() => setWsOpen(false)} />
      <NotifySettingsDialog open={notifyOpen} onClose={() => setNotifyOpen(false)} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} getCommands={getCommands} />
      <ConnectionsDialog open={connOpen} onClose={() => setConnOpen(false)} />
      <BacktestDialog open={btOpen} onClose={() => setBtOpen(false)} exchange={exId} exchangeLabel={safePrefs.exchange} symbol={safePrefs.symbol} timeframe={safePrefs.timeframe} precision={info?.price_precision} />
      <ProvidersDialog open={providersOpen} onClose={() => setProvidersOpen(false)} />
      <TelegramDialog open={telegramOpen} onClose={() => setTelegramOpen(false)} />
      <SettingsDialog open={settingsOpen} initialTab={settingsTab} onClose={() => setSettingsOpen(false)} chartType={safePrefs.chartType} onChartType={(t) => patchPrefs({ chartType: t })} exchangeLabel={safePrefs.exchange} />
      <PromptHost />
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <Toasts toasts={alerts.toasts} onDismiss={alerts.dismissToast} />
      {alertMsg && (
        <div role="alert" className="fixed bottom-8 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-3 rounded border border-bgd-down bg-bgd-panel px-3 py-2 text-xs text-bgd-down shadow-xl">
          {alertMsg}
          <button onClick={() => setAlertMsg(null)} aria-label="Kapat" className="text-bgd-muted hover:text-bgd-text">✕</button>
        </div>
      )}
      <StatusBar exchangeLabel={safePrefs.exchange} status={status} />
    </div>
  )
}
