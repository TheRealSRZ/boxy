/**
 * Mermaid diagrams (```mermaid), drawn the way GitHub does. Mermaid is big,
 * so it loads only when a document has a diagram. Diagrams are shown as
 * images (an SVG in <img>), which can't run scripts or load anything.
 */

type Theme = 'light' | 'dark'

const MAX_SOURCE = 50_000

const cache = new Map<string, Promise<string>>()
let queue: Promise<unknown> = Promise.resolve()
let counter = 0

const key = (source: string, theme: Theme) => `${theme}\u0000${source}`

/** A diagram already drawn, if any (for printing and saving) */
export const drawn = new Map<string, string>()

export function cachedSvg(source: string, theme: Theme): string | undefined {
  return drawn.get(key(source, theme))
}

/** Draw a diagram to SVG text. Diagrams are drawn one at a time. */
export function renderDiagram(source: string, theme: Theme): Promise<string> {
  const k = key(source, theme)
  let job = cache.get(k)
  if (job) return job
  job = (queue = queue.catch(() => undefined).then(() => draw(source, theme))) as Promise<string>
  job.then(
    (svg) => drawn.set(k, svg),
    () => cache.delete(k),
  )
  cache.set(k, job)
  return job
}

async function draw(source: string, theme: Theme): Promise<string> {
  if (source.length > MAX_SOURCE) throw new Error('This diagram is too long to draw.')
  const { default: mermaid } = await import('mermaid')
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: theme === 'dark' ? 'dark' : 'default',
    // SVG text instead of HTML labels, so the picture looks right as an image
    htmlLabels: false,
    flowchart: { htmlLabels: false },
    fontFamily: "-apple-system, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif",
    maxTextSize: MAX_SOURCE,
  })
  const id = `boxy-mermaid-${++counter}`
  try {
    const { svg } = await mermaid.render(id, source)
    return svg
  } finally {
    // Mermaid leaves its scratch element behind when a diagram fails
    document.getElementById(id)?.remove()
    document.getElementById(`d${id}`)?.remove()
  }
}

/** SVG text → a data: address for an <img> */
export function svgDataUrl(svg: string): string {
  const bytes = new TextEncoder().encode(svg)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:image/svg+xml;base64,${btoa(binary)}`
}

/** Width and height an SVG asks for, so the image isn't blown up */
export function svgWidth(svg: string): number | undefined {
  const m = /<svg[^>]{0,2000}?\sstyle="[^"]{0,500}?max-width:\s*([\d.]+)px/.exec(svg)
  if (m) return Number(m[1])
  const w = /<svg[^>]{0,2000}?\swidth="([\d.]+)(px)?"/.exec(svg)
  return w ? Number(w[1]) : undefined
}
