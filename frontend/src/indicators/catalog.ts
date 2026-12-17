// SPDX-License-Identifier: Apache-2.0
import { INDICATORS, type IndicatorId, type Params } from './engine.ts'

export type VpKind = 'vpFixed' | 'vpAnchored' | 'pavp'
export type InstanceKind = IndicatorId | VpKind

export interface Instance {
  uid: string
  kind: InstanceKind
  params: Params
  visible: boolean
  colors: Record<string, string>
}

export const VP_DEFAULTS: Record<VpKind, Params> = {
  vpFixed: { from: 0, to: 0, rows: 24, valueAreaPct: 70 },
  vpAnchored: { from: 0, rows: 24, valueAreaPct: 70 },
  pavp: { pivotLength: 20, rows: 25, valueAreaPct: 68, width: 30, placement: 'left', showPoc: 'on', showVa: 'on', showBackground: 'on', showLabels: 'on' },
}

const ONOFF = [['on', 'Açık'], ['off', 'Kapalı']] as const
const SMOOTH = ['sma', 'ema', 'hma', 'rma', 'wma', 'vwma', 'swma', 'highlow', 'linreg', 'median', 'mom', 'percentrank'].map((t) => [t, t] as const)
/** Metin değerli parametreler: açılır liste seçenekleri [değer, etiket] */
export const PARAM_OPTIONS: Record<string, readonly (readonly [string, string])[]> = {
  period: [['day', 'Gün (UTC)'], ['week', 'Hafta'], ['month', 'Ay']],
  formula: [['standard', 'Standard (2 periyot)'], ['average', 'Ortalama']],
  smoothType: SMOOTH,
  showBoxes: ONOFF, showPoc: ONOFF, showVa: ONOFF, showBackground: ONOFF, showLabels: ONOFF,
  placement: [['left', 'Sol'], ['right', 'Sağ']],
}

export const PARAM_LABELS: Record<string, string> = {
  length: 'Periyot', multiplier: 'Çarpan', atrLength: 'ATR periyodu', conversion: 'Dönüşüm hattı', base: 'Baz hattı',
  spanB: 'Span B', displacement: 'Öteleme', kLength: '%K periyodu', kSmooth: '%K yumuşatma', dSmooth: '%D yumuşatma',
  short: 'Kısa periyot', long: 'Uzun periyot', period: 'Sıfırlama', rows: 'Satır sayısı', valueAreaPct: 'Value Area %',
  threshold: 'Tükenme eşiği', smoothType: 'Yumuşatma türü', fastLength: 'Hızlı periyot', fastSmooth: 'Hızlı yumuşatma',
  slowLength: 'Yavaş periyot', slowSmooth: 'Yavaş yumuşatma', avgSmooth: 'Ortalama yumuşatma', formula: 'Formül',
  showBoxes: 'Grafikte kutular', maxBoxes: 'Maks. kutu sayısı', pivotLength: 'Pivot sol/sağ uzunluk', width: 'Profil genişliği %',
  placement: 'Yerleşim', showPoc: 'POC çizgisi', showVa: 'VAH/VAL ve alan', showBackground: 'Arka plan', showLabels: 'Pivot etiketleri',
}

export interface CatalogEntry {
  kind: InstanceKind
  name: string
  category: string
  description: string
  /** Eklerken grafikte nokta seçmek gerekir: 'one' (çapa) veya 'two' (aralık) */
  placement?: 'one' | 'two'
}

const DESC: Record<string, string> = {
  wrte: 'Hızlı/yavaş (21/112) %R ile trend tükenmesi: aşırı alım/satım bölgesi, trend başlangıcı ve kırılma okları, grafikte kutular.',
  pavp: 'Pivotlar arası hacim profilleri (POC, VAH, VAL) ve son pivottan gelişen profil. Yaklaşık veri.',
  vwap: 'Hacim ağırlıklı ortalama fiyat; UTC gün/hafta/ay başında sıfırlanır.',
  avwap: 'Seçtiğiniz muma çapalanan VWAP. Eklerken grafikte bir muma tıklayın.',
  vpFixed: 'Seçtiğiniz iki mum arasındaki hacim profili (POC, VAH, VAL). Yaklaşık veri.',
  vpAnchored: 'Seçtiğiniz mumdan son muma kadar hacim profili. Yaklaşık veri.',
  supertrend: 'ATR tabanlı trend takip çizgisi.',
  ichimoku: 'Tenkan, Kijun, Senkou A/B bulutu ve Chikou.',
  bollinger: 'SMA etrafında standart sapma bantları.',
  keltner: 'EMA etrafında ATR bantları.',
  donchian: 'N periyotluk en yüksek / en düşük kanalı.',
  stochastic: '%K ve %D osilatörü (14,3,3).',
  cci: 'Commodity Channel Index.',
  williamsR: 'Williams %R osilatörü.',
  roc: 'Fiyat değişim oranı (%).',
  atr: 'Average True Range (Wilder).',
  volume: 'Mum hacmi (yükselen/düşen renkli).',
  volumeMa: 'Hacim ve hacmin hareketli ortalaması.',
  obv: 'On Balance Volume.',
  volumeOsc: 'Kısa/uzun hacim EMA farkı (%).',
  cumVolume: 'Kümülatif hacim (veri başından).',
}

const CATEGORY_ORDER = ['Hacim tabanlı', 'Trend', 'Volatilite', 'Momentum', 'Hacim']

export const CATALOG: CatalogEntry[] = ([
  { kind: 'avwap', name: 'Anchored VWAP', category: 'Hacim tabanlı', description: DESC.avwap, placement: 'one' as const },
  { kind: 'vpFixed', name: 'Fixed Range Volume Profile', category: 'Hacim tabanlı', description: DESC.vpFixed, placement: 'two' },
  { kind: 'vpAnchored', name: 'Anchored Volume Profile', category: 'Hacim tabanlı', description: DESC.vpAnchored, placement: 'one' },
  { kind: 'pavp', name: 'Volume Profile, Pivot Anchored (PAVP)', category: 'Hacim tabanlı', description: DESC.pavp },
  { kind: 'vwap', name: 'VWAP', category: 'Hacim tabanlı', description: DESC.vwap },
  ...(Object.values(INDICATORS)
    .filter((d) => d.id !== 'avwap' && d.id !== 'vwap')
    .map((d): CatalogEntry => ({ kind: d.id, name: d.name, category: d.category, description: DESC[d.id] ?? '' }))),
] as CatalogEntry[]).sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category))

export const catalogEntry = (kind: InstanceKind) => CATALOG.find((e) => e.kind === kind)!

export function isVp(kind: InstanceKind): kind is VpKind {
  return kind === 'vpFixed' || kind === 'vpAnchored' || kind === 'pavp'
}

export function defaultParams(kind: InstanceKind): Params {
  return isVp(kind) ? { ...VP_DEFAULTS[kind] } : { ...INDICATORS[kind].defaults }
}

export const DEFAULT_COLORS: Record<string, string> = {
  tenkan: '#2962ff', kijun: '#b71c1c', chikou: '#43a047', spanA: '#26a69a', spanB: '#ef5350',
  upper: '#2962ff', basis: '#ff6d00', lower: '#2962ff', up: '#26a69a', down: '#ef5350',
  vwap: '#9c27b0', avwap: '#e91e63', k: '#2962ff', d: '#ff6d00', cci: '#2962ff', wr: '#7e57c2', roc: '#2962ff',
  atr: '#ef5350', ma: '#ff6d00', obv: '#2962ff', osc: '#2962ff', cum: '#26a69a', volume: '#5b667a',
  fast: '#9aa4b5', slow: '#8baeff', avg: '#9aa4b5', cold: '#2466A7', hot: '#CA0017',
  pavpVa: '#fbc02d', pavpOut: '#434651', pavpPoc: '#ff0000', pavpVah: '#2962ff', pavpBg: '#2962ff',
  vpUp: '#2962ff', vpDown: '#ff9800', poc: '#ffeb3b', va: '#9c27b0',
}

export const STORAGE_KEY_INDICATORS = 'bgd.indicators.v1'
