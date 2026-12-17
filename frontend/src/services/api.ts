// SPDX-License-Identifier: Apache-2.0
// Backend REST istemcisi. Hatalar yutulmaz: ApiError ile açıklayıcı mesaj yükselir.
import { dedupe } from './dedupe.ts'
import { logEvent } from './eventLog.ts'
import { BACKEND_HTTP } from './marketSocket.ts'
import type { CachedCandles, Candle, ConnectionInfo, ExchangeId, FxStatus, ProviderInfo, ProviderTest, SourceInterval, SymbolInfo, TickersResult , PythExtra } from './types.ts'

export class ApiError extends Error {
  readonly status: number | null
  constructor(message: string, status: number | null) {
    super(message)
    this.status = status
    logEvent('warn', 'rest', status === null ? message : `HTTP ${status}: ${message}`)
  }
}

function get<T>(path: string, params: Record<string, string | number | undefined>, signal?: AbortSignal): Promise<T> {
  const url = new URL(path, BACKEND_HTTP)
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v))
  return dedupe(url.toString(), () => fetchJson<T>(url), signal)
}

async function fetchJson<T>(url: URL): Promise<T> {
  let res: Response
  try {
    res = await fetch(url)
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new ApiError('Backend\'e ulaşılamıyor. Backend çalışıyor mu? (python backend/run.py)', null)
  }
  if (!res.ok) {
    let detail = `HTTP ${res.status}`
    try {
      const body = (await res.json()) as { detail?: unknown }
      if (typeof body.detail === 'string') detail = body.detail
      else if (body.detail) detail = JSON.stringify(body.detail)
    } catch {
      /* gövde JSON değil */
    }
    throw new ApiError(detail, res.status)
  }
  return (await res.json()) as T
}

/** Değiştiren istekler (POST/PUT/DELETE). Hatalar yutulmaz: ApiError (422 ayrıntıları okunur Türkçe metne çevrilir). */
export async function send<T>(method: 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(new URL(path, BACKEND_HTTP), {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('Backend\'e ulaşılamıyor. Backend çalışıyor mu? (python backend/run.py)', null)
  }
  if (!res.ok) {
    let detail = `HTTP ${res.status}`
    try {
      const b = (await res.json()) as { detail?: unknown }
      if (typeof b.detail === 'string') detail = b.detail
      else if (Array.isArray(b.detail)) {
        detail = b.detail
          .map((d: { loc?: unknown[]; msg?: string }) => `${(d.loc ?? []).filter((x) => x !== 'body').join('.')}: ${String(d.msg ?? '').replace(/^Value error, /, '')}`)
          .join('; ')
      }
    } catch {
      /* gövde JSON değil */
    }
    throw new ApiError(detail, res.status)
  }
  return (await res.json()) as T
}

export const getJson = get

export interface LogsInfo {
  dir: string; note: string; total_bytes: number
  config: { enabled: boolean; max_mb: number; backups: number; retention_days: number; level: string }
  limits: Record<string, [number, number]>; files: { name: string; bytes: number; modified: number }[]
}

export const api = {
  logsInfo: (signal?: AbortSignal) => get<LogsInfo>('/api/logs', {}, signal),
  logsSettings: (patch: Partial<LogsInfo['config']>) => send<LogsInfo>('PUT', '/api/logs/settings', patch),
  logsClear: () => send<{ deleted: number }>('DELETE', '/api/logs'),
  symbols: (exchange: ExchangeId, signal?: AbortSignal) =>
    get<SymbolInfo[]>(`/api/${exchange}/symbols`, { limit: 5000 }, signal),

  candles: (exchange: ExchangeId, symbol: string, interval: SourceInterval, limit: number, end?: number, signal?: AbortSignal) =>
    get<Candle[]>(`/api/${exchange}/candles`, { symbol, interval, limit, end }, signal),

  candlesCached: (exchange: ExchangeId, symbol: string, interval: SourceInterval, limit: number, signal?: AbortSignal) =>
    get<CachedCandles>(`/api/${exchange}/candles/cached`, { symbol, interval, limit }, signal),

  connections: (signal?: AbortSignal) => get<{ time: number; providers: ConnectionInfo[] }>('/api/connections', {}, signal),

  providers: (signal?: AbortSignal) => get<ProviderInfo[]>('/api/providers', {}, signal),
  providerSave: (id: string, values: Record<string, string>) => send<ProviderInfo[]>('PUT', `/api/providers/${id}`, { values }),
  providerClear: (id: string) => send<ProviderInfo[]>('DELETE', `/api/providers/${id}`),
  providerTest: (id: string) => send<ProviderTest>('POST', `/api/providers/${id}/test`),
  fxStatus: (source: 'fx' | 'fxcm' | 'dukascopy' | 'pyth', signal?: AbortSignal) => get<FxStatus & Partial<PythExtra>>(`/api/${source}/status`, {}, signal),

  tickers: (exchange: ExchangeId, symbols: string[], signal?: AbortSignal) =>
    get<TickersResult>(`/api/${exchange}/tickers`, { symbols: symbols.join(',') }, signal),
}
