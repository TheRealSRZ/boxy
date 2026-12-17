/**
 * WOFF 1.0 to TrueType/OpenType. Free fonts are published as WOFF, but
 * LibreOffice reads only plain font files. WOFF is the same tables, each
 * compressed with zlib, so this unpacks them and writes the usual sfnt layout.
 */

/** Fonts bigger than this unpacked are refused: a small WOFF can unpack to gigabytes */
const MAX_FONT_BYTES = 64 * 1024 * 1024

/** Unpack a table, stopping as soon as it's longer than it says it is */
async function inflate(data: Uint8Array, expected: number): Promise<Uint8Array> {
  const reader = new Blob([data as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'))
    .getReader()
  const out = new Uint8Array(expected)
  let at = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (at + value.length > expected) {
      void reader.cancel()
      throw new Error('Damaged WOFF table')
    }
    out.set(value, at)
    at += value.length
  }
  return out.subarray(0, at)
}

export function isWoff(data: Uint8Array): boolean {
  return data[0] === 0x77 && data[1] === 0x4f && data[2] === 0x46 && data[3] === 0x46 // wOFF
}

export function isWoff2(data: Uint8Array): boolean {
  return data[0] === 0x77 && data[1] === 0x4f && data[2] === 0x46 && data[3] === 0x32 // wOF2
}

export async function woffToSfnt(woff: Uint8Array): Promise<Uint8Array> {
  if (!isWoff(woff)) throw new Error('Not a WOFF font')
  const view = new DataView(woff.buffer, woff.byteOffset, woff.byteLength)
  const flavor = view.getUint32(4)
  const numTables = view.getUint16(12)
  const tables: { tag: number; checksum: number; data: Uint8Array }[] = []
  let unpacked = 0
  for (let i = 0; i < numTables; i++) {
    const at = 44 + i * 20
    const tag = view.getUint32(at)
    const offset = view.getUint32(at + 4)
    const compLength = view.getUint32(at + 8)
    const origLength = view.getUint32(at + 12)
    const checksum = view.getUint32(at + 16)
    unpacked += origLength
    if (unpacked > MAX_FONT_BYTES) throw new Error('Font too big')
    const raw = woff.subarray(offset, offset + compLength)
    const data = compLength < origLength ? await inflate(raw, origLength) : raw
    if (data.length !== origLength) throw new Error('Damaged WOFF table')
    tables.push({ tag, checksum, data })
  }
  // Tables must be listed in tag order
  tables.sort((a, b) => a.tag - b.tag)

  let entrySelector = 0
  while (1 << (entrySelector + 1) <= numTables) entrySelector++
  const searchRange = (1 << entrySelector) * 16
  const headerSize = 12 + numTables * 16
  const total = tables.reduce((sum, t) => sum + ((t.data.length + 3) & ~3), headerSize)
  const out = new Uint8Array(total)
  const o = new DataView(out.buffer)
  o.setUint32(0, flavor)
  o.setUint16(4, numTables)
  o.setUint16(6, searchRange)
  o.setUint16(8, entrySelector)
  o.setUint16(10, numTables * 16 - searchRange)
  let offset = headerSize
  tables.forEach((t, i) => {
    const at = 12 + i * 16
    o.setUint32(at, t.tag)
    o.setUint32(at + 4, t.checksum)
    o.setUint32(at + 8, offset)
    o.setUint32(at + 12, t.data.length)
    out.set(t.data, offset)
    offset += (t.data.length + 3) & ~3
  })
  return out
}
