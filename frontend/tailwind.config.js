/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      // 13px kök boyutunda rem tabanlı xs/sm çok küçük kalıyordu: ana metin 13-14px, ikincil 12px (piksel olarak sabit)
      fontSize: { xs: ['12px', '16px'], sm: ['13px', '18px'], base: ['14px', '20px'] },
      colors: {
        bgd: {
          bg: 'rgb(var(--bgd-bg) / <alpha-value>)',
          chart: 'rgb(var(--bgd-chart) / <alpha-value>)',
          'chart-text': 'rgb(var(--bgd-chart-text) / <alpha-value>)',
          'chart-muted': 'rgb(var(--bgd-chart-muted) / <alpha-value>)',
          'chart-ctl': 'rgb(var(--bgd-chart-ctl) / <alpha-value>)',
          panel: 'rgb(var(--bgd-panel) / <alpha-value>)',
          raised: 'rgb(var(--bgd-raised) / <alpha-value>)',
          menu: 'rgb(var(--bgd-menu) / <alpha-value>)',
          border: 'rgb(var(--bgd-border) / <alpha-value>)',
          text: 'rgb(var(--bgd-text) / <alpha-value>)',
          strong: 'rgb(var(--bgd-strong) / <alpha-value>)',
          muted: 'rgb(var(--bgd-muted) / <alpha-value>)',
          accent: 'rgb(var(--bgd-accent) / <alpha-value>)',
          up: 'rgb(var(--bgd-up) / <alpha-value>)',
          down: 'rgb(var(--bgd-down) / <alpha-value>)',
          warn: 'rgb(var(--bgd-warn) / <alpha-value>)',
          select: 'rgb(var(--bgd-select) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans: ['Inter Variable', 'Inter', 'Segoe UI', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
}
