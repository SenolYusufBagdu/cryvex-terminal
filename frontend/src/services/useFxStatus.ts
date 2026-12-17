// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from 'react'
import { api } from './api.ts'
import type { FxStatus, PythExtra } from './types.ts'

/** FX sağlayıcı durumu (yalnızca FX seçiliyken çekilir). Hata gizlenmez: error alanında döner. */
export function useFxStatus(source: 'fx' | 'fxcm' | 'dukascopy' | 'pyth' | null): { status: (FxStatus & Partial<PythExtra>) | null; error: string | null } {
  const [state, setState] = useState<{ status: (FxStatus & Partial<PythExtra>) | null; error: string | null }>({ status: null, error: null })
  useEffect(() => {
    if (!source) return
    setState({ status: null, error: null })
    const ctrl = new AbortController()
    api.fxStatus(source, ctrl.signal).then((status) => setState({ status, error: null }))
      .catch((e: unknown) => { if (!(e instanceof DOMException && e.name === 'AbortError')) setState({ status: null, error: e instanceof Error ? e.message : String(e) }) })
    return () => ctrl.abort()
  }, [source])
  return state
}
