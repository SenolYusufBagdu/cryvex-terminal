// SPDX-License-Identifier: Apache-2.0
// Aynı anda uçuşta olan özdeş GET isteklerini tek ağ isteğinde birleştirir (çoklu grafik: aynı kaynak mum/sembol listesi).
// Paylaşılan istek, tek bir çağıranın iptaliyle durmaz; her çağıran kendi iptal sinyaline göre ayrılır.
const inflight = new Map<string, Promise<unknown>>()

export function abortError(): DOMException { return new DOMException('Aborted', 'AbortError') }

export function dedupe<T>(key: string, run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  let p = inflight.get(key) as Promise<T> | undefined
  if (!p) {
    p = run().finally(() => { inflight.delete(key) })
    inflight.set(key, p)
  }
  if (!signal) return p
  if (signal.aborted) return Promise.reject(abortError())
  return new Promise<T>((res, rej) => {
    const onAbort = () => rej(abortError())
    signal.addEventListener('abort', onAbort, { once: true })
    p.then((v) => { signal.removeEventListener('abort', onAbort); res(v) }, (e) => { signal.removeEventListener('abort', onAbort); rej(e) })
  })
}
export const inflightCount = (): number => inflight.size
