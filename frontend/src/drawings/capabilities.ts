// SPDX-License-Identifier: Apache-2.0
const NO_LINE = ['text', 'long', 'short']
const WITH_FILL = ['rect', 'channel', 'fibRetr', 'fibExt', 'long', 'short', 'circle', 'priceRange', 'dateRange', 'datePrice']
const WITH_TEXT_FIELD = ['arrow', 'rect', 'circle', 'arrowUp', 'arrowDown']
const WITH_EXTEND = ['trend', 'channel', 'fibRetr', 'fibExt', 'info', 'angle']

/** Nesne türüne göre hangi ayarların anlamlı olduğu (gereksiz seçenekler gösterilmez). */
export function capabilities(tool: string) {
  const fib = tool === 'fibRetr' || tool === 'fibExt'
  return {
    line: !NO_LINE.includes(tool),
    fill: WITH_FILL.includes(tool),
    extend: WITH_EXTEND.includes(tool),
    changeLabel: tool === 'trend',
    fib,
    textBox: tool === 'text',
    textField: WITH_TEXT_FIELD.includes(tool),
    twoColors: tool === 'long' || tool === 'short',
    boxStyle: true,
  }
}

