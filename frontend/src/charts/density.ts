// SPDX-License-Identifier: Apache-2.0
// Mum yoğunluğu: başlangıç mum aralığı ve sıkışık görünümde kenarlık davranışı (saf fonksiyonlar).
/** Sıfırlamada hedeflenen en çok mum sayısı */
export const VISIBLE_BARS = 150
/** Bir mumun okunabilir kalması için en küçük başlangıç aralığı (px): dar panellerde mumlar ezilmez, daha az mum gösterilir. */
export const MIN_START_SPACING = 6
export const MAX_START_SPACING = 30
/** Bu aralığın altında (kullanıcı uzaklaştırınca) kenarlık kapatılır; fitil+gövde tek renkte net kalır. */
export const DENSE_SPACING = 5

export function startBarSpacing(width: number, visibleBars = VISIBLE_BARS): number {
  return Math.max(MIN_START_SPACING, Math.min(MAX_START_SPACING, (width - 80) / visibleBars))
}
/** Görünür mantıksal aralıktan gerçek mum aralığı (px). */
export function spacingFromRange(plotWidth: number, from: number, to: number): number {
  const n = to - from
  return n > 0 && plotWidth > 0 ? plotWidth / n : 0
}
export const isDense = (spacing: number): boolean => spacing > 0 && spacing < DENSE_SPACING
