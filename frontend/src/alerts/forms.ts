// SPDX-License-Identifier: Apache-2.0
import type { AlertInput } from './types.ts'
// Alarm koşullarının form tanımları (saf veri + saf fonksiyonlar; DOM yok, testlenebilir).
// Alan adları ve sınırlar backend/app/alerts/conditions.py ile birebir aynıdır; backend yine de doğrular.
export interface Field {
  key: string
  label: string
  kind: 'number' | 'select'
  def: number | string
  min?: number
  max?: number
  step?: number
  options?: { value: string; label: string }[]
  /** Yalnızca bu koşul alanı (key) şu değerdeyken gösterilir */
  showIf?: { key: string; equals: string }
}

export interface ConditionForm {
  type: string
  label: string
  group: 'Fiyat' | 'İndikatör' | 'Hacim'
  /** 'tick': canlı fiyatla; 'bar': kapanmış mumla */
  kind: 'tick' | 'bar'
  hint: string
  /** true: seviye fiyat olarak girilir ve son fiyatla önceden doldurulur */
  priceLevel?: boolean
  timeframes?: string[]
  fields: Field[]
}

const DIR = (def: string): Field => ({
  key: 'direction', label: 'Yön', kind: 'select', def,
  options: [{ value: 'any', label: 'Her iki yön' }, { value: 'up', label: 'Yukarı' }, { value: 'down', label: 'Aşağı' }],
})
const LEVEL: Field = { key: 'level', label: 'Fiyat seviyesi', kind: 'number', def: 0, min: 0, step: 0.0001 }

export const CONDITION_FORMS: ConditionForm[] = [
  { type: 'price_above', label: 'Fiyat seviyenin üzerine çıktığında', group: 'Fiyat', kind: 'tick', priceLevel: true,
    hint: 'Fiyat seviyeyi aşağıdan yukarı kestiğinde bir kez tetiklenir. Alarm kurulduğunda fiyat zaten üstteyse, önce altına inip tekrar çıkması gerekir.', fields: [LEVEL] },
  { type: 'price_below', label: 'Fiyat seviyenin altına indiğinde', group: 'Fiyat', kind: 'tick', priceLevel: true,
    hint: 'Fiyat seviyeyi yukarıdan aşağı kestiğinde tetiklenir.', fields: [LEVEL] },
  { type: 'price_touch', label: 'Fiyat seviyeye ulaştığında', group: 'Fiyat', kind: 'tick', priceLevel: true,
    hint: 'Seviye hangi yönden gelirse gelsin, fiyat ona değdiğinde/geçtiğinde tetiklenir.', fields: [LEVEL] },
  { type: 'pct_change', label: 'Yüzdesel fiyat değişimi', group: 'Fiyat', kind: 'tick',
    hint: '"Alarm anı": alarmın kurulduğu (veya son tetiklendiği) fiyata göre. "24 saat": borsanın 24 saatlik değişimi.',
    fields: [
      { key: 'percent', label: 'Değişim (%)', kind: 'number', def: 2, min: 0.01, max: 1000, step: 0.1 },
      DIR('any'),
      { key: 'ref', label: 'Referans', kind: 'select', def: 'creation', options: [{ value: 'creation', label: 'Alarm anındaki fiyat' }, { value: '24h', label: '24 saatlik değişim' }] },
    ] },
  { type: 'rsi_level', label: 'RSI seviyeye ulaştığında', group: 'İndikatör', kind: 'bar',
    hint: 'Yalnızca KAPANMIŞ mumda değerlendirilir (yeniden boyama yok). Wilder RSI.',
    fields: [
      { key: 'period', label: 'Periyot', kind: 'number', def: 14, min: 2, max: 200, step: 1 },
      { key: 'level', label: 'RSI seviyesi', kind: 'number', def: 30, min: 0, max: 100, step: 1 },
      DIR('any'),
    ] },
  { type: 'ema_cross', label: 'EMA kesişimi', group: 'İndikatör', kind: 'bar',
    hint: 'Kapanmış mumda hızlı EMA yavaşı keserse (veya "Kapanış" seçiliyse kapanış EMA\'yı keserse). İkinci alan EMA periyodudur.',
    fields: [
      { key: 'against', label: 'Karşılaştırma', kind: 'select', def: 'ma', options: [{ value: 'ma', label: 'Hızlı EMA / Yavaş EMA' }, { value: 'price', label: 'Kapanış / EMA' }] },
      { key: 'fast', label: 'Hızlı periyot', kind: 'number', def: 9, min: 1, max: 500, step: 1, showIf: { key: 'against', equals: 'ma' } },
      { key: 'slow', label: 'Yavaş / EMA periyodu', kind: 'number', def: 21, min: 2, max: 500, step: 1 },
      DIR('any'),
    ] },
  { type: 'sma_cross', label: 'SMA kesişimi', group: 'İndikatör', kind: 'bar',
    hint: 'EMA kesişimiyle aynı mantık, basit ortalama ile.',
    fields: [
      { key: 'against', label: 'Karşılaştırma', kind: 'select', def: 'ma', options: [{ value: 'ma', label: 'Hızlı SMA / Yavaş SMA' }, { value: 'price', label: 'Kapanış / SMA' }] },
      { key: 'fast', label: 'Hızlı periyot', kind: 'number', def: 9, min: 1, max: 500, step: 1, showIf: { key: 'against', equals: 'ma' } },
      { key: 'slow', label: 'Yavaş / SMA periyodu', kind: 'number', def: 21, min: 2, max: 500, step: 1 },
      DIR('any'),
    ] },
  { type: 'macd_cross', label: 'MACD kesişimi', group: 'İndikatör', kind: 'bar',
    hint: 'MACD çizgisi sinyal (veya sıfır) çizgisini kapanmış mumda keserse.',
    fields: [
      { key: 'fast', label: 'Hızlı', kind: 'number', def: 12, min: 2, max: 200, step: 1 },
      { key: 'slow', label: 'Yavaş', kind: 'number', def: 26, min: 3, max: 400, step: 1 },
      { key: 'signal', label: 'Sinyal', kind: 'number', def: 9, min: 2, max: 200, step: 1 },
      { key: 'against', label: 'Karşılaştırma', kind: 'select', def: 'signal', options: [{ value: 'signal', label: 'Sinyal çizgisi' }, { value: 'zero', label: 'Sıfır çizgisi' }] },
      DIR('any'),
    ] },
  { type: 'vwap_cross', label: 'VWAP kesişimi', group: 'İndikatör', kind: 'bar', timeframes: ['1H', '2H', '3H', '4H', '7H', '12H', '1D', '1W'],
    hint: 'Kapanış VWAP\'ı keserse. VWAP UTC gününde (1D için hafta, 1W için ay) sıfırlanır; 1A desteklenmez. Seans başındaki ilk mumda değerlendirilmez.',
    fields: [DIR('any')] },
  { type: 'supertrend_flip', label: 'Supertrend yön değişimi', group: 'İndikatör', kind: 'bar',
    hint: 'Supertrend yönü kapanmış mumda değiştiğinde (grafikteki Supertrend ile aynı hesap).',
    fields: [
      { key: 'period', label: 'ATR periyodu', kind: 'number', def: 10, min: 2, max: 100, step: 1 },
      { key: 'multiplier', label: 'Çarpan', kind: 'number', def: 3, min: 0.1, max: 20, step: 0.1 },
      { key: 'direction', label: 'Yön', kind: 'select', def: 'any', options: [{ value: 'any', label: 'Her iki yöne' }, { value: 'up', label: 'Yükselişe dönünce' }, { value: 'down', label: 'Düşüşe dönünce' }] },
    ] },
  { type: 'volume_surge', label: 'Volume artışı', group: 'Hacim', kind: 'bar',
    hint: 'Kapanan mumun hacmi, ÖNCEKİ N mumun ortalamasının belirlenen katına ulaşırsa.',
    fields: [
      { key: 'multiplier', label: 'Kat (×)', kind: 'number', def: 2, min: 1.01, max: 100, step: 0.1 },
      { key: 'period', label: 'Ortalama periyodu', kind: 'number', def: 20, min: 2, max: 500, step: 1 },
    ] },
  { type: 'volume_ma_close', label: 'Volume MA üzerinde kapanış', group: 'Hacim', kind: 'bar',
    hint: 'Mum hacmi Volume MA üzerinde kapanırsa. "Alttan üste geçiş": önceki mum altındaydıysa; "Her mumda": üstte olan her kapanışta.',
    fields: [
      { key: 'period', label: 'MA periyodu', kind: 'number', def: 20, min: 2, max: 500, step: 1 },
      { key: 'mode', label: 'Mod', kind: 'select', def: 'cross', options: [{ value: 'cross', label: 'Alttan üste geçişte' }, { value: 'every', label: 'Her mumda' }] },
    ] },
  { type: 'vp_level', label: 'POC / VAH / VAL seviyesine ulaşıldığında', group: 'Hacim', kind: 'tick',
    hint: 'Son N kapanmış mumdan hesaplanan Volume Profile (YAKLAŞIK: mum hacmi mum aralığına eşit dağıtılır). Seviyeler her mum kapanışında güncellenir; fiyat seviyeye değince tetiklenir.',
    fields: [
      { key: 'level', label: 'Seviye', kind: 'select', def: 'poc', options: [{ value: 'poc', label: 'POC' }, { value: 'vah', label: 'VAH' }, { value: 'val', label: 'VAL' }] },
      { key: 'lookback', label: 'Mum sayısı', kind: 'number', def: 100, min: 10, max: 1000, step: 1 },
      { key: 'rows', label: 'Satır sayısı', kind: 'number', def: 24, min: 4, max: 200, step: 1 },
      { key: 'value_area', label: 'Value Area', kind: 'number', def: 0.7, min: 0.15, max: 0.99, step: 0.01 },
    ] },
]

export const GROUPS = ['Fiyat', 'İndikatör', 'Hacim'] as const

export function formFor(type: string): ConditionForm {
  const f = CONDITION_FORMS.find((c) => c.type === type)
  if (!f) throw new Error(`Bilinmeyen koşul türü: ${type}`)
  return f
}

export function defaultParams(type: string, lastPrice?: number | null): Record<string, number | string> {
  const f = formFor(type)
  const out: Record<string, number | string> = {}
  for (const fl of f.fields) out[fl.key] = fl.def
  if (f.priceLevel && lastPrice && lastPrice > 0) out.level = Number(lastPrice.toPrecision(8))
  return out
}

/** Formdaki alanlardan backend'e gidecek parametreleri üretir; gizli (showIf) alanlar çıkarılır. Hata varsa metin döner. */
export function buildParams(type: string, raw: Record<string, number | string>): { params: Record<string, number | string> } | { error: string } {
  const f = formFor(type)
  const params: Record<string, number | string> = {}
  for (const fl of f.fields) {
    if (fl.showIf && raw[fl.showIf.key] !== fl.showIf.equals) {
      // gizli alan: backend varsayılanı kullanılsın, ama doğrulayıcı (fast<slow) için makul değer gönder
      params[fl.key] = fl.def
      continue
    }
    const v = raw[fl.key]
    if (fl.kind === 'number') {
      const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'))
      if (!Number.isFinite(n)) return { error: `${fl.label}: geçerli bir sayı girin` }
      if (fl.min !== undefined && n < fl.min) return { error: `${fl.label} en az ${fl.min} olmalı` }
      if (fl.max !== undefined && n > fl.max) return { error: `${fl.label} en çok ${fl.max} olabilir` }
      if (INT_KEYS.has(fl.key) && !Number.isInteger(n)) return { error: `${fl.label}: tam sayı olmalı` }
      params[fl.key] = n
    } else {
      params[fl.key] = String(v ?? fl.def)
    }
  }
  if (type === 'price_above' || type === 'price_below' || type === 'price_touch') {
    if (!(Number(params.level) > 0)) return { error: 'Fiyat seviyesi 0\'dan büyük olmalı' }
  }
  if ((type === 'ema_cross' || type === 'sma_cross') && params.against === 'ma' && Number(params.fast) >= Number(params.slow)) {
    return { error: 'Hızlı periyot yavaş periyottan küçük olmalı' }
  }
  if (type === 'macd_cross' && Number(params.fast) >= Number(params.slow)) return { error: 'MACD hızlı periyodu yavaştan küçük olmalı' }
  return { params }
}

export const INT_KEYS = new Set(['period', 'fast', 'slow', 'signal', 'lookback', 'rows'])

export function timeframeAllowed(type: string, tf: string): boolean {
  const f = formFor(type)
  return !f.timeframes || f.timeframes.includes(tf)
}

/** Fiyat alarmı satırı mı (grafikte yatay çizgi olarak gösterilir) */
export function priceLineLevel(a: { condition: string; params: Record<string, number | string> }): number | null {
  if (a.condition === 'price_above' || a.condition === 'price_below' || a.condition === 'price_touch') {
    const v = Number(a.params.level)
    return Number.isFinite(v) && v > 0 ? v : null
  }
  return null
}

/** Alarm kaydından PUT gövdesi (yalnızca girdi alanları). */
export function toAlertInput(a: AlertInput & { id?: string }): AlertInput {
  return {
    name: a.name, exchange: a.exchange, symbol: a.symbol, timeframe: a.timeframe, condition: a.condition, params: { ...a.params },
    repeat: a.repeat, cooldown_sec: a.cooldown_sec, notify_telegram: a.notify_telegram, notify_desktop: a.notify_desktop,
    notify_sound: a.notify_sound, trigger_on: a.trigger_on, active: a.active, note: a.note,
  }
}
/** Fiyat alarmının seviyesini değiştirir; fiyat alarmı değilse null. */
export function withLevel(a: AlertInput & { id?: string }, level: number): AlertInput | null {
  if (priceLineLevel(a) === null || !Number.isFinite(level) || level <= 0) return null
  const i = toAlertInput(a)
  i.params.level = level
  return i
}
/** Koşulun grafikteki gösterimi. */
export function conditionMark(condition: string): { mark: string; text: string } {
  if (condition === 'price_above') return { mark: '▲', text: 'Fiyat bu seviyenin üstüne çıkınca' }
  if (condition === 'price_below') return { mark: '▼', text: 'Fiyat bu seviyenin altına inince' }
  return { mark: '◆', text: 'Fiyat bu seviyeye dokununca' }
}
