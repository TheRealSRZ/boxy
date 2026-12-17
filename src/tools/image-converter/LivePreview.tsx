import { useEffect, useRef, useState } from 'react'
import { useToast } from '../../components/toastContext'
import { decodeImage, type Decoded } from '../../lib/imageDecode'
import { render } from './encode'
import {
  FORMATS,
  inputKind,
  parseSizeList,
  plan,
  resolveFormat,
  type EncodableFormat,
  type ImageOptions,
} from './logic'

const MAX = 560

/**
 * Shows the selected image with every setting applied, redrawn as settings change.
 * The real conversion happens only when the user presses Convert.
 */
export function LivePreview({
  file,
  options,
  support,
}: {
  file: File
  options: ImageOptions
  support: Record<EncodableFormat, boolean>
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [decoded, setDecoded] = useState<{ file: File; d: Decoded; ignore: boolean } | null>(null)
  // Errors are kept with the file they belong to, so picking another file clears them
  const [failure, setFailure] = useState<{ file: File; message: string } | null>(null)
  const [info, setInfo] = useState('')
  const ignore = options.advanced.ignoreOrientation
  const notify = useToast()

  useEffect(() => {
    let live = true
    let opened: Decoded | undefined
    decodeImage(file, ignore)
      .then((d) => {
        opened = d
        if (live) setDecoded({ file, d, ignore })
        else d.close()
      })
      .catch((e: unknown) => {
        if (live)
          setFailure({
            file,
            message: e instanceof Error ? e.message : "This image couldn't be opened.",
          })
      })
    return () => {
      live = false
      opened?.close()
    }
  }, [file, ignore])

  const error = failure?.file === file ? failure.message : null

  // Pop up a message once for each file that can't be previewed
  useEffect(() => {
    if (!error) return
    notify({
      kind: 'error',
      id: `preview-${file.name}`,
      title: `Can't preview ${file.name}`,
      detail: `${error} It may be damaged, or a kind of image this browser can't read.`,
    })
  }, [error, file, notify])
  const current = decoded && decoded.file === file && decoded.ignore === ignore ? decoded.d : null

  useEffect(() => {
    if (!current) return
    const t = setTimeout(() => {
      const el = canvasRef.current
      if (!el) return
      const format = resolveFormat(options.format, current.kind, (f) => support[f])
      const width = format === 'ico' ? undefined : parseSizeList(options.advanced.extraWidths)[0]
      const o = current.vector
        ? { ...options, advanced: { ...options.advanced, noEnlarge: false } }
        : options
      const p = plan(current.width, current.height, o, width)
      const scale = Math.min(1, MAX / Math.max(p.outW, p.outH))
      try {
        const out = render(current, options, format, width, scale)
        el.width = out.width
        el.height = out.height
        el.getContext('2d')?.drawImage(out, 0, 0)
        setFailure(null)
        const size =
          format === 'ico'
            ? `${parseSizeList(options.advanced.icoSizes, 256).join(', ') || '16, 32, 48, 256'} px icon`
            : `${p.outW} × ${p.outH}`
        setInfo(
          `${size} ${FORMATS[format].label} · from ${current.width} × ${current.height} ${inputKind(file.name, file.type).toUpperCase()}`,
        )
      } catch (e) {
        setFailure({
          file,
          message: e instanceof Error ? e.message : "The preview couldn't be drawn.",
        })
      }
    }, 120)
    return () => clearTimeout(t)
  }, [current, options, support, file])

  return (
    <figure className="space-y-2">
      <div className="flex min-h-36 items-center justify-center rounded-lg border border-line bg-sunken p-2">
        {error && <p className="p-4 text-center text-sm font-medium text-danger">{error}</p>}
        <canvas
          ref={canvasRef}
          aria-label={`Preview of ${file.name} with the current settings`}
          // A checkerboard behind the picture shows which parts are transparent
          style={{
            backgroundImage:
              'repeating-conic-gradient(rgb(161 161 170 / 0.3) 0% 25%, transparent 0% 50%)',
            backgroundSize: '16px 16px',
          }}
          className={`max-h-72 max-w-full object-contain ${error ? 'hidden' : current ? '' : 'invisible'}`}
        />
      </div>
      <figcaption className="text-sm text-ink-2" aria-live="polite">
        {error ? '' : current ? info : 'Opening…'}
      </figcaption>
    </figure>
  )
}
