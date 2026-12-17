import { useEffect, useRef, useState } from 'react'
import { decodeImage, type Decoded } from '../../../lib/imageDecode'
import { layoutPage, type ImagesOptions } from '../lib/images'
import { PAPER } from '../../../lib/pdfDoc'

const BOX = 240

/** The selected picture on its page, redrawn as the page settings change */
export function PagePreview({ file, options }: { file: File; options: ImagesOptions }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [decoded, setDecoded] = useState<{ file: File; d: Decoded } | null>(null)
  const [failed, setFailed] = useState<File | null>(null)
  const [caption, setCaption] = useState('')

  useEffect(() => {
    let live = true
    let opened: Decoded | undefined
    decodeImage(file)
      .then((d) => {
        opened = d
        if (live) setDecoded({ file, d })
        else d.close()
      })
      .catch(() => live && setFailed(file))
    return () => {
      live = false
      opened?.close()
    }
  }, [file])

  const current = decoded?.file === file ? decoded.d : null

  useEffect(() => {
    const canvas = canvasRef.current
    if (!current || !canvas) return
    const layout = layoutPage(current.width, current.height, options)
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const fit = BOX / Math.max(layout.width, layout.height)
    const cssW = Math.max(1, Math.round(layout.width * fit))
    const cssH = Math.max(1, Math.round(layout.height * fit))
    canvas.style.width = `${cssW}px`
    canvas.style.height = `${cssH}px`
    canvas.width = Math.round(cssW * dpr)
    canvas.height = Math.round(cssH * dpr)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const s = fit * dpr
    ctx.fillStyle = options.background
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.save()
    // PDF points start at the bottom left; the canvas starts at the top left
    const toY = (y: number, h: number) => (layout.height - y - h) * s
    if (layout.clip) {
      const c = layout.clip
      ctx.beginPath()
      ctx.rect(c.x * s, toY(c.y, c.height), c.width * s, c.height * s)
      ctx.clip()
    }
    const im = layout.image
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(current.source, im.x * s, toY(im.y, im.height), im.width * s, im.height * s)
    ctx.restore()

    const mm = (pt: number) => Math.round((pt * 25.4) / 72)
    const named =
      options.pageSize === 'image'
        ? 'Picture size'
        : options.pageSize === 'custom'
          ? 'Custom size'
          : PAPER[options.pageSize].label
    setCaption(
      `${named}, ${layout.width > layout.height ? 'landscape' : 'portrait'} · ${mm(layout.width)} × ${mm(layout.height)} mm`,
    )
  }, [current, options])

  if (failed === file)
    return (
      <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
        This picture can't be opened, so it can't go in the PDF. Remove it, or try another copy.
      </p>
    )

  return (
    <figure className="space-y-2">
      <div className="flex h-[16rem] items-center justify-center rounded-lg border border-line bg-sunken p-2">
        {current ? (
          <canvas
            ref={canvasRef}
            role="img"
            aria-label={`Page preview: ${caption}`}
            className="shadow-float ring-1 ring-line"
          />
        ) : (
          <span className="text-sm text-ink-3" role="status">
            Opening…
          </span>
        )}
      </div>
      <figcaption className="text-sm text-ink-2">{caption}</figcaption>
    </figure>
  )
}
