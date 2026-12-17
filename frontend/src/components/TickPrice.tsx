// SPDX-License-Identifier: Apache-2.0
// Fiyat hücresi: son değişim yönüne göre yeşil/kırmızı kalır, her yeni tikte kısa bir arka plan parlaması yapar.
import { useEffect, useRef, useState } from 'react'

export function TickPrice({ value, text, className = '', testId }: { value: number | null | undefined; text: string; className?: string; testId?: string }) {
  const prev = useRef<number | null>(null)
  const [dir, setDir] = useState<'up' | 'down' | null>(null)
  const [pulse, setPulse] = useState(0)
  useEffect(() => {
    if (value == null) return
    if (prev.current !== null && value !== prev.current) { setDir(value > prev.current ? 'up' : 'down'); setPulse((n) => n + 1) }
    prev.current = value
  }, [value])
  return (
    <span key={pulse} data-testid={testId} data-dir={dir ?? 'none'} className={`${className} rounded px-1 ${dir === 'up' ? 'text-bgd-up tick-up' : dir === 'down' ? 'text-bgd-down tick-down' : 'text-bgd-strong'}`}>{text}</span>
  )
}
