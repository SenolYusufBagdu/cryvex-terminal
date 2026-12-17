// SPDX-License-Identifier: Apache-2.0
import { Link2, Unlink2 } from 'lucide-react'
import { Menu, type MenuItem } from './Menu'
import { GROUPS, type LinkPatch, type PaneState } from '../charts/panes.ts'

export const GROUP_COLOR: Record<string, string> = { A: '#2962ff', B: '#f0b90b', C: '#26a69a', D: '#ab47bc' }

export function linkLabel(p: Pick<PaneState, 'group' | 'linkSymbol' | 'linkTf' | 'linkCrosshair' | 'linkRange'>): string {
  const parts = [p.linkSymbol && 'Sembol', p.linkTf && 'Zaman', p.linkCrosshair && 'İmleç', p.linkRange && 'Aralık'].filter(Boolean) as string[]
  if (!parts.length) return 'Bağımsız'
  return `${p.group} · ${parts.join(' + ')}`
}

/** Pano bağlantı rozeti: grup (A–D) ve sembol/zaman dilimi bağlantısı. */
export function LinkChip({ pane, onChange }: { pane: PaneState; onChange: (p: LinkPatch) => void }) {
  const linked = pane.linkSymbol || pane.linkTf || pane.linkCrosshair || pane.linkRange
  const items: MenuItem[] = [
    { type: 'header', label: 'Bağlantı grubu' },
    ...GROUPS.map((g): MenuItem => ({ label: `Grup ${g}`, checked: pane.group === g, onClick: () => onChange({ group: g }) })),
    { type: 'sep' },
    { type: 'header', label: 'Bu grafikte bağla' },
    { label: 'Sembol', checked: pane.linkSymbol, onClick: () => onChange({ linkSymbol: !pane.linkSymbol }) },
    { label: 'Zaman dilimi', checked: pane.linkTf, onClick: () => onChange({ linkTf: !pane.linkTf }) },
    { label: 'İmleç (crosshair)', checked: pane.linkCrosshair, onClick: () => onChange({ linkCrosshair: !pane.linkCrosshair }) },
    { label: 'Görünür aralık (kaydırma/zoom)', checked: pane.linkRange, onClick: () => onChange({ linkRange: !pane.linkRange }) },
    { type: 'sep' },
    { label: 'Bağımsız yap', disabled: !linked, onClick: () => onChange({ linkSymbol: false, linkTf: false, linkCrosshair: false, linkRange: false }) },
  ]
  return (
    <span data-testid="link-chip" data-group={pane.group} data-link-symbol={pane.linkSymbol} data-link-tf={pane.linkTf} data-link-crosshair={pane.linkCrosshair} data-link-range={pane.linkRange}>
      <Menu label="Grafik bağlantısı" align="right" width={240} items={items}
        trigger={<span className="flex items-center gap-1">{linked ? <Link2 size={12} style={{ color: GROUP_COLOR[pane.group] }} /> : <Unlink2 size={12} />}<span>{linkLabel(pane)}</span></span>}
        className="flex h-5 items-center rounded bg-bgd-chart-ctl/80 px-1.5 text-[11px] text-bgd-chart-muted hover:text-bgd-chart-text" />
    </span>
  )
}
