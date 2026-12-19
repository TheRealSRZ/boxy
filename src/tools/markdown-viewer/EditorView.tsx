import {
  Bold,
  Code,
  Highlighter,
  Italic,
  Heading2,
  Link,
  List,
  ListChecks,
  SquareDashed,
  Tag,
} from 'lucide-react'
import { useRef, type ReactNode, type RefObject } from 'react'
import { inputClass } from '../../lib/formStyles'
import { ALERT_TITLES } from './lib/remarkBoxy'
import { PALETTE, type PaletteName } from './lib/palette'

/** Swatch colours for the toolbar, the same as the document's light/dark text colours */
const SWATCH: Record<PaletteName, string> = {
  red: '#cf222e',
  orange: '#bc4c00',
  yellow: '#d4a72c',
  green: '#1a7f37',
  teal: '#0a776d',
  blue: '#0969da',
  purple: '#8250df',
  pink: '#bf3989',
  gray: '#59636e',
}

const toolButton =
  'inline-flex size-9 items-center justify-center rounded-md text-ink-2 hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-accent'

/**
 * Put text in the box the way typing would, so Ctrl+Z still undoes it.
 * execCommand is old but is the only way to keep the browser's undo history.
 */
function insert(area: HTMLTextAreaElement, text: string, selectFrom: number, selectTo: number) {
  area.focus()
  const start = area.selectionStart
  const ok = document.execCommand('insertText', false, text)
  if (!ok) {
    area.setRangeText(text, area.selectionStart, area.selectionEnd, 'end')
    area.dispatchEvent(new Event('input', { bubbles: true }))
  }
  area.setSelectionRange(start + selectFrom, start + selectTo)
}

/** Wrap the selection, or a placeholder word that ends up selected */
function wrap(
  area: HTMLTextAreaElement | null,
  before: string,
  after: string,
  placeholder: string,
) {
  if (!area) return
  const sel = area.value.slice(area.selectionStart, area.selectionEnd)
  const inner = sel || placeholder
  insert(area, `${before}${inner}${after}`, before.length, before.length + inner.length)
}

/** Start each selected line with a prefix (lists, headings) */
function prefixLines(area: HTMLTextAreaElement | null, prefix: string) {
  if (!area) return
  const value = area.value
  const from = value.lastIndexOf('\n', area.selectionStart - 1) + 1
  let to = value.indexOf('\n', area.selectionEnd)
  if (to < 0) to = value.length
  area.setSelectionRange(from, to)
  const lines = value.slice(from, to).split('\n')
  const text = lines.map((l) => `${prefix}${l}`).join('\n')
  insert(area, text, 0, text.length)
}

/**
 * Add a block on its own lines: around the selected text, or after the line
 * the cursor is on
 */
function insertBlock(area: HTMLTextAreaElement | null, block: string, select: string) {
  if (!area) return
  const value = area.value
  const sel = value.slice(area.selectionStart, area.selectionEnd)
  if (!sel) {
    let end = value.indexOf('\n', area.selectionStart)
    if (end < 0) end = value.length
    area.setSelectionRange(end, end)
  }
  const body = sel || select
  const filled = block.replace('$', body)
  const at = area.selectionStart
  const before =
    at === 0 ? '' : value[at - 1] === '\n' ? (value[at - 2] === '\n' ? '' : '\n') : '\n\n'
  const start = before.length + filled.indexOf(body)
  insert(area, `${before}${filled}\n`, start, start + body.length)
}

function Tool({
  label,
  onClick,
  children,
}: {
  label: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button type="button" className={toolButton} aria-label={label} title={label} onClick={onClick}>
      {children}
    </button>
  )
}

function Toolbar({ area, boxy }: { area: RefObject<HTMLTextAreaElement | null>; boxy: boolean }) {
  const a = () => area.current
  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      className="flex flex-wrap items-center gap-0.5 border-b border-line bg-sunken/60 px-2 py-1"
    >
      <Tool label="Bold" onClick={() => wrap(a(), '**', '**', 'bold text')}>
        <Bold aria-hidden="true" className="size-4" />
      </Tool>
      <Tool label="Italic" onClick={() => wrap(a(), '_', '_', 'italic text')}>
        <Italic aria-hidden="true" className="size-4" />
      </Tool>
      <Tool label="Heading" onClick={() => prefixLines(a(), '## ')}>
        <Heading2 aria-hidden="true" className="size-4" />
      </Tool>
      <Tool label="Link" onClick={() => wrap(a(), '[', '](https://)', 'link text')}>
        <Link aria-hidden="true" className="size-4" />
      </Tool>
      <Tool label="Code" onClick={() => wrap(a(), '`', '`', 'code')}>
        <Code aria-hidden="true" className="size-4" />
      </Tool>
      <Tool label="Bulleted list" onClick={() => prefixLines(a(), '- ')}>
        <List aria-hidden="true" className="size-4" />
      </Tool>
      <Tool label="Checklist" onClick={() => prefixLines(a(), '- [ ] ')}>
        <ListChecks aria-hidden="true" className="size-4" />
      </Tool>
      {boxy && (
        <>
          <span aria-hidden="true" className="mx-1 h-6 w-px bg-line" />
          <div role="group" aria-label="Text colour" className="flex items-center gap-0.5">
            {PALETTE.map((name) => (
              <button
                key={name}
                type="button"
                className="inline-flex size-9 items-center justify-center rounded-md hover:bg-hover sm:size-7 focus-visible:outline-2 focus-visible:outline-accent"
                aria-label={`${name[0].toUpperCase()}${name.slice(1)} text`}
                title={`${name[0].toUpperCase()}${name.slice(1)} text: :${name}[…]`}
                onClick={() => wrap(a(), `:${name}[`, ']', 'coloured text')}
              >
                <span
                  aria-hidden="true"
                  className="size-4 rounded-full ring-1 ring-black/10 dark:ring-white/20"
                  style={{ background: SWATCH[name] }}
                />
              </button>
            ))}
          </div>
          <span aria-hidden="true" className="mx-1 h-6 w-px bg-line" />
          <Tool label="Highlight: ==text==" onClick={() => wrap(a(), '==', '==', 'highlighted')}>
            <Highlighter aria-hidden="true" className="size-4" />
          </Tool>
          <Tool
            label="Badge: :badge[text]{green}"
            onClick={() => wrap(a(), ':badge[', ']{green}', 'New')}
          >
            <Tag aria-hidden="true" className="size-4" />
          </Tool>
          <Tool
            label="Coloured box: :::box"
            onClick={() => insertBlock(a(), ':::box[Title]{blue}\n$\n:::', 'Text in the box')}
          >
            <SquareDashed aria-hidden="true" className="size-4" />
          </Tool>
          <label className="sr-only" htmlFor="mv-callout">
            Add a callout
          </label>
          <select
            id="mv-callout"
            className="ml-1 h-9 rounded-md border border-line bg-surface px-2 text-sm text-ink hover:border-input"
            value=""
            onChange={(e) => {
              const type = e.target.value
              e.target.value = ''
              if (type)
                insertBlock(a(), `> [!${type.toUpperCase()}]\n> $`, 'Something worth knowing.')
            }}
          >
            <option value="">Callout…</option>
            {Object.entries(ALERT_TITLES).map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        </>
      )}
    </div>
  )
}

/** A plain text box for the Markdown, with a formatting bar above it */
export function EditorView({
  text,
  onChange,
  boxy,
}: {
  text: string
  onChange: (text: string) => void
  boxy: boolean
}) {
  const area = useRef<HTMLTextAreaElement>(null)
  return (
    <div className="overflow-hidden rounded-lg border border-input focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-accent">
      <Toolbar area={area} boxy={boxy} />
      <label htmlFor="mv-editor" className="sr-only">
        Markdown
      </label>
      <textarea
        ref={area}
        id="mv-editor"
        value={text}
        spellCheck
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
            if (e.key === 'b') {
              e.preventDefault()
              wrap(e.currentTarget, '**', '**', 'bold text')
            } else if (e.key === 'i') {
              e.preventDefault()
              wrap(e.currentTarget, '_', '_', 'italic text')
            }
          }
        }}
        className={`${inputClass} min-h-[60vh] resize-y rounded-none border-0 font-mono text-sm leading-relaxed focus-visible:outline-0`}
        placeholder="Type or paste Markdown here"
      />
    </div>
  )
}
