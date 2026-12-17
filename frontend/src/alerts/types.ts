// SPDX-License-Identifier: Apache-2.0
// Alarm sistemi arayüz tipleri (backend: backend/app/alerts/models.py).
import type { ExchangeId } from '../services/types.ts'

export type Repeat = 'once' | 'continuous'
export type AlertStatus = 'loading' | 'ok' | 'waiting_data' | 'error' | 'paused' | 'unknown'
export type DeliveryStatus = 'sent' | 'failed' | 'disabled' | 'unconfigured'

export interface AlertInput {
  name: string
  exchange: ExchangeId
  symbol: string
  timeframe: string
  condition: string
  params: Record<string, number | string>
  repeat: Repeat
  cooldown_sec: number
  notify_telegram: boolean
  notify_desktop: boolean
  notify_sound: boolean
  /** tick: anlık fiyat; bar_close: kapanmış mumun kapanış fiyatı (yalnızca fiyat seviyesi koşulları) */
  trigger_on: 'tick' | 'bar_close'
  active: boolean
  note: string
}

export interface AlertDto extends AlertInput {
  id: string
  created_at: number
  updated_at: number
  last_triggered_at: number | null
  trigger_count: number
  description: string
  runtime: { status: AlertStatus; message: string; last_price: number | null; bars: number; last_tick?: number | null }
}

export interface HistoryDto {
  id: number
  alert_id: string
  alert_name: string
  exchange: ExchangeId
  symbol: string
  timeframe: string
  condition_text: string
  price: number
  /** epoch ms (UTC) */
  triggered_at: number
  trigger_key: string
  telegram: DeliveryStatus
  telegram_error: string | null
  message: string
  /** koşulun seviyesi (varsa); `price` tetiklenme anındaki gerçekleşen fiyattır */
  trigger_level: number | null
  condition_type: string
  repeat: Repeat
  trigger_on: 'tick' | 'bar_close'
  notify_desktop: boolean
  notify_sound: boolean
}

export interface TelegramStatus {
  token_configured: boolean
  token_source: 'ayarlar' | 'env' | null
  secret_storage: 'keyring' | 'file'
  chat_id: string | null
  chat_id_source: 'ayarlar' | 'env' | null
  bot: { username: string | null; name: string | null } | null
  error: string | null
}

export interface TelegramChat {
  id: string
  type: string | null
  title: string
}
