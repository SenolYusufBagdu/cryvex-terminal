// SPDX-License-Identifier: Apache-2.0
import { getJson, send } from '../services/api.ts'
import type { AlertDto, AlertInput, HistoryDto, TelegramChat, TelegramStatus } from './types.ts'


export const alertsApi = {
  list: (signal?: AbortSignal) => getJson<AlertDto[]>('/api/alerts', {}, signal),
  history: (limit = 1000, signal?: AbortSignal) => getJson<HistoryDto[]>('/api/alerts/history', { limit }, signal),
  create: (a: AlertInput) => send<AlertDto>('POST', '/api/alerts', a),
  update: (id: string, a: AlertInput) => send<AlertDto>('PUT', `/api/alerts/${id}`, a),
  setActive: (id: string, active: boolean) => send<AlertDto>('POST', `/api/alerts/${id}/active`, { active }),
  remove: (id: string) => send<{ deleted: boolean }>('DELETE', `/api/alerts/${id}`),
  clearHistory: () => send<{ deleted: number }>('DELETE', '/api/alerts/history'),
  telegramStatus: () => getJson<TelegramStatus>('/api/telegram/status', {}),
  telegramSetToken: (token: string) => send<{ saved: boolean; bot: { username: string | null; name: string | null } }>('PUT', '/api/telegram/token', { token }),
  telegramDeleteToken: () => send<{ deleted: boolean }>('DELETE', '/api/telegram/token'),
  telegramTest: () => send<{ status: string }>('POST', '/api/telegram/test'),
  telegramSetChat: (chat_id: string | null) => send<{ chat_id: string | null }>('PUT', '/api/telegram/chat-id', { chat_id }),
  telegramDiscover: () => getJson<TelegramChat[]>('/api/telegram/discover', {}),
}
