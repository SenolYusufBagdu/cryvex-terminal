// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useState } from 'react'
import { alertsApi } from '../alerts/alertsApi.ts'
import type { TelegramChat, TelegramStatus } from '../alerts/types.ts'

export function TelegramDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [st, setSt] = useState<TelegramStatus | null>(null)
  const [chat, setChat] = useState('')
  const [token, setToken] = useState('')
  const [found, setFound] = useState<TelegramChat[] | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const s = await alertsApi.telegramStatus()
      setSt(s)
      setChat(s.chat_id ?? '')
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) })
    }
  }, [])
  useEffect(() => { if (open) { setMsg(null); setFound(null); setToken(''); void load() } }, [open, load])
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
  if (!open) return null

  const run = async (fn: () => Promise<string>) => {
    setBusy(true)
    setMsg(null)
    try { setMsg({ ok: true, text: await fn() }) } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }) }
    setBusy(false)
  }
  const btn = 'h-8 rounded border border-bgd-border px-3 text-xs text-bgd-text hover:border-bgd-accent disabled:opacity-50'

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 py-10" onMouseDown={onClose}>
      <div role="dialog" aria-label="Telegram ayarları" className="w-[500px] max-w-[95vw] rounded border border-bgd-border bg-bgd-panel shadow-xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="border-b border-bgd-border px-4 py-2.5 text-sm font-semibold text-bgd-text">Telegram bildirimi</div>
        <div className="space-y-3 p-4 text-xs text-bgd-text">
          <div className="space-y-1">
            <div>Bot token: {st ? (st.token_configured ? <span className="text-bgd-up">{st.token_source === 'env' ? 'ayarlı (.env)' : 'ayarlı (bu bilgisayarda saklı, gizli)'}</span> : <span className="text-bgd-down">ayarlı değil</span>) : '…'}</div>
            {st?.bot && <div>Bot: <span className="font-mono">@{st.bot.username}</span> ({st.bot.name})</div>}
            {st?.error && <div className="text-bgd-down">Telegram hatası: {st.error}</div>}
            <div>Chat ID: <span className="font-mono">{st?.chat_id ?? '—'}</span> {st?.chat_id_source && <span className="text-bgd-muted">({st.chat_id_source === 'env' ? '.env' : 'uygulama ayarı'})</span>}</div>
          </div>
          <div className="space-y-1.5 rounded border border-bgd-border p-2">
            <label className="block text-bgd-muted" htmlFor="tg-token">Bot token {st?.token_configured ? '(değiştirmek için yenisini girin)' : ''}</label>
            <div className="flex gap-2">
              <input id="tg-token" type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)}
                placeholder={st?.token_configured ? '•••••• kayıtlı' : '123456789:AA… (BotFather\'dan)'}
                className="h-8 flex-1 rounded border border-bgd-border bg-bgd-raised px-2 font-mono text-sm outline-none focus:border-bgd-accent" />
              <button className={btn} disabled={busy || !token.trim()} onClick={() => void run(async () => {
                const r = await alertsApi.telegramSetToken(token.trim()); setToken(''); await load(); return `Token doğrulandı ve kaydedildi: @${r.bot.username ?? '?'}` })}>Kaydet</button>
              {st?.token_source === 'ayarlar' && <button className={btn} disabled={busy} onClick={() => void run(async () => { await alertsApi.telegramDeleteToken(); await load(); return 'Kayıtlı token silindi' })}>Sil</button>}
            </div>
            <p className="text-[12px] leading-snug text-bgd-muted">
              Telegram'da @BotFather ile bir bot oluşturup token'ı buraya yapıştırın; .env dosyasına gerek yok. Token Telegram'a doğrulatılır, yalnızca bu bilgisayarda
              ({st?.secret_storage === 'keyring' ? 'işletim sistemi anahtar zinciri' : 'yalnızca sizin okuyabildiğiniz yerel dosya'}) saklanır, ekranda geri gösterilmez, loglara ve GitHub'a gitmez.
            </p>
          </div>
          <div>
            <label className="mb-1 block text-bgd-muted" htmlFor="tg-chat">Chat ID</label>
            <div className="flex gap-2">
              <input id="tg-chat" value={chat} onChange={(e) => setChat(e.target.value)} placeholder="örn. 123456789 veya -100123… veya @kanal"
                className="h-8 flex-1 rounded border border-bgd-border bg-bgd-raised px-2 font-mono text-sm outline-none focus:border-bgd-accent" />
              <button className={btn} disabled={busy} onClick={() => void run(async () => { await alertsApi.telegramSetChat(chat.trim() || null); await load(); return 'Chat ID kaydedildi' })}>Kaydet</button>
            </div>
            <p className="mt-1 text-[12px] text-bgd-muted">Kaydedilen değer .env'deki TELEGRAM_CHAT_ID'nin önüne geçer. Boş kaydederseniz .env değeri kullanılır.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className={btn} disabled={busy || !st?.token_configured} onClick={() => void run(async () => { setFound(await alertsApi.telegramDiscover()); return 'Sohbetler alındı (önce bota bir mesaj yazmış olmalısınız)' })}>Chat ID bul</button>
            <button className={btn} disabled={busy || !st?.token_configured || !st?.chat_id} onClick={() => void run(async () => { await alertsApi.telegramTest(); return 'Test mesajı gönderildi' })}>Test mesajı gönder</button>
          </div>
          {found && (
            <div className="rounded border border-bgd-border">
              {found.length === 0 && <p className="p-2 text-bgd-muted">Bota yazılmış mesaj bulunamadı. Telegram'da botunuza "merhaba" yazıp tekrar deneyin.</p>}
              {found.map((c) => (
                <button key={c.id} onClick={() => setChat(c.id)} className="flex w-full justify-between px-2 py-1.5 text-left hover:bg-bgd-raised">
                  <span>{c.title || '(adsız)'} <span className="text-bgd-muted">{c.type}</span></span><span className="font-mono">{c.id}</span>
                </button>
              ))}
            </div>
          )}
          {msg && <p role="status" className={`rounded border px-2 py-1.5 ${msg.ok ? 'border-bgd-up text-bgd-up' : 'border-bgd-down text-bgd-down'}`}>{msg.text}</p>}
        </div>
        <div className="flex justify-end border-t border-bgd-border px-4 py-2.5"><button onClick={onClose} className={btn}>Kapat</button></div>
      </div>
    </div>
  )
}
