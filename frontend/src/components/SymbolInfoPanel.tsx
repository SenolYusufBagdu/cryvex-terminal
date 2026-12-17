// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react'
import { TickPrice } from './TickPrice.tsx'
import { formatPct, formatPrice, formatVolume } from '../services/format.ts'
import { formatPips, spreadPips } from '../services/quote.ts'
import type { SymbolInfo, Ticker } from '../services/types.ts'

interface Props {
  exchangeLabel: string
  symbol: string
  info: SymbolInfo | undefined
  ticker: Ticker | undefined
}

export function SymbolInfoPanel({ exchangeLabel, symbol, info, ticker }: Props) {
  const prec = info?.price_precision
  const up = (ticker?.change_pct ?? 0) >= 0
  const fx = info?.asset_class === 'fx'
  const hasQ = ticker?.bid != null && ticker?.ask != null
  const catLabel = { major: 'Majör', minor: 'Minör / Çapraz', exotic: 'Egzotik' }[info?.category ?? 'major']
  const fxRows: [string, string][] = !fx || !info ? [] : [
    ['Kategori', catLabel],
    ['Bid', hasQ ? formatPrice(ticker!.bid!, prec) : '—'],
    ['Ask', hasQ ? formatPrice(ticker!.ask!, prec) : '—'],
    ['Spread', hasQ ? `${formatPrice(ticker!.ask! - ticker!.bid!, prec)} · ${formatPips(spreadPips({ bid: ticker!.bid!, ask: ticker!.ask! }, info.pip_size))}` : '—'],
    ['Pip büyüklüğü', String(info.pip_size ?? '—')],
    ['Pip hassasiyeti', String(info.pip_precision ?? '—')],
    ['Asgari fiyat adımı', String(info.tick_size ?? '—')],
    ['Ondalık hassasiyet', String(info.price_precision ?? '—')],
    ['İşlem seansı', info.session ?? '—'],
    ['Veri sağlayıcı', info.provider ?? 'yapılandırılmadı'],
    ['Son güncelleme (UTC)', ticker ? new Date(ticker.time).toISOString().replace('T', ' ').slice(0, 19) : '—'],
  ]
  const rows: [string, string][] = [
    ['Borsa', exchangeLabel],
    ['Sembol', symbol],
    ['Temel / Karşı', info ? `${info.base} / ${info.quote}` : '—'],
    ['Son fiyat', ticker ? formatPrice(ticker.price, prec) : '—'],
    ['24s açılış', ticker?.open_24h != null ? formatPrice(ticker.open_24h, prec) : '—'],
    ['24s değişim', formatPct(ticker?.change_pct)],
    ...(fx ? fxRows : ([[`24s hacim (${info?.base ?? 'temel'})`, formatVolume(ticker?.volume_24h)]] as [string, string][])),
  ]
  return (
    <dl className="divide-y divide-bgd-border text-[13px]">
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-center justify-between px-3 py-2">
          <dt className="shrink-0 text-bgd-muted">{k}</dt>
          <dd className={`min-w-0 truncate pl-3 font-mono ${k === '24s değişim' && ticker?.change_pct != null ? (up ? 'text-bgd-up' : 'text-bgd-down') : 'text-bgd-strong'}`}>{k === 'Son fiyat' ? <TickPrice value={ticker?.price} text={v} /> : v}</dd>
        </div>
      ))}
    </dl>
  )
}

const OPEN_KEY = 'bgd.symInfoOpen.v1'
/** Watchlist altında katlanabilir "Sembol bilgisi" bölümü (durum kalıcı). */
export function SymbolInfoSection(p: Props) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(OPEN_KEY) !== '0' } catch { return true } })
  const toggle = () => { const v = !open; setOpen(v); try { localStorage.setItem(OPEN_KEY, v ? '1' : '0') } catch (e) { console.error('[BGD] sembol bilgisi durumu kaydedilemedi:', e) } }
  return (
    <section data-testid="symbol-info-section" className="shrink-0 border-t border-bgd-border bg-bgd-panel">
      <button onClick={toggle} aria-expanded={open} className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] font-semibold text-bgd-text hover:bg-bgd-raised">
        <span className="w-3 text-bgd-muted">{open ? '▾' : '▸'}</span>Sembol bilgisi<span className="font-normal text-bgd-muted">· {p.symbol}</span>
      </button>
      {open && <div className="max-h-[38vh] overflow-auto"><SymbolInfoPanel {...p} /></div>}
    </section>
  )
}
