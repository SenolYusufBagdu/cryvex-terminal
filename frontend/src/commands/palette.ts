// SPDX-License-Identifier: Apache-2.0
// Komut paleti: komut modeli, Türkçe duyarlı arama/sıralama (saf mantık).
export interface Command {
  id: string
  group: string
  title: string
  /** Aramada ek eşleşen sözcükler (ör. "tf zaman"). */
  keywords?: string
  /** Sağda gösterilen ipucu (ör. kısayol). */
  hint?: string
  run: () => void
}

export const GROUP_ORDER = ['Sembol', 'Zaman dilimi', 'Grafik düzeni', 'Çizim aracı', 'Gösterge', 'Çalışma alanı', 'Panel', 'Alarm', 'Uygulama'] as const

export const norm = (s: string): string => s.toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i')

/** Puan (büyük = iyi); eşleşme yoksa null. Başlık tam/ön ek > sözcük başı > içerir > anahtar sözcük > harf dizisi. */
export function score(cmd: Command, query: string): number | null {
  const q = norm(query.trim())
  if (!q) return 0
  const t = norm(cmd.title)
  if (t === q) return 1000
  if (t.startsWith(q)) return 900 - t.length * 0.1
  const words = t.split(/[\s:·/()-]+/)
  if (words.some((w) => w.startsWith(q))) return 800 - t.length * 0.1
  const i = t.indexOf(q)
  if (i >= 0) return 700 - i - t.length * 0.1
  // çok sözcüklü sorgu: her sözcük başlıkta ya da anahtar sözcüklerde geçmeli
  const hay = `${t} ${norm(cmd.keywords ?? '')} ${norm(cmd.group)}`
  const parts = q.split(/\s+/).filter(Boolean)
  if (parts.length > 1 && parts.every((p) => hay.includes(p))) return 600 - t.length * 0.1
  if (norm(cmd.keywords ?? '').includes(q) || norm(cmd.group).includes(q)) return 500 - t.length * 0.1
  // harf dizisi (ör. "bb" → Bollinger Bands)
  let k = 0
  for (const ch of t) if (ch === q[k]) k++
  if (k === q.length && q.length >= 2) return 300 - t.length * 0.1
  return null
}

/** Sorgu boşsa gruplara göre sıralı tüm komutlar; doluysa puana göre azalan (eşitlikte grup sırası, sonra başlık). */
export function rankCommands(cmds: readonly Command[], query: string, limit = 60): Command[] {
  const gi = (g: string) => { const i = (GROUP_ORDER as readonly string[]).indexOf(g); return i < 0 ? 99 : i }
  const scored = cmds.flatMap((c) => { const s = score(c, query); return s === null ? [] : [{ c, s }] })
  scored.sort((a, b) => b.s - a.s || gi(a.c.group) - gi(b.c.group) || a.c.title.localeCompare(b.c.title, 'tr'))
  return scored.slice(0, limit).map((x) => x.c)
}

export interface SymbolLike { symbol: string; base: string; quote?: string }
/** Sorguya uyan semboller (ön ek önce); sorgu boşsa boş döner (liste binlerce olabilir). */
export function symbolMatches<T extends SymbolLike>(list: readonly T[], query: string, limit = 25): T[] {
  const q = query.trim().toUpperCase()
  if (!q) return []
  const pre: T[] = [], inc: T[] = []
  for (const s of list) {
    if (s.symbol.startsWith(q) || s.base.startsWith(q)) pre.push(s)
    else if (s.symbol.includes(q) || s.base.includes(q)) inc.push(s)
    if (pre.length >= limit) break
  }
  return [...pre, ...inc].slice(0, limit)
}

/** Ok tuşu gezinmesi: [0,n) içinde döner; n=0 → -1. */
export function moveIndex(cur: number, delta: number, n: number): number {
  if (n <= 0) return -1
  return ((cur + delta) % n + n) % n
}
