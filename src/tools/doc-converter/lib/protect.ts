import { applyDocInfo, DEFAULT_DOC_INFO, openPdf } from '../../../lib/pdfDoc'

/**
 * Count the pages of LibreOffice's PDF and, when a password is given, lock it
 * with AES-256 (LibreOffice itself only offers the weaker RC4).
 */
export async function finishPdf(
  bytes: Uint8Array,
  password: string,
): Promise<{ bytes: Uint8Array; pages: number }> {
  const doc = await openPdf(bytes)
  const pages = doc.getPageCount()
  if (!password) return { bytes, pages }
  applyDocInfo(doc, { ...DEFAULT_DOC_INFO, password })
  return { bytes: await doc.save(), pages }
}
