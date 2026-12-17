// SPDX-License-Identifier: Apache-2.0
// Komut paleti/araç çubuğu → grafik paneli gibi uzak bileşenlere komut iletmek için küçük olay veri yolu (yalnızca bellekte).
import type { InstanceKind } from '../indicators/catalog.ts'

export type BusCommand =
  | { type: 'tool'; id: string }
  | { type: 'indicator'; kind: InstanceKind }
  | { type: 'screenshot' }

const listeners = new Set<(c: BusCommand) => void>()
export function emitCommand(c: BusCommand): void { listeners.forEach((l) => l(c)) }
export function onCommand(l: (c: BusCommand) => void): () => void {
  listeners.add(l)
  return () => { listeners.delete(l) }
}
