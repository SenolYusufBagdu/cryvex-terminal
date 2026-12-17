// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useState } from 'react'
import { marketSocket, type SocketState } from './marketSocket.ts'
import type { ExchangeId, StreamState } from './types.ts'

export interface StreamInfo {
  state: StreamState
  detail: string | null
  attempt: number
}

export interface ConnectionStatus {
  backend: SocketState
  stream: StreamInfo | undefined
  lastError: string | undefined
  dismissError: () => void
}

/** Arayüz-backend bağlantısı ve seçili borsanın canlı akış durumu. Hatalar görünür kalır. */
export function useConnectionStatus(exchange: ExchangeId): ConnectionStatus {
  const [backend, setBackend] = useState<SocketState>('closed')
  const [streams, setStreams] = useState<Partial<Record<ExchangeId, StreamInfo>>>({})
  const [errors, setErrors] = useState<Partial<Record<ExchangeId | 'app', string>>>({})

  useEffect(() => {
    const sock = marketSocket()
    const offState = sock.onState((s) => {
      setBackend(s)
      if (s !== 'open') setStreams({}) // backend yoksa akış durumu bilinmez
    })
    const off = sock.on((m) => {
      if (m.type === 'status') {
        setStreams((st) => ({ ...st, [m.exchange]: { state: m.state, detail: m.detail, attempt: m.attempt } }))
        if (m.state === 'connected') setErrors((e) => ({ ...e, [m.exchange]: undefined }))
      } else if (m.type === 'error') {
        setErrors((e) => ({ ...e, [m.exchange ?? 'app']: m.message }))
      }
    })
    return () => {
      off()
      offState()
    }
  }, [])

  const dismissError = useCallback(() => setErrors((e) => ({ ...e, [exchange]: undefined, app: undefined })), [exchange])

  return { backend, stream: streams[exchange], lastError: errors[exchange] ?? errors.app, dismissError }
}
