// SPDX-License-Identifier: Apache-2.0
/** Fiyat: borsa hassasiyeti biliniyorsa onu, bilinmiyorsa büyüklüğe göre uygun basamak sayısını kullanır. */
export function formatPrice(value: number, precision?: number | null): string {
  if (!Number.isFinite(value)) return '—'
  const digits = precision ?? (value >= 1000 ? 2 : value >= 1 ? 4 : value >= 0.01 ? 5 : 8)
  return value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

export function formatPct(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}%`
}

/** Temel varlık cinsinden hacim: 12.3K, 4.56M ... */
export function formatVolume(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  const abs = Math.abs(value)
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`
  if (abs >= 1e3) return `${(value / 1e3).toFixed(2)}K`
  return value.toFixed(abs >= 1 ? 2 : 4)
}
