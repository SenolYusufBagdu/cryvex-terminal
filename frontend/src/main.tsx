// SPDX-License-Identifier: Apache-2.0
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import App from './App'
import './index.css'
import { startUserData } from './userdata/client.ts'
import { installClientErrorLog } from './services/clientLog.ts'

installClientErrorLog()

const root = document.getElementById('root')
if (!root) throw new Error('#root elemanı bulunamadı')

// Arayüz çizilmeden önce kullanıcı verisi (çalışma alanı/çizim) arka uçtan hazırlanır; arka uç yoksa yerel kayıtla açılır.
void startUserData().catch((e) => console.error('[BGD] kullanıcı verisi başlatılamadı:', e)).finally(() => {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
