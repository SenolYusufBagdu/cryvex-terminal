// SPDX-License-Identifier: Apache-2.0
// Electron ana süreç günlüğü: YALNIZCA yerel dosya (userData/logs/electron.log), boyut sınırlı döndürme, gizli değer maskeleme.
// Hiçbir yere gönderilmez; kullanıcı Ayarlar → Günlükler'den dışa aktarır.
const fs = require('fs')
const path = require('path')

const MAX_BYTES = 1024 * 1024
const KEEP = 2
const PATTERNS = [
  [/(authorization\s*[:=]\s*bearer\s+)[^\s"',;]+/gi, '$1***'],
  [/\b(api[_-]?key|apikey|access[_-]?token|token|secret|password|passwd)("?\s*[:=]\s*"?)[^\s"',;&]{4,}/gi, '$1$2***'],
  [/([?&](?:key|token|apikey|api_key|access_token)=)[^&\s]+/gi, '$1***'],
]

function scrub(text) {
  let t = String(text)
  for (const [rx, rep] of PATTERNS) t = t.replace(rx, rep)
  return t
}

function create(dir) {
  const file = path.join(dir, 'electron.log')
  try { fs.mkdirSync(dir, { recursive: true }) } catch { /* yazılamıyorsa günlük sessizce kapalı */ }
  function rotate() {
    try {
      if (fs.statSync(file).size < MAX_BYTES) return
      for (let i = KEEP; i >= 1; i--) {
        const from = i === 1 ? file : `${file}.${i - 1}`
        if (fs.existsSync(from)) fs.renameSync(from, `${file}.${i}`)
      }
    } catch { /* dosya yok */ }
  }
  function write(level, msg) {
    try {
      rotate()
      fs.appendFileSync(file, `${new Date().toISOString().slice(0, 19)}Z ${level} electron: ${scrub(msg)}\n`, 'utf8')
    } catch { /* günlük hatası uygulamayı etkilemez */ }
  }
  return { file, write, info: (m) => write('INFO', m), error: (m) => write('ERROR', m) }
}

module.exports = { create, scrub }
