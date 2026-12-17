// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from 'react'

// localStorage'a yazılan basit kalıcı state. Hata olursa (kota, gizli mod) sessizce yutulmaz, konsola yazılır.
export function usePersistentState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key)
      return raw === null ? initial : ({ ...((typeof initial === 'object' && initial) || {}), ...JSON.parse(raw) } as T)
    } catch (err) {
      console.error('[BGD] kayıtlı ayar okunamadı:', key, err)
      return initial
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch (err) {
      console.error('[BGD] ayar kaydedilemedi:', key, err)
    }
  }, [key, value])

  return [value, setValue] as const
}
