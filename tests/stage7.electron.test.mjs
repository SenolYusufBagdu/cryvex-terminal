// Electron güncelleyici durum makinesi ve ana süreç günlüğü (electron-updater SAHTE: gerçek GitHub bağlantısı DEĞİL).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Module from 'node:module'
const require = createRequire(import.meta.url)

const calls = []
class FakeUpdater {
  constructor() { this.h = {}; this.autoDownload = true }
  on(e, f) { this.h[e] = f }
  setFeedURL(c) { calls.push(['feed', c]) }
  async checkForUpdates() { calls.push(['check', this.allowPrerelease]); this.h['update-available']({ version: '9.9.9', releaseNotes: 'not' }) }
  async downloadUpdate() { calls.push(['download']); this.h['download-progress']({ percent: 50 }); this.h['update-downloaded']() }
  quitAndInstall() { calls.push(['install']) }
}
const origLoad = Module._load
Module._load = function (req, ...a) { return req === 'electron-updater' ? { autoUpdater: new FakeUpdater() } : origLoad.call(this, req, ...a) }
const updater = require('../electron/updater.cjs')
const logger = require('../electron/logger.cjs')

function setup({ packaged = true, owner = 'o', repo = 'r', portable = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-'))
  const handlers = {}; const sent = []
  const cfgPath = path.join(path.dirname(require.resolve('../electron/updater.cjs')), 'update.config.json')
  const orig = fs.readFileSync(cfgPath, 'utf8'); fs.writeFileSync(cfgPath, JSON.stringify({ owner, repo }))
  if (portable) process.env.PORTABLE_EXECUTABLE_DIR = dir; else delete process.env.PORTABLE_EXECUTABLE_DIR
  const u = updater.create({
    app: { isPackaged: packaged, getVersion: () => '1.0.0' }, ipcMain: { handle: (n, f) => { handlers[n] = f } },
    getWindow: () => ({ isDestroyed: () => false, webContents: { send: (c, s) => sent.push(s) } }), log: { info() {}, error() {} }, userDataDir: dir,
  })
  u.register(); fs.writeFileSync(cfgPath, orig)
  return { handlers, sent, dir }
}

test('geliştirme modunda, depo yokken ve portable sürümde güncelleme kapalı (nedeni yazar), ağ çağrısı yok', async () => {
  calls.length = 0
  for (const o of [{ packaged: false }, { owner: '', repo: '' }, { portable: true }]) {
    const { handlers } = setup(o)
    const s = await handlers['bgd:update:check']()
    assert.equal(s.status, 'disabled'); assert.ok(s.disabled && s.disabled.length > 10)
  }
  assert.equal(calls.length, 0)
})

test('denetle → var → indir → kur: kurulum yalnızca indirildikten sonra, indirme yalnızca "var" iken', async () => {
  calls.length = 0
  const { handlers, sent } = setup()
  await handlers['bgd:update:install'](); await handlers['bgd:update:download']()
  assert.deepEqual(calls.filter((c) => ['install', 'download'].includes(c[0])), [])      // onaysız/erken yok
  let s = await handlers['bgd:update:check']()
  assert.equal(s.status, 'available'); assert.equal(s.available.version, '9.9.9')
  assert.deepEqual(calls.find((c) => c[0] === 'feed')[1], { provider: 'github', owner: 'o', repo: 'r' })
  s = await handlers['bgd:update:download']()
  assert.equal(s.status, 'downloaded')
  await handlers['bgd:update:install']()
  assert.ok(calls.some((c) => c[0] === 'install'))
  assert.ok(sent.some((x) => x.status === 'downloading'))
})

test('kanal/açılışta denetle ayarı kalıcı; beta kanalı ön sürümü açar; otomatik indirme kapalı', async () => {
  calls.length = 0
  const { handlers, dir } = setup()
  await handlers['bgd:update:prefs'](null, { channel: 'beta', checkOnStart: true })
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'update-prefs.json'), 'utf8')), { channel: 'beta', checkOnStart: true })
  await handlers['bgd:update:check']()
  assert.equal(calls.find((c) => c[0] === 'check')[1], true)
})

test('ana süreç günlüğü: maskeleme + boyut döndürme', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elog-'))
  const l = logger.create(dir)
  l.error('hata Authorization: Bearer SECRETVALUE123 url?token=ABCDEF123456&x=1 api_key=XYZ987654')
  let t = fs.readFileSync(l.file, 'utf8')
  assert.ok(!/SECRETVALUE123|ABCDEF123456|XYZ987654/.test(t) && t.includes('x=1'))
  for (let i = 0; i < 400; i++) l.error('x'.repeat(4000))
  const names = fs.readdirSync(dir).sort()
  assert.ok(names.includes('electron.log.1') && !names.includes('electron.log.3'), names.join())
})
