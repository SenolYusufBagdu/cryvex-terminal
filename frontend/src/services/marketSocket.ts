// SPDX-License-Identifier: Apache-2.0
// Arayüz <-> backend WebSocket istemcisi: otomatik yeniden bağlanma, abonelik sayımı, yeniden abone olma.
import type { ServerMsg, SubKey } from './types.ts'

export type SocketState = 'connecting' | 'open' | 'closed'

export interface WsLike {
  readyState: number
  send(data: string): void
  close(): void
  onopen: ((ev: unknown) => void) | null
  onmessage: ((ev: { data: unknown }) => void) | null
  onclose: ((ev: unknown) => void) | null
  onerror: ((ev: unknown) => void) | null
}

const OPEN = 1

export function subId(k: SubKey): string {
  return `${k.exchange}|${k.kind}|${k.symbol}|${k.interval ?? ''}`
}

export interface Timers {
  set: (fn: () => void, ms: number) => unknown
  clear: (h: unknown) => void
}

export class MarketSocket {
  state: SocketState = 'closed'
  private ws: WsLike | null = null
  private refs = new Map<string, { key: SubKey; n: number }>()
  private listeners = new Set<(m: ServerMsg) => void>()
  private stateListeners = new Set<(s: SocketState) => void>()
  private attempt = 0
  private timer: unknown = null
  private everOpen = false

  private readonly url: string
  private readonly factory: (url: string) => WsLike
  private readonly timers: Timers
  private readonly rand: () => number

  constructor(
    url: string,
    factory: (url: string) => WsLike = (u) => new WebSocket(u) as unknown as WsLike,
    timers: Timers = { set: (f, ms) => setTimeout(f, ms), clear: (h) => clearTimeout(h as number) },
    rand: () => number = Math.random,
  ) {
    this.url = url
    this.factory = factory
    this.timers = timers
    this.rand = rand
  }

  /** Aboneliği sayarak ekler; dönen fonksiyon aboneliği bırakır. Aynı anahtar bir kez gönderilir. */
  subscribe(key: SubKey): () => void {
    const id = subId(key)
    let r = this.refs.get(id)
    if (!r) {
      r = { key, n: 0 }
      this.refs.set(id, r)
    }
    r.n += 1
    if (r.n === 1) this.send({ op: 'subscribe', ...key })
    this.ensureConnection()
    let released = false
    return () => {
      if (released) return
      released = true
      const cur = this.refs.get(id)
      if (!cur) return
      cur.n -= 1
      if (cur.n <= 0) {
        this.refs.delete(id)
        this.send({ op: 'unsubscribe', ...key })
      }
    }
  }

  on(listener: (m: ServerMsg) => void): () => void {
    this.listeners.add(listener)
    this.ensureConnection()
    return () => this.listeners.delete(listener)
  }

  onState(listener: (s: SocketState) => void): () => void {
    this.stateListeners.add(listener)
    listener(this.state)
    return () => this.stateListeners.delete(listener)
  }

  private wanted(): boolean {
    return this.refs.size > 0 || this.listeners.size > 0
  }

  private setState(s: SocketState) {
    if (this.state === s) return
    this.state = s
    this.stateListeners.forEach((l) => l(s))
  }

  private dispatch(m: ServerMsg) {
    // Bir dinleyicideki hata diğerlerini durdurmaz ve "geçersiz mesaj" diye yanlış raporlanmaz.
    this.listeners.forEach((l) => {
      try {
        l(m)
      } catch (e) {
        console.error('[BGD] mesaj dinleyicisi hata verdi:', e)
      }
    })
  }

  private send(obj: unknown) {
    if (this.ws && this.ws.readyState === OPEN) this.ws.send(JSON.stringify(obj))
    // bağlı değilse: onopen tüm abonelikleri yeniden gönderir
  }

  private ensureConnection() {
    if (!this.ws && this.timer === null && this.wanted()) this.open()
  }

  private open() {
    this.setState('connecting')
    const ws = this.factory(this.url)
    this.ws = ws
    ws.onopen = () => {
      this.attempt = 0
      this.setState('open')
      for (const { key } of this.refs.values()) this.send({ op: 'subscribe', ...key })
      if (this.everOpen) this.dispatch({ type: 'resync' })
      this.everOpen = true
    }
    ws.onmessage = (ev) => {
      let msg: ServerMsg
      try {
        msg = JSON.parse(String(ev.data)) as ServerMsg
      } catch {
        this.dispatch({ type: 'error', message: 'Backend geçersiz bir mesaj gönderdi' })
        return
      }
      this.dispatch(msg)
    }
    ws.onerror = () => {
      /* onclose her zaman ardından gelir; yeniden bağlanma orada planlanır */
    }
    ws.onclose = () => {
      if (this.ws !== ws) return
      this.ws = null
      this.setState('closed')
      this.attempt += 1
      const delay = Math.min(15000, 1000 * 2 ** (this.attempt - 1)) * (0.5 + 0.5 * this.rand())
      this.timer = this.timers.set(() => {
        this.timer = null
        if (this.wanted()) this.open()
      }, delay)
    }
  }
}

export const BACKEND_HTTP = 'http://127.0.0.1:8000'
export const BACKEND_WS = 'ws://127.0.0.1:8000/ws'

let singleton: MarketSocket | null = null
export function marketSocket(): MarketSocket {
  return (singleton ??= new MarketSocket(BACKEND_WS))
}
