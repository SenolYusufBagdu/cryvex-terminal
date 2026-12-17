import {
  CHART_TYPES,
  EXCHANGES,
  TIMEFRAMES,
  type ChartType,
  type Exchange,
  type Timeframe,
} from '../services/constants'

export interface Prefs {
  exchange: Exchange
  /** Borsanın kendi yazımı: BTCUSDT (Binance), BTC-USD (Coinbase) */
  symbol: string
  base: string
  timeframe: Timeframe
  chartType: ChartType
  chartTheme: 'dark' | 'light'
  upColor: string
  downColor: string
}

interface Props {
  prefs: Prefs
  onChange: (patch: Partial<Prefs>) => void
  /** Seçilebilir semboller (izleme listesinden) */
  symbolOptions: { symbol: string; base: string }[]
  panels: { left: boolean; right: boolean; bottom: boolean }
  onTogglePanel: (name: 'left' | 'right' | 'bottom') => void
  onOpenIndicators: () => void
}

const selectCls =
  'h-7 rounded border border-bgd-border bg-bgd-raised px-2 text-xs text-bgd-text outline-none focus:border-bgd-accent'

export function TopBar({ prefs, onChange, symbolOptions, panels, onTogglePanel, onOpenIndicators }: Props) {
  return (
    <header className="flex h-10 shrink-0 items-center gap-3 border-b border-bgd-border bg-bgd-panel px-3">
      <div className="flex items-center gap-2 pr-2">
        <div className="flex h-6 w-6 items-center justify-center rounded bg-bgd-accent text-[11px] font-bold text-white">B</div>
        <span className="text-[13px] font-bold tracking-[0.18em] text-bgd-text">BGD TERMINAL</span>
      </div>

      <Divider />

      <select
        aria-label="Borsa"
        className={selectCls}
        value={prefs.exchange}
        onChange={(e) => onChange({ exchange: e.target.value as Exchange })}
      >
        {EXCHANGES.map((ex) => (
          <option key={ex} value={ex}>
            {ex}
          </option>
        ))}
      </select>

      <select
        aria-label="Sembol"
        className={selectCls}
        value={prefs.symbol}
        onChange={(e) => {
          const opt = symbolOptions.find((o) => o.symbol === e.target.value)
          if (opt) onChange({ symbol: opt.symbol, base: opt.base })
        }}
      >
        {!symbolOptions.some((o) => o.symbol === prefs.symbol) && <option value={prefs.symbol}>{prefs.symbol}</option>}
        {symbolOptions.map((o) => (
          <option key={o.symbol} value={o.symbol}>
            {o.symbol}
          </option>
        ))}
      </select>

      <Divider />

      <div className="flex items-center gap-0.5" role="group" aria-label="Zaman dilimi">
        {TIMEFRAMES.map((tf) => (
          <button
            key={tf}
            onClick={() => onChange({ timeframe: tf })}
            className={`h-7 rounded px-2 text-xs transition-colors ${
              prefs.timeframe === tf
                ? 'bg-bgd-accent/20 text-bgd-accent'
                : 'text-bgd-muted hover:bg-bgd-raised hover:text-bgd-text'
            }`}
          >
            {tf}
          </button>
        ))}
      </div>

      <Divider />

      <select
        aria-label="Grafik türü"
        className={selectCls}
        value={prefs.chartType}
        onChange={(e) => onChange({ chartType: e.target.value as ChartType })}
      >
        {CHART_TYPES.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>

      <button
        onClick={onOpenIndicators}
        title="İndikatör ekle"
        className="h-7 rounded border border-bgd-border px-2 text-xs text-bgd-text hover:border-bgd-accent"
      >
        İndikatörler
      </button>

      <div className="ml-auto flex items-center gap-1">
        <PanelToggle label="Sol" shortcut="Ctrl+B" active={panels.left} onClick={() => onTogglePanel('left')} />
        <PanelToggle label="Alt" shortcut="Ctrl+J" active={panels.bottom} onClick={() => onTogglePanel('bottom')} />
        <PanelToggle label="Sağ" shortcut="Ctrl+Alt+B" active={panels.right} onClick={() => onTogglePanel('right')} />
        <Divider />
        <button
          disabled
          title="Ayarlar sonraki aşamalarda eklenecek"
          className="h-7 cursor-not-allowed rounded border border-bgd-border px-2 text-xs text-bgd-muted opacity-60"
        >
          Ayarlar
        </button>
      </div>
    </header>
  )
}

function Divider() {
  return <div className="h-5 w-px bg-bgd-border" />
}

function PanelToggle(props: { label: string; shortcut: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={props.onClick}
      title={`${props.label} paneli (${props.shortcut})`}
      className={`h-7 rounded px-2 text-xs transition-colors ${
        props.active ? 'bg-bgd-raised text-bgd-text' : 'text-bgd-muted hover:bg-bgd-raised'
      }`}
    >
      {props.label}
    </button>
  )
}
