import { ListTree } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { Heading } from './lib/rehypeBoxy'
import { scrollToId } from './lib/scroll'
import { ID_PREFIX } from './lib/rehypeBoxy'

/** The document's headings, with the one being read marked */
export function Outline({
  headings,
  root,
}: {
  headings: Heading[]
  root: () => HTMLElement | null
}) {
  const shown = useMemo(() => headings.filter((h) => h.depth <= 4), [headings])
  const top = Math.min(...shown.map((h) => h.depth))
  const [active, setActive] = useState('')

  useEffect(() => {
    const el = root()
    if (!el || shown.length === 0) return
    const targets = shown
      .map((h) => el.querySelector(`[id="${CSS.escape(h.id)}"]`))
      .filter((t): t is Element => t !== null)
    const seen = new Map<Element, boolean>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target, e.isIntersecting)
        // The first heading on screen, or the last one scrolled past
        const visible = targets.find((t) => seen.get(t))
        if (visible) setActive(visible.id)
        else {
          const above = targets.filter((t) => t.getBoundingClientRect().top < 0).pop()
          if (above) setActive(above.id)
        }
      },
      { rootMargin: '0px 0px -60% 0px' },
    )
    targets.forEach((t) => observer.observe(t))
    return () => observer.disconnect()
  }, [shown, root])

  if (shown.length < 2) return null
  return (
    <nav aria-label="Outline" className="text-sm">
      <h2 className="mb-2 flex items-center gap-2 text-xs font-semibold tracking-wide text-ink-3 uppercase">
        <ListTree aria-hidden="true" className="size-4" />
        Outline
      </h2>
      <ul className="space-y-0.5 border-l border-line">
        {shown.map((h, i) => {
          const on = active === h.id
          return (
            <li key={`${h.id}-${i}`}>
              <a
                href={`#${h.id.slice(ID_PREFIX.length)}`}
                aria-current={on ? 'location' : undefined}
                onClick={(e) => {
                  e.preventDefault()
                  scrollToId(root(), h.id.slice(ID_PREFIX.length))
                  setActive(h.id)
                }}
                style={{ paddingLeft: `${0.75 + (h.depth - top) * 0.75}rem` }}
                className={[
                  '-ml-px block border-l-2 py-1 pr-2 leading-snug',
                  on
                    ? 'border-accent font-medium text-accent-text'
                    : 'border-transparent text-ink-2 hover:border-input hover:text-ink',
                ].join(' ')}
              >
                {h.text || 'Untitled'}
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
