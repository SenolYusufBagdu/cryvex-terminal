// SPDX-License-Identifier: Apache-2.0
// Metin dosyası kaydetme (JSON/CSV): kaydetme penceresi destekleniyorsa o, yoksa tarayıcı indirmesi.
type Picker = (o: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<{ createWritable(): Promise<{ write(b: Blob): Promise<void>; close(): Promise<void> }> }>

export async function saveText(text: string, name: string, kind: 'json' | 'csv'): Promise<'saved' | 'downloaded' | 'cancelled'> {
  const mime = kind === 'json' ? 'application/json' : 'text/csv'
  const blob = new Blob([text], { type: mime + ';charset=utf-8' })
  const picker = (window as unknown as { showSaveFilePicker?: Picker }).showSaveFilePicker
  if (picker) {
    try {
      const h = await picker({ suggestedName: name, types: [{ description: kind === 'json' ? 'JSON' : 'CSV', accept: { [mime]: ['.' + kind] } }] })
      const w = await h.createWritable(); await w.write(blob); await w.close()
      return 'saved'
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return 'downloaded'
}
