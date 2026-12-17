// SPDX-License-Identifier: Apache-2.0
// CRYVEX TERMINAL - Electron ana süreç
const { app, BrowserWindow, Menu, dialog, ipcMain, session, shell, nativeImage } = require('electron')
const path = require('path')
const fs = require('fs')
const http = require('http')
const { spawn } = require('child_process')
const logger = require('./logger.cjs')
const updaterMod = require('./updater.cjs')

const isDev = process.env.BGD_DEV === '1'
const DEV_URL = 'http://127.0.0.1:5173'
// Windows görev çubuğu: kendi AppUserModelID'miz olmazsa pencere Electron'un varsayılan simgesiyle gruplanır.
if (process.platform === 'win32') app.setAppUserModelId('com.cryvex.terminal')
const APP_ICON = path.join(__dirname, process.platform === 'win32' ? 'icon.ico' : 'icon.png')

// Üretimde sıkı Content-Security-Policy; geliştirmede Vite HMR için uygulanmaz.
const PROD_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:* https://api.exchange.coinbase.com wss://ws-feed.exchange.coinbase.com https://api.binance.com wss://stream.binance.com:9443",
].join('; ')

// ---- Backend (yerel FastAPI) yaşam döngüsü: uygulama kendisi başlatır/kapatır. Zaten çalışıyorsa (elle başlatılmış) dokunulmaz. ----
const BACKEND_PORT = 8000
let backendProc = null
function backendUp() {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: BACKEND_PORT, path: '/api/health', timeout: 1500 }, (res) => { res.resume(); resolve(res.statusCode === 200) })
    req.on('error', () => resolve(false))
    req.on('timeout', () => { req.destroy(); resolve(false) })
  })
}
function backendCommand() {
  const win = process.platform === 'win32'
  if (app.isPackaged) return { cmd: path.join(process.resourcesPath, 'backend', win ? 'bgd-backend.exe' : 'bgd-backend'), args: [], cwd: process.resourcesPath }
  const root = path.join(__dirname, '..', 'backend')
  const venvPy = path.join(root, '.venv', win ? path.join('Scripts', 'python.exe') : path.join('bin', 'python'))
  return { cmd: fs.existsSync(venvPy) ? venvPy : (win ? 'python' : 'python3'), args: [path.join(root, 'run.py')], cwd: root }
}
async function startBackend() {
  if (await backendUp()) return // harici/elle başlatılmış backend kullanılır
  const { cmd, args, cwd } = backendCommand()
  const env = { ...process.env }
  // Paketli sürümde veri (alarmlar, sağlayıcı anahtarları) kullanıcı profilinde saklanır; kaynak klasörde değil.
  if (app.isPackaged && !env.BGD_DATA_DIR) env.BGD_DATA_DIR = path.join(app.getPath('userData'), 'data')
  try {
    backendProc = spawn(cmd, args, { cwd, env, windowsHide: true, stdio: 'ignore' })
    backendProc.on('error', (e) => { backendProc = null; dialog.showErrorBox('Backend başlatılamadı', `${cmd}\n${e.message}`) })
    backendProc.on('exit', (code) => { backendProc = null; if (code) console.error('backend çıkış kodu', code) })
  } catch (e) {
    dialog.showErrorBox('Backend başlatılamadı', String(e))
  }
}
function stopBackend() {
  if (!backendProc) return
  try {
    // Windows'ta tek dosyalık paket bir alt süreç açar: ağaç olarak sonlandır.
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(backendProc.pid), '/T', '/F'], { windowsHide: true })
    else backendProc.kill()
  } catch { /* zaten kapalı */ }
  backendProc = null
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 640,
    backgroundColor: '#0b0e14',
    title: 'CRYVEX TERMINAL',
    icon: nativeImage.createFromPath(APP_ICON),
    autoHideMenuBar: true,
    // Özel başlık çubuğu (arayüzdeki TitleBar). Pencere kontrolleri preload üzerinden IPC ile çalışır.
    frame: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      // Alarm bildirimi/sesi pencere küçültülmüşken veya arka plandayken de çalışsın:
      // zamanlayıcılar kısıtlanmaz ve ses için kullanıcı etkileşimi beklenmez.
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  })

  mainWindow = win
  win.once('ready-to-show', () => win.show())

  // Varsayılan Electron menüsü kaldırıldı (Ctrl+Z/C/V/X/A, Ctrl+W, Ctrl+R gibi hızlandırıcıları grafik kısayollarıyla
  // çakışıyordu). Gerekli olanlar burada açıkça tanımlı: F12 / Ctrl+Shift+I = geliştirici araçları, F5 / Ctrl+R = yenile,
  // F11 = tam ekran. Diğer tuşlar sayfaya (BGD kısayol sistemi) gider.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    const k = input.key.toLowerCase()
    if (k === 'f12' || (input.control && input.shift && k === 'i')) { win.webContents.toggleDevTools(); event.preventDefault() }
    else if (k === 'f5' || (input.control && !input.shift && !input.alt && k === 'r')) { win.webContents.reload(); event.preventDefault() }
    else if (k === 'f11') { win.setFullScreen(!win.isFullScreen()); event.preventDefault() }
  })
  const sendMax = () => { if (!win.isDestroyed()) win.webContents.send('bgd:maximized', win.isMaximized()) }
  win.on('maximize', sendMax)
  win.on('unmaximize', sendMax)

  // Harici bağlantılar uygulama içinde değil, varsayılan tarayıcıda açılır.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    const allowed = isDev ? url.startsWith(DEV_URL) : url.startsWith('file://')
    if (!allowed) e.preventDefault()
  })

  if (isDev) {
    win.loadURL(DEV_URL)
  } else {
    win.loadFile(path.join(__dirname, '..', 'frontend', 'dist', 'index.html'))
  }
}

// Pencere kontrolleri: yalnızca beyaz listedeki eylemler ve yalnızca kendi penceresinden gelen istekler.
const WINDOW_ACTIONS = new Set(['minimize', 'maximize', 'close', 'fullscreen'])
ipcMain.on('bgd:win', (event, action) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win || typeof action !== 'string' || !WINDOW_ACTIONS.has(action)) return
  if (action === 'minimize') win.minimize()
  else if (action === 'maximize') (win.isMaximized() ? win.unmaximize() : win.maximize())
  else if (action === 'fullscreen') win.setFullScreen(!win.isFullScreen())
  else win.close()
})
ipcMain.handle('bgd:isMaximized', (event) => !!BrowserWindow.fromWebContents(event.sender)?.isMaximized())

// Tek örnek: ikinci bir kopya aynı 8000 portunu ve veri klasörünü paylaşıp çakışırdı; mevcut pencereyi öne getirir.
if (!isDev && !app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const w = BrowserWindow.getAllWindows()[0]
    if (w) { if (w.isMinimized()) w.restore(); w.focus() }
  })
}

let mainWindow = null
const dataDir = process.env.BGD_DATA_DIR || (app.isPackaged ? path.join(app.getPath('userData'), 'data') : path.join(__dirname, '..', 'data'))
const elog = logger.create(path.join(dataDir, 'logs'))   // backend günlükleriyle aynı klasör: tek dışa aktarma
process.on('uncaughtException', (e) => { elog.error('uncaughtException: ' + (e && e.stack || e)) })
process.on('unhandledRejection', (e) => { elog.error('unhandledRejection: ' + (e && e.stack || e)) })
app.on('render-process-gone', (_e, _wc, d) => elog.error('render-process-gone: ' + d.reason))
app.on('child-process-gone', (_e, d) => elog.error(`child-process-gone: ${d.type} ${d.reason}`))

app.whenReady().then(() => {
  elog.info(`CRYVEX TERMINAL ${app.getVersion()} başladı (electron ${process.versions.electron}, ${process.platform})`)
  updaterMod.create({ app, ipcMain, getWindow: () => mainWindow, log: elog, userDataDir: app.getPath('userData') }).register()
  Menu.setApplicationMenu(null)
  if (!isDev) {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [PROD_CSP],
        },
      })
    })
  }

  void startBackend()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', stopBackend)
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
