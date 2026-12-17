import { FileText, Lock } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { inTurn, openDoc, renderPage } from '../lib/pdfjs'

/**
 * A small picture of one PDF page, drawn only once it scrolls into view.
 * `rotate` turns the picture to show a turn that hasn't been saved yet.
 */
export function PdfThumb({
  file,
  password,
  page = 1,
  width,
  rotate = 0,
  locked = false,
  waiting = false,
  className = '',
}: {
  file: File
  password?: string
  page?: number
  /** CSS pixels */
  width: number
  rotate?: number
  locked?: boolean
  /** Not open yet: show the placeholder without drawing */
  waiting?: boolean
  className?: string
}) {
  const boxRef = useRef<HTMLSpanElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<'waiting' | 'done' | 'failed'>('waiting')

  useEffect(() => {
    if (locked || waiting) return
    const box = boxRef.current
    if (!box) return
    const controller = new AbortController()
    let started = false
    const draw = () =>
      inTurn(async () => {
        if (controller.signal.aborted) return
        const doc = await openDoc(file, password)
        const p = await doc.getPage(page)
        const base = p.getViewport({ scale: 1 })
        const scale = (width * Math.min(window.devicePixelRatio || 1, 2)) / base.width
        const drawn = await renderPage(p, { scale, signal: controller.signal })
        const canvas = canvasRef.current
        if (!canvas || controller.signal.aborted) return
        canvas.width = drawn.width
        canvas.height = drawn.height
        canvas.getContext('2d')?.drawImage(drawn, 0, 0)
        setState('done')
      }).catch(() => {
        if (!controller.signal.aborted) setState('failed')
      })
    const seen = new IntersectionObserver(
      (entries) => {
        if (started || !entries.some((e) => e.isIntersecting)) return
        started = true
        seen.disconnect()
        void draw()
      },
      { rootMargin: '200px' },
    )
    seen.observe(box)
    return () => {
      seen.disconnect()
      controller.abort()
    }
  }, [file, password, page, width, locked, waiting])

  return (
    <span
      ref={boxRef}
      className={`relative flex items-center justify-center overflow-hidden bg-sunken ${className}`}
    >
      {locked ? (
        <Lock aria-hidden="true" className="size-5 text-ink-3" />
      ) : (
        state !== 'done' && (
          <FileText
            aria-hidden="true"
            className={`size-5 text-ink-3 ${state === 'waiting' ? 'animate-pulse motion-reduce:animate-none' : ''}`}
          />
        )
      )}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        hidden={locked || state !== 'done'}
        // Sideways pages are shrunk a little so they stay inside the square
        style={
          rotate
            ? { transform: `rotate(${rotate}deg)${rotate % 180 ? ' scale(0.72)' : ''}` }
            : undefined
        }
        className="max-h-full max-w-full bg-white object-contain shadow-sm transition-transform duration-200 motion-reduce:transition-none"
      />
    </span>
  )
}
