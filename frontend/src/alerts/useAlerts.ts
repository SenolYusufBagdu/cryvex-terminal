// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useRef, useState } from 'react'
import { marketSocket } from '../services/marketSocket.ts'
import { alertsApi } from './alertsApi.ts'
import type { AlertDto, AlertInput, HistoryDto } from './types.ts'
import { loadNotify, playSound } from './notify.ts'

export interface Toast {
  id: number
  title: string
  body: string
  late: boolean
}

const POLL_MS = 15_000
const TOAST_MS = 15_000

export function describeEntry(e: HistoryDto): { title: string; body: string } {
  return {
    title: `${e.alert_name || 'Alarm'} · ${e.symbol} ${e.timeframe}`,
    body: `${e.condition_text} — fiyat ${e.price}`,
  }
}

/** Tarayıcı/Electron masaüstü bildirimi. İzin yoksa sessizce atlanmaz: çağıran toast ile yine bilgilendirir. */
export function showDesktopNotification(title: string, body: string): boolean {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false
    new Notification(title, { body, tag: `bgd-${title}-${body}` })
    return true
  } catch {
    return false
  }
}

export async function ensureNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof Notification === 'undefined') return 'unsupported'
  if (Notification.permission === 'default') {
    try {
      return await Notification.requestPermission()
    } catch {
      return Notification.permission
    }
  }
  return Notification.permission
}

export interface AlertsState {
  alerts: AlertDto[]
  history: HistoryDto[]
  error: string | null
  loaded: boolean
  toasts: Toast[]
  dismissToast: (id: number) => void
  refresh: () => Promise<void>
  create: (a: AlertInput) => Promise<AlertDto>
  update: (id: string, a: AlertInput) => Promise<AlertDto>
  setActive: (id: string, active: boolean) => Promise<void>
  remove: (id: string) => Promise<void>
  clearHistory: () => Promise<void>
}

export function useAlerts(): AlertsState {
  const [alerts, setAlerts] = useState<AlertDto[]>([])
  const [history, setHistory] = useState<HistoryDto[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [toasts, setToasts] = useState<Toast[]>([])
  const toastId = useRef(0)

  const refresh = useCallback(async () => {
    try {
      const [a, h] = await Promise.all([alertsApi.list(), alertsApi.history()])
      setAlerts(a)
      setHistory(h)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoaded(true)
    }
  }, [])

  const refreshAlerts = useCallback(async () => {
    try {
      setAlerts(await alertsApi.list())
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  useEffect(() => {
    void refresh()
    const t = window.setInterval(() => void refreshAlerts(), POLL_MS)
    const off = marketSocket().on((m) => {
      if (m.type === 'alert') {
        setHistory((h) => (h.some((x) => x.id === m.entry.id) ? h : [m.entry, ...h].slice(0, 1000)))
        void refreshAlerts()
        const { title, body } = describeEntry(m.entry)
        // Hem alarmın hem de genel (Bildirim ayarları) tercihi açıksa bildirilir.
        const prefs = loadNotify()
        if (m.notify_desktop && prefs.desktop) showDesktopNotification(title, body)
        if ((m.notify_sound ?? true) && prefs.sound) playSound(prefs.soundId, prefs.volume)
        const id = ++toastId.current
        setToasts((ts) => [...ts, { id, title, body, late: m.late }].slice(-5))
        window.setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), TOAST_MS)
      } else if (m.type === 'alert_delivery') {
        setHistory((h) => h.map((x) => (x.id === m.id ? { ...x, telegram: m.telegram, telegram_error: m.error } : x)))
      } else if (m.type === 'resync') {
        void refresh()
      }
    })
    return () => {
      window.clearInterval(t)
      off()
    }
  }, [refresh, refreshAlerts])

  const create = useCallback(async (a: AlertInput) => {
    const r = await alertsApi.create(a)
    await refresh()
    return r
  }, [refresh])
  const update = useCallback(async (id: string, a: AlertInput) => {
    const r = await alertsApi.update(id, a)
    await refresh()
    return r
  }, [refresh])
  const setActive = useCallback(async (id: string, active: boolean) => {
    await alertsApi.setActive(id, active)
    await refresh()
  }, [refresh])
  const remove = useCallback(async (id: string) => {
    await alertsApi.remove(id)
    await refresh()
  }, [refresh])
  const clearHistory = useCallback(async () => {
    await alertsApi.clearHistory()
    setHistory([])
  }, [])
  const dismissToast = useCallback((id: number) => setToasts((ts) => ts.filter((x) => x.id !== id)), [])

  return { alerts, history, error, loaded, toasts, dismissToast, refresh, create, update, setActive, remove, clearHistory }
}
