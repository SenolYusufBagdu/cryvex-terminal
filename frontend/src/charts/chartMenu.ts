// SPDX-License-Identifier: Apache-2.0
import type { CtxItem } from '../components/ContextMenu'
import type { DrawingsStore } from '../drawings/store.ts'
import { TOOLS, type Drawing, type Pt, type ToolId } from '../drawings/types.ts'

export interface MenuEnv {
  store: DrawingsStore
  pt: Pt | null
  drawing: Drawing | null
  /** Fiyat/zaman metni biçimleyicileri (saat dilimi ayarına uyar) */
  fmtPrice: (p: number) => string
  fmtTime: (sec: number) => string
  copyText: (text: string, what: string) => void
  say: (msg: string) => void
  addAlertAt: (price: number) => void
  openSettings: (id: string) => void
  rename: (d: Drawing) => void
  resetView: () => void
  saveLayout: () => void
  confirmDeleteAll: () => void
  sc: (id: string) => string
}

const GROUPS = ['Çizgiler', 'Fibonacci', 'Şekiller', 'Ölçüm', 'Not', 'Pozisyon']

/** Sağ tık menüsü içeriği (saf fonksiyon: test edilebilir). Nesne üzerindeyse nesneye özel menü döner. */
export function buildChartMenu(e: MenuEnv): CtxItem[] {
  const { store, pt, drawing: d } = e
  const place = (tool: ToolId, label: string): CtxItem => ({
    label, disabled: !pt, onClick: () => {
      if (!pt) return
      const pts: Pt[] = tool === 'horizontal' || tool === 'vertical' || tool === 'text' ? [{ ...pt }] : []
      if (pts.length) { store.create(tool, pts); e.say(`${label.replace(' ekle', '')} eklendi`) }
    },
  })
  if (d) {
    const one = store.selectionIds.length <= 1
    const items: CtxItem[] = [
      { type: 'header', label: d.name || TOOLS.find((t) => t.id === d.tool)?.name || 'Nesne' },
      { label: 'Nesne ayarları…', onClick: () => e.openSettings(d.id) },
      { label: 'Yeniden adlandır…', disabled: !one, onClick: () => e.rename(d) },
      { type: 'sep' },
      { label: 'Çoğalt', shortcut: e.sc('duplicate'), onClick: () => { store.duplicateSelected() } },
      { label: 'Kopyala', shortcut: e.sc('copy'), onClick: () => { store.copy(); e.say('Nesne kopyalandı') } },
      { label: 'Kes', shortcut: e.sc('cut'), onClick: () => { store.cut() } },
      { type: 'sep' },
      { label: 'Öne getir', disabled: !one, onClick: () => store.moveOrder(d.id, 1e6) },
      { label: 'Arkaya gönder', disabled: !one, onClick: () => store.moveOrder(d.id, -1e6) },
      { label: d.hidden ? 'Göster' : 'Gizle', onClick: () => store.update(d.id, { hidden: !d.hidden }) },
      { label: d.locked ? 'Kilidi aç' : 'Kilitle', onClick: () => store.update(d.id, { locked: !d.locked }) },
    ]
    if (d.tool === 'horizontal' && d.points[0]) {
      items.push({ type: 'sep' }, { label: `Bu seviyeye alarm ekle (${e.fmtPrice(d.points[0].price)})`, onClick: () => e.addAlertAt(d.points[0].price) })
    }
    items.push({ type: 'sep' }, { label: 'Seçili nesneyi sil', shortcut: e.sc('delete'), danger: true, disabled: d.locked && store.selectionIds.length <= 1, onClick: () => { if (!store.removeSelected()) e.say('Kilitli nesne silinemez') } })
    return items
  }
  const hasAny = store.list().length > 0
  const allLocked = hasAny && store.list().every((x) => x.locked)
  const sel = store.selectedId ? store.get(store.selectedId) : undefined
  const tools: CtxItem[] = GROUPS.map((g) => ({
    label: g,
    children: TOOLS.filter((t) => t.group === g).map<CtxItem>((t) => ({ label: t.name, onClick: () => store.setTool(t.id) })),
  })).filter((g) => (g as { children: CtxItem[] }).children.length)
  return [
    { label: pt ? `Alarm ekle (${e.fmtPrice(pt.price)})` : 'Alarm ekle', disabled: !pt, onClick: () => pt && e.addAlertAt(pt.price) },
    { type: 'sep' },
    { label: 'Çizim araçları', children: tools },
    { label: 'Nesne ayarları…', disabled: !sel, onClick: () => sel && e.openSettings(sel.id) },
    place('text', 'Metin ekle'),
    place('horizontal', 'Yatay çizgi ekle'),
    place('vertical', 'Dikey çizgi ekle'),
    { label: 'Trend çizgisi ekle', onClick: () => store.setTool('trend') },
    { label: 'Fibonacci ekle', onClick: () => store.setTool('fibRetr') },
    { type: 'sep' },
    { label: pt ? `Fiyatı kopyala (${e.fmtPrice(pt.price)})` : 'Fiyatı kopyala', disabled: !pt, onClick: () => pt && e.copyText(e.fmtPrice(pt.price), 'Fiyat') },
    { label: pt ? `Zamanı kopyala (${e.fmtTime(pt.time)})` : 'Zamanı kopyala', disabled: !pt, onClick: () => pt && e.copyText(e.fmtTime(pt.time), 'Zaman') },
    { type: 'sep' },
    { label: 'Grafiği sıfırla', onClick: e.resetView },
    { label: 'Görünümü kaydet', shortcut: e.sc('saveLayout'), onClick: e.saveLayout },
    { type: 'sep' },
    { label: 'Nesneleri gizle', checked: store.hideAll, disabled: !hasAny, onClick: () => store.setHideAll(!store.hideAll) },
    { label: 'Nesneleri kilitle', checked: allLocked, disabled: !hasAny, onClick: () => store.setLockAll(!allLocked) },
    { label: 'Seçili nesneyi sil', shortcut: e.sc('delete'), danger: true, disabled: !store.selectionIds.length, onClick: () => { if (!store.removeSelected()) e.say('Kilitli nesne silinemez') } },
    { label: 'Tüm nesneleri sil', danger: true, disabled: !hasAny, onClick: e.confirmDeleteAll },
  ]
}
