// SPDX-License-Identifier: Apache-2.0
import type { ThemeColors } from '../theme/tokens.ts'

/** Grafiğin ihtiyaç duyduğu renkler: tema tokenlarından türetilir (tek doğruluk kaynağı theme/tokens.ts). */
export interface ChartColors {
  background: string
  text: string
  grid: string
  border: string
  crosshair: string
  /** Yükseliş / düşüş (çizgi, alan, bar, hacim vb.) */
  up: string
  down: string
  bullBody: string
  bullWick: string
  bullBorder: string
  bearBody: string
  bearWick: string
  bearBorder: string
}

export function chartColorsFrom(t: ThemeColors): ChartColors {
  return {
    background: t.chartBg, text: t.textMuted, grid: t.grid, border: t.border, crosshair: t.crosshair,
    up: t.up, down: t.down,
    bullBody: t.bullBody, bullWick: t.bullWick, bullBorder: t.bullBorder,
    bearBody: t.bearBody, bearWick: t.bearWick, bearBorder: t.bearBorder,
  }
}
