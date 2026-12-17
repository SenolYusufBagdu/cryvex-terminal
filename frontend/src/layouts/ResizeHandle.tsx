// SPDX-License-Identifier: Apache-2.0
import { useCallback, useRef } from 'react'

interface Props {
  /** 'x': sütun ayırıcı (dikey çizgi), 'y': satır ayırıcı (yatay çizgi) */
  axis: 'x' | 'y'
  /** Sürüklerken piksel farkını (dx veya dy) bildirir */
  onDelta: (delta: number) => void
  label: string
}

export function ResizeHandle({ axis, onDelta, label }: Props) {
  const last = useRef(0)

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault()
      const el = e.currentTarget
      el.setPointerCapture(e.pointerId)
      last.current = axis === 'x' ? e.clientX : e.clientY

      const move = (ev: PointerEvent) => {
        const cur = axis === 'x' ? ev.clientX : ev.clientY
        onDelta(cur - last.current)
        last.current = cur
      }
      const up = (ev: PointerEvent) => {
        el.releasePointerCapture(ev.pointerId)
        el.removeEventListener('pointermove', move)
        el.removeEventListener('pointerup', up)
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
      }
      document.body.style.cursor = axis === 'x' ? 'col-resize' : 'row-resize'
      document.body.style.userSelect = 'none'
      el.addEventListener('pointermove', move)
      el.addEventListener('pointerup', up)
    },
    [axis, onDelta],
  )

  return (
    <div
      role="separator"
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-label={label}
      onPointerDown={onPointerDown}
      className={
        axis === 'x'
          ? 'w-1 shrink-0 cursor-col-resize bg-bgd-border hover:bg-bgd-accent transition-colors'
          : 'h-1 shrink-0 cursor-row-resize bg-bgd-border hover:bg-bgd-accent transition-colors'
      }
    />
  )
}
