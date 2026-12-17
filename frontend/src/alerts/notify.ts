// SPDX-License-Identifier: Apache-2.0
// Bildirim tercihleri (bu bilgisayarda) + sesli bildirim (Web Audio ile üretilir; harici ses dosyası/ağ gerekmez).
export type SoundId = 'beep' | 'chime' | 'bell' | 'siren'
export const SOUNDS: { id: SoundId; label: string }[] = [
  { id: 'beep', label: 'Bip' }, { id: 'chime', label: 'Çan (yumuşak)' }, { id: 'bell', label: 'Zil' }, { id: 'siren', label: 'Siren (dikkat çekici)' },
]
export interface NotifyPrefs { desktop: boolean; sound: boolean; soundId: SoundId; volume: number }
export const NOTIFY_KEY = 'bgd.notify.v1'
export const DEFAULT_NOTIFY: NotifyPrefs = { desktop: true, sound: true, soundId: 'chime', volume: 0.6 }
interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void }
const defSt = (): StorageLike | null => { try { return typeof localStorage !== 'undefined' ? localStorage : null } catch { return null } }

export function sanitizeNotify(raw: unknown): NotifyPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const vol = typeof r.volume === 'number' && Number.isFinite(r.volume) ? Math.min(1, Math.max(0, r.volume)) : DEFAULT_NOTIFY.volume
  return {
    desktop: typeof r.desktop === 'boolean' ? r.desktop : DEFAULT_NOTIFY.desktop,
    sound: typeof r.sound === 'boolean' ? r.sound : DEFAULT_NOTIFY.sound,
    soundId: SOUNDS.some((s) => s.id === r.soundId) ? (r.soundId as SoundId) : DEFAULT_NOTIFY.soundId,
    volume: vol,
  }
}
export function loadNotify(st: StorageLike | null = defSt()): NotifyPrefs {
  try { return sanitizeNotify(JSON.parse(st?.getItem(NOTIFY_KEY) ?? 'null')) } catch { return { ...DEFAULT_NOTIFY } }
}
export function saveNotify(p: NotifyPrefs, st: StorageLike | null = defSt()): void {
  try { st?.setItem(NOTIFY_KEY, JSON.stringify(sanitizeNotify(p))) } catch { /* depolama yok/dolu: bu oturumda varsayılan */ }
}

export interface Tone { freq: number; start: number; dur: number; type: 'sine' | 'square' | 'triangle' | 'sawtooth' }
/** Saf ses planı (test edilebilir): hangi frekans ne zaman ne kadar çalar. */
export function soundPlan(id: SoundId): Tone[] {
  switch (id) {
    case 'beep': return [{ freq: 880, start: 0, dur: 0.18, type: 'sine' }, { freq: 880, start: 0.26, dur: 0.18, type: 'sine' }]
    case 'chime': return [{ freq: 784, start: 0, dur: 0.35, type: 'sine' }, { freq: 1047, start: 0.18, dur: 0.5, type: 'sine' }]
    case 'bell': return [{ freq: 1319, start: 0, dur: 0.9, type: 'triangle' }, { freq: 1976, start: 0, dur: 0.6, type: 'sine' }]
    case 'siren': return [0, 1, 2, 3].map((i) => ({ freq: i % 2 ? 660 : 990, start: i * 0.25, dur: 0.24, type: 'square' as const }))
  }
}
interface CtxLike {
  currentTime: number; state?: string; destination: unknown; resume?: () => Promise<void>
  createOscillator(): { type: string; frequency: { value: number }; connect(n: unknown): void; start(t: number): void; stop(t: number): void }
  createGain(): { gain: { value: number; setValueAtTime(v: number, t: number): void; exponentialRampToValueAtTime(v: number, t: number): void }; connect(n: unknown): void }
}
let shared: CtxLike | null = null
/** Sesi çalar; desteklenmiyorsa false döner (çağıran bunu kullanıcıya gösterebilir). */
export function playSound(id: SoundId, volume: number, ctxFactory?: () => CtxLike): boolean {
  try {
    const v = Math.min(1, Math.max(0, volume))
    if (v === 0) return true
    if (!shared || ctxFactory) {
      const w = globalThis as unknown as { AudioContext?: new () => CtxLike; webkitAudioContext?: new () => CtxLike }
      const C = w.AudioContext ?? w.webkitAudioContext
      if (!ctxFactory && !C) return false
      const c = ctxFactory ? ctxFactory() : new C!()
      if (ctxFactory) return schedule(c, id, v)
      shared = c
    }
    if (shared.state === 'suspended') void shared.resume?.()
    return schedule(shared, id, v)
  } catch { return false }
}
function schedule(c: CtxLike, id: SoundId, v: number): boolean {
  const t0 = c.currentTime
  for (const t of soundPlan(id)) {
    const o = c.createOscillator(); const g = c.createGain()
    o.type = t.type; o.frequency.value = t.freq
    g.gain.value = 0.0001
    g.gain.setValueAtTime(0.0001, t0 + t.start)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v * 0.35), t0 + t.start + 0.02)   // tıklama sesi olmasın
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + t.start + t.dur)
    o.connect(g); g.connect(c.destination)
    o.start(t0 + t.start); o.stop(t0 + t.start + t.dur + 0.02)
  }
  return true
}
