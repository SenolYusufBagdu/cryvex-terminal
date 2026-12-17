// SPDX-License-Identifier: Apache-2.0
export const MARGIN = 6

/** Panel konumunu görünür alana sıkıştırır (sağa/alta taşarsa imlecin soluna/üstüne çevirir). */
export function clampPosition(x: number, y: number, w: number, h: number, vw: number, vh: number, margin = MARGIN): { left: number; top: number } {
  let left = x
  let top = y
  if (left + w + margin > vw) left = Math.max(margin, x - w)
  if (top + h + margin > vh) top = Math.max(margin, vh - h - margin)
  return { left: Math.max(margin, left), top: Math.max(margin, top) }
}
