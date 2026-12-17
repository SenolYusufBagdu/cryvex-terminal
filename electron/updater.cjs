// SPDX-License-Identifier: Apache-2.0
// Otomatik güncelleme (electron-updater + GitHub Releases). Telemetri YOK: tek ağ isteği, kullanıcı denetlediğinde (veya açıkça açtığı
// "açılışta denetle" ayarıyla) GitHub'da sürüm bilgisini sormaktır. İndirme/kurulum HER ZAMAN kullanıcı onayıyla olur.
// Depo bilgisi electron/update.config.json içindedir (owner/repo). Boşsa güncelleme KAPALIDIR ve nedeni arayüzde yazar.
const fs = require('fs')
const path = require('path')

function readConfig() {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'update.config.json'), 'utf8')) } catch { return {} }
}

function create({ app, ipcMain, getWindow, log, userDataDir }) {
  const prefsFile = path.join(userDataDir, 'update-prefs.json')
  const cfg = readConfig()
  const state = { status: 'idle', version: app.getVersion(), available: null, progress: 0, error: null, checkedAt: null }
  let autoUpdater = null

  const loadPrefs = () => { try { return { channel: 'stable', checkOnStart: false, ...JSON.parse(fs.readFileSync(prefsFile, 'utf8')) } } catch { return { channel: 'stable', checkOnStart: false } } }
  const savePrefs = (p) => { try { fs.writeFileSync(prefsFile, JSON.stringify(p), 'utf8') } catch (e) { log.error('güncelleme ayarı yazılamadı: ' + e.message) } }
  let prefs = loadPrefs()

  const disabledReason = () => {
    if (process.env.PORTABLE_EXECUTABLE_DIR) return 'Portable sürümde otomatik güncelleme yoktur; yeni sürümü GitHub Releases sayfasından elle indirin.'
    if (!app.isPackaged) return 'Geliştirme modunda güncelleme kapalıdır (yalnızca kurulu/portable sürümde çalışır).'
    if (!cfg.owner || !cfg.repo) return 'Güncelleme deposu ayarlanmadı (electron/update.config.json: owner ve repo).'
    return null
  }
  const emit = () => { const w = getWindow(); if (w && !w.isDestroyed()) w.webContents.send('bgd:update', publicState()) }
  const publicState = () => ({ ...state, prefs, disabled: disabledReason(), repo: cfg.owner && cfg.repo ? `${cfg.owner}/${cfg.repo}` : null })
  const set = (patch) => { Object.assign(state, patch); emit() }

  function init() {
    if (disabledReason()) return null
    if (autoUpdater) return autoUpdater
    ;({ autoUpdater } = require('electron-updater'))
    autoUpdater.autoDownload = false           // indirme kullanıcı onayıyla
    autoUpdater.autoInstallOnAppQuit = false   // kurulum kullanıcı onayıyla
    autoUpdater.allowPrerelease = prefs.channel === 'beta'
    autoUpdater.logger = { info: (m) => log.info('updater: ' + m), warn: (m) => log.info('updater: ' + m), error: (m) => log.error('updater: ' + m), debug: () => {} }
    autoUpdater.setFeedURL({ provider: 'github', owner: cfg.owner, repo: cfg.repo })
    autoUpdater.on('update-available', (i) => set({ status: 'available', available: { version: i.version, notes: typeof i.releaseNotes === 'string' ? i.releaseNotes.slice(0, 2000) : null }, error: null }))
    autoUpdater.on('update-not-available', () => set({ status: 'current', available: null, error: null }))
    autoUpdater.on('download-progress', (p) => set({ status: 'downloading', progress: Math.round(p.percent) }))
    autoUpdater.on('update-downloaded', () => set({ status: 'downloaded', progress: 100 }))
    autoUpdater.on('error', (e) => { log.error('güncelleme hatası: ' + (e && e.message)); set({ status: 'error', error: String((e && e.message) || e).slice(0, 300) }) })
    return autoUpdater
  }

  async function check() {
    const u = init()
    if (!u) return set({ status: 'disabled' })
    set({ status: 'checking', error: null, checkedAt: Date.now() })
    try { u.allowPrerelease = prefs.channel === 'beta'; await u.checkForUpdates() } catch (e) { log.error('denetim hatası: ' + e.message); set({ status: 'error', error: String(e.message).slice(0, 300) }) }
  }

  function register() {
    ipcMain.handle('bgd:update:state', () => publicState())
    ipcMain.handle('bgd:update:check', async () => { await check(); return publicState() })
    ipcMain.handle('bgd:update:download', async () => {
      const u = init()
      if (u && state.status === 'available') { set({ status: 'downloading', progress: 0 }); try { await u.downloadUpdate() } catch (e) { set({ status: 'error', error: String(e.message).slice(0, 300) }) } }
      return publicState()
    })
    ipcMain.handle('bgd:update:install', () => { if (autoUpdater && state.status === 'downloaded') { log.info('güncelleme kuruluyor'); autoUpdater.quitAndInstall() } })
    ipcMain.handle('bgd:update:prefs', (_e, p) => {
      const next = { channel: p && p.channel === 'beta' ? 'beta' : 'stable', checkOnStart: !!(p && p.checkOnStart) }
      prefs = next; savePrefs(next); emit(); return publicState()
    })
    if (prefs.checkOnStart && !disabledReason()) setTimeout(() => void check(), 8000)
  }

  return { register, check, state: publicState }
}

module.exports = { create }
