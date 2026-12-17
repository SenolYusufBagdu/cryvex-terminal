// SPDX-License-Identifier: Apache-2.0
// Çizim modeli. Noktalar (zaman, fiyat) koordinatlarında saklanır: zaman dilimi/yakınlaştırma değişince yerinde kalır.
export type ToolId =
  | 'trend' | 'horizontal' | 'vertical' | 'ray' | 'extended' | 'rect' | 'channel'
  | 'fibRetr' | 'fibExt' | 'text' | 'arrow' | 'long' | 'short'
  | 'hray' | 'cross' | 'info' | 'angle' | 'priceRange' | 'dateRange' | 'datePrice' | 'circle' | 'arrowUp' | 'arrowDown'

export const FONT_STACKS: Record<'sans' | 'serif' | 'mono', string> = { sans: 'sans-serif', serif: 'Georgia, serif', mono: 'Consolas, "Courier New", monospace' }
export const FONT_LABELS: Record<'sans' | 'serif' | 'mono', string> = { sans: 'Sans', serif: 'Serif', mono: 'Mono' }

export interface Pt { time: number; price: number }
export interface FibLevel { value: number; color: string; on: boolean }
export type LineStyle = 'solid' | 'dashed' | 'dotted'

export interface DrawingStyle {
  color: string
  /** Long/Short: zarar bölgesi rengi */
  colorAlt: string
  width: number
  lineStyle: LineStyle
  /** 0..1 dolgu opaklığı */
  fill: number
  fontSize: number
  extendLeft: boolean
  extendRight: boolean
  /** Fark/yüzde/mum sayısı gibi bilgi etiketleri */
  showLabels: boolean
  fibLevels: FibLevel[]
  /** 0.1..1 çizgi/yazı opaklığı */
  opacity: number
  /** Dolgu rengi; boşsa çizgi rengi */
  fillColor: string
  /** Yazı rengi; boşsa çizgi rengi */
  textColor: string
  bold: boolean
  italic: boolean
  align: 'left' | 'center' | 'right'
  /** Nesne metni/etiketi yatay hizası (nesnenin kapsama kutusuna göre). Yoksa eski (v0.9) yerleşim korunur. */
  textAlign?: 'left' | 'center' | 'right'
  /** Metin kutusu arka planı (boş = tool varsayılanı) ve opaklığı */
  bgColor: string
  bgOpacity: number
  /** Metin kutusu kenarlığı: 0 = yok */
  borderWidth: number
  borderColor: string
  /** Yazı tipi ailesi (varsayılan: sans) */
  fontFamily?: 'sans' | 'serif' | 'mono'
  /** Metin kutusu genişliği (px); 0/yok = otomatik, doluysa uzun metin satır kaydırır */
  boxWidth?: number
  /** Metin kutusu iç boşluğu (px) */
  padding?: number
  /** Nesneye bağlı etiket (her çizim türünde, nesneyle birlikte taşınır/ölçeklenir) */
  label: string
}

export interface Drawing {
  id: string
  tool: ToolId
  points: Pt[]
  style: DrawingStyle
  text: string
  /** Kullanıcının verdiği ad (nesne listesinde görünür); boşsa araç adı gösterilir */
  name: string
  locked: boolean
  hidden: boolean
  /** borsa|sembol */
  scope: string
  createdAt: number
  /** Son değişiklik (UTC epoch ms); eski kayıtlarda yok */
  updatedAt?: number
  /** Yalnızca bu zaman dilimlerinde görünür; yoksa/boşsa tümünde (çizim sembole bağlıdır, zaman dilimine değil) */
  timeframes?: string[]
}

export interface ToolDef {
  id: ToolId
  name: string
  group: 'Çizgiler' | 'Şekiller' | 'Fibonacci' | 'Not' | 'Pozisyon' | 'Ölçüm'
  /** Oluşturmak için gereken tıklama sayısı */
  clicks: number
  hint: string
}

export const TOOLS: ToolDef[] = [
  { id: 'trend', name: 'Trend Line', group: 'Çizgiler', clicks: 2, hint: 'İki nokta seçin (veya sürükleyin)' },
  { id: 'horizontal', name: 'Horizontal Line', group: 'Çizgiler', clicks: 1, hint: 'Fiyat seviyesine tıklayın' },
  { id: 'vertical', name: 'Vertical Line', group: 'Çizgiler', clicks: 1, hint: 'Muma tıklayın' },
  { id: 'ray', name: 'Ray', group: 'Çizgiler', clicks: 2, hint: 'Başlangıç ve yön noktasını seçin' },
  { id: 'extended', name: 'Extended Line', group: 'Çizgiler', clicks: 2, hint: 'İki nokta seçin; çizgi iki yana uzar' },
  { id: 'channel', name: 'Parallel Channel', group: 'Çizgiler', clicks: 3, hint: 'İki nokta, sonra kanal genişliği için üçüncü nokta' },
  { id: 'rect', name: 'Rectangle', group: 'Şekiller', clicks: 2, hint: 'Karşılıklı iki köşeyi seçin' },
  { id: 'fibRetr', name: 'Fibonacci Retracement', group: 'Fibonacci', clicks: 2, hint: 'Hareketin başlangıç ve bitiş noktası' },
  { id: 'fibExt', name: 'Fibonacci Extension', group: 'Fibonacci', clicks: 3, hint: '1) hareket başı 2) hareket sonu 3) geri çekilme sonu' },
  { id: 'text', name: 'Text', group: 'Not', clicks: 1, hint: 'Yazının yerine tıklayın' },
  { id: 'arrow', name: 'Arrow', group: 'Not', clicks: 2, hint: 'Başlangıç ve ok ucunu seçin' },
  { id: 'hray', name: 'Horizontal Ray', group: 'Çizgiler', clicks: 1, hint: 'Başlangıç noktasına tıklayın; çizgi sağa uzar' },
  { id: 'cross', name: 'Cross Line', group: 'Çizgiler', clicks: 1, hint: 'Yatay + dikey çizgi için tıklayın' },
  { id: 'info', name: 'Info Line', group: 'Çizgiler', clicks: 2, hint: 'İki nokta; fiyat farkı, yüzde ve süre gösterilir' },
  { id: 'angle', name: 'Trend Angle', group: 'Çizgiler', clicks: 2, hint: 'İki nokta; ekrandaki eğim açısı gösterilir' },
  { id: 'circle', name: 'Circle', group: 'Şekiller', clicks: 2, hint: 'Çevreleyen kutunun iki köşesi (elips)' },
  { id: 'arrowUp', name: 'Arrow Mark Up', group: 'Not', clicks: 1, hint: 'Yukarı ok işareti için tıklayın' },
  { id: 'arrowDown', name: 'Arrow Mark Down', group: 'Not', clicks: 1, hint: 'Aşağı ok işareti için tıklayın' },
  { id: 'priceRange', name: 'Price Range', group: 'Ölçüm', clicks: 2, hint: 'İki fiyat seviyesi; fark ve yüzde gösterilir' },
  { id: 'dateRange', name: 'Date Range', group: 'Ölçüm', clicks: 2, hint: 'İki zaman noktası; süre gösterilir (UTC)' },
  { id: 'datePrice', name: 'Date and Price Range', group: 'Ölçüm', clicks: 2, hint: 'Köşegen iki nokta; fiyat farkı, yüzde ve süre' },
  { id: 'long', name: 'Long Position', group: 'Pozisyon', clicks: 1, hint: 'Giriş noktasına tıklayın; hedef/stop sürükleyerek ayarlanır' },
  { id: 'short', name: 'Short Position', group: 'Pozisyon', clicks: 1, hint: 'Giriş noktasına tıklayın; hedef/stop sürükleyerek ayarlanır' },
]

export const toolDef = (id: ToolId): ToolDef => TOOLS.find((t) => t.id === id)!

export const FIB_RETR_LEVELS: FibLevel[] = [
  { value: 0, color: '#787b86', on: true }, { value: 0.236, color: '#f23645', on: true }, { value: 0.382, color: '#ff9800', on: true },
  { value: 0.5, color: '#4caf50', on: true }, { value: 0.618, color: '#089981', on: true }, { value: 0.786, color: '#00bcd4', on: true },
  { value: 1, color: '#787b86', on: true }, { value: 1.618, color: '#2962ff', on: false }, { value: 2.618, color: '#f23645', on: false },
  { value: 3.618, color: '#9c27b0', on: false }, { value: 4.236, color: '#e91e63', on: false },
]
export const FIB_EXT_LEVELS: FibLevel[] = FIB_RETR_LEVELS.map((l) => ({ ...l, on: [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618].includes(l.value) }))

export function defaultStyle(tool: ToolId): DrawingStyle {
  const base: DrawingStyle = {
    color: '#2962ff', colorAlt: '#ef5350', width: 2, lineStyle: 'solid', fill: 0.1, fontSize: 13,
    extendLeft: false, extendRight: false, showLabels: false, fibLevels: [],
    opacity: 1, fillColor: '', textColor: '', bold: false, italic: false, align: 'left', bgColor: '', bgOpacity: 0.35, borderWidth: 0, borderColor: '', label: '', fontFamily: 'sans', boxWidth: 0, padding: 5,
  }
  switch (tool) {
    case 'ray': return { ...base, extendRight: true }
    case 'extended': return { ...base, extendLeft: true, extendRight: true }
    case 'horizontal': case 'vertical': return { ...base, color: '#f0b90b' }
    case 'rect': return { ...base, fill: 0.15, color: '#2962ff' }
    case 'channel': return { ...base, fill: 0.1 }
    case 'fibRetr': return { ...base, color: '#787b86', width: 1, fill: 0.06, fibLevels: FIB_RETR_LEVELS.map((l) => ({ ...l })) }
    case 'fibExt': return { ...base, color: '#787b86', width: 1, fill: 0.06, extendRight: true, fibLevels: FIB_EXT_LEVELS.map((l) => ({ ...l })) }
    case 'text': return { ...base, color: '#e6e8ec', fill: 0.0 }
    case 'arrow': return { ...base, color: '#ff9800', width: 3 }
    case 'arrowUp': return { ...base, color: '#26a69a', width: 3 }
    case 'arrowDown': return { ...base, color: '#ef5350', width: 3 }
    case 'hray': case 'cross': return { ...base, color: '#f0b90b' }
    case 'circle': return { ...base, fill: 0.12 }
    case 'priceRange': case 'dateRange': case 'datePrice': return { ...base, color: '#9c9fb0', width: 1, fill: 0.12, fontSize: 12 }
    case 'long': return { ...base, color: '#26a69a', colorAlt: '#ef5350', fill: 0.2, width: 1, fontSize: 12 }
    case 'short': return { ...base, color: '#26a69a', colorAlt: '#ef5350', fill: 0.2, width: 1, fontSize: 12 }
    default: return base
  }
}
