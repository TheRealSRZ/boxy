import { Combine, FileImage, Images, Scissors, type LucideIcon } from 'lucide-react'
import { useRef, useState, type KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router'
import { ImagesMode } from './ImagesMode'
import { MergeMode } from './MergeMode'
import { SplitMode } from './SplitMode'
import { ToImagesMode } from './ToImagesMode'

type ModeId = 'merge' | 'split' | 'images' | 'pages'

const MODES: { id: ModeId; label: string; note: string; icon: LucideIcon }[] = [
  { id: 'merge', label: 'Merge PDFs', note: 'Join several PDFs into one', icon: Combine },
  { id: 'split', label: 'Split a PDF', note: 'Pull out pages or cut it up', icon: Scissors },
  { id: 'images', label: 'Images to PDF', note: 'Photos or scans into a PDF', icon: FileImage },
  { id: 'pages', label: 'PDF to images', note: 'Save pages as JPG, PNG, WebP', icon: Images },
]

const PANELS: Record<ModeId, () => React.JSX.Element | null> = {
  merge: MergeMode,
  split: SplitMode,
  images: ImagesMode,
  pages: ToImagesMode,
}

function isMode(v: string | null): v is ModeId {
  return MODES.some((m) => m.id === v)
}

/**
 * Four PDF tools on one page. The chosen one is in the address (?do=split), so
 * it can be bookmarked. Tools stay open in the background when switching, so
 * files added to one aren't lost.
 */
export default function PdfTools() {
  const [params, setParams] = useSearchParams()
  const asked = params.get('do')
  const mode: ModeId = isMode(asked) ? asked : 'merge'
  const [opened, setOpened] = useState<Set<ModeId>>(() => new Set([mode]))
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})

  function choose(next: ModeId, focus = false) {
    setParams(
      (p) => {
        p.set('do', next)
        return p
      },
      { replace: true },
    )
    setOpened((s) => (s.has(next) ? s : new Set([...s, next])))
    if (focus) refs.current[next]?.focus()
  }

  function onKey(e: KeyboardEvent) {
    const i = MODES.findIndex((m) => m.id === mode)
    let to = -1
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') to = (i + 1) % MODES.length
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') to = (i - 1 + MODES.length) % MODES.length
    if (e.key === 'Home') to = 0
    if (e.key === 'End') to = MODES.length - 1
    if (to < 0) return
    e.preventDefault()
    choose(MODES[to].id, true)
  }

  return (
    <div className="space-y-8">
      <div
        role="tablist"
        aria-label="PDF tools"
        onKeyDown={onKey}
        className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4"
      >
        {MODES.map((m) => {
          const on = m.id === mode
          const Icon = m.icon
          return (
            <button
              key={m.id}
              ref={(el) => {
                refs.current[m.id] = el
              }}
              type="button"
              role="tab"
              id={`pdf-mode-${m.id}`}
              aria-selected={on}
              aria-controls={`pdf-mode-panel-${m.id}`}
              tabIndex={on ? 0 : -1}
              onClick={() => choose(m.id)}
              className={[
                'flex min-h-16 items-center gap-3 rounded-xl border p-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:p-4',
                on
                  ? 'border-accent bg-accent-soft ring-1 ring-accent ring-inset'
                  : 'border-line bg-surface shadow-card hover:border-input hover:bg-hover',
              ].join(' ')}
            >
              <span
                className={`inline-flex size-10 shrink-0 items-center justify-center rounded-lg ${on ? 'bg-accent text-on-accent' : 'bg-accent-soft text-accent-text'}`}
              >
                <Icon aria-hidden="true" className="size-5" />
              </span>
              <span className="min-w-0">
                <span className="block font-semibold text-ink">{m.label}</span>
                <span className="hidden text-sm text-ink-2 sm:block">{m.note}</span>
              </span>
            </button>
          )
        })}
      </div>
      {MODES.map((m) => {
        const Panel = PANELS[m.id]
        return (
          <div
            key={m.id}
            role="tabpanel"
            id={`pdf-mode-panel-${m.id}`}
            aria-labelledby={`pdf-mode-${m.id}`}
            hidden={m.id !== mode}
          >
            {(opened.has(m.id) || m.id === mode) && <Panel />}
          </div>
        )
      })}
    </div>
  )
}
