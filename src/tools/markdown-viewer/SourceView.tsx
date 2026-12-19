import { toJsxRuntime } from 'hast-util-to-jsx-runtime'
import { createLowlight } from 'lowlight'
import markdown from 'highlight.js/lib/languages/markdown'
import { useMemo } from 'react'
import { Fragment, jsx, jsxs } from 'react/jsx-runtime'

const lowlight = createLowlight({ markdown })

/** Past this, the source is shown without colours so it stays quick */
const MAX_COLOURED = 400_000

/** The Markdown as written, with line numbers and colours for its syntax */
export function SourceView({ text, className }: { text: string; className: string }) {
  const lines = useMemo(() => text.split('\n').length, [text])
  const content = useMemo(() => {
    if (text.length > MAX_COLOURED) return text
    return toJsxRuntime(lowlight.highlight('markdown', text), { Fragment, jsx, jsxs })
  }, [text])
  return (
    <div className={className}>
      <div className="md-code">
        <pre className="flex gap-4" tabIndex={0} aria-label="Markdown source">
          <span
            aria-hidden="true"
            className="shrink-0 text-right opacity-60 select-none"
            style={{ minWidth: `${String(lines).length}ch` }}
          >
            {Array.from({ length: lines }, (_, i) => i + 1).join('\n')}
          </span>
          <code className="min-w-0 flex-1">{content}</code>
        </pre>
      </div>
    </div>
  )
}
