import { ID_PREFIX } from './rehypeBoxy'

/** Scroll to a heading or footnote by the id written in the document (#setup) */
export function scrollToId(root: HTMLElement | null, raw: string): boolean {
  if (!root || !raw) return false
  let id = raw
  try {
    id = decodeURIComponent(raw)
  } catch {
    // Use it as written
  }
  const target =
    root.querySelector(`[id="${CSS.escape(`${ID_PREFIX}${id}`)}"]`) ??
    root.querySelector(`[id="${CSS.escape(id)}"]`) ??
    root.querySelector(`[id="${CSS.escape(`${ID_PREFIX}${id.toLowerCase()}`)}"]`)
  if (!(target instanceof HTMLElement)) return false
  target.scrollIntoView({ block: 'start' })
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
  target.focus({ preventScroll: true })
  return true
}
