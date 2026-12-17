import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './' => Electron file:// protokolü ile derlenmiş uygulama yüklenebilsin
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  build: { outDir: 'dist', sourcemap: false },
})
