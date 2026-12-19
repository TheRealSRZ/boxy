import type { Element, Root } from 'hast'
import { toHtml } from 'hast-util-to-html'
import { toString } from 'hast-util-to-string'
import katex from 'katex'
import { visit } from 'unist-util-visit'
import { findAsset, type Library } from './files'
import { renderDiagram, svgDataUrl } from './mermaid'
import { ID_PREFIX } from './rehypeBoxy'

export interface ExportInput {
  tree: Root
  title: string
  css: string
  /** Classes and style of the document box, as shown on the page */
  bodyClass: string
  bodyStyle: string
  dark: boolean
  path: string
  library: Library
  diagrams: boolean
  hasMath: boolean
}

/** Maths needs KaTeX's styles and fonts; the saved file links to them */
const KATEX_CSS = `https://cdn.jsdelivr.net/npm/katex@${katex.version}/dist/katex.min.css`

async function dataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('read failed'))
    reader.readAsDataURL(file)
  })
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/**
 * One HTML file that looks like the page: the styles, pictures opened with
 * the document (as data), and diagrams drawn as images.
 */
export async function buildHtml(input: ExportInput): Promise<string> {
  const tree = structuredClone(input.tree)
  const jobs: Promise<void>[] = []
  const ids = new Set<string>()
  visit(tree, 'element', (el) => {
    if (typeof el.properties.id === 'string') ids.add(el.properties.id)
  })

  visit(tree, 'element', (el, index, parent) => {
    if (el.tagName === 'img' && typeof el.properties.src === 'string') {
      const src = el.properties.src
      if (!/^(https?|data):/i.test(src)) {
        const file = findAsset(input.library, input.path, src)
        if (file)
          jobs.push(
            dataUrl(file).then((url) => {
              el.properties.src = url
            }),
          )
      }
    }
    if (el.tagName === 'a' && typeof el.properties.href === 'string') {
      const href = el.properties.href
      // Ids in the file keep GitHub's prefix, so in-page links point at it
      if (href.startsWith('#') && ids.has(`${ID_PREFIX}${href.slice(1)}`))
        el.properties.href = `#${ID_PREFIX}${href.slice(1)}`
    }
    if (el.tagName === 'source') {
      parent?.children.splice(index!, 1)
      return index
    }
    if (input.diagrams && el.tagName === 'pre' && parent && index !== undefined) {
      const code = el.children.find(
        (c): c is Element => c.type === 'element' && c.tagName === 'code',
      )
      const cls = (code?.properties.className as string[] | undefined) ?? []
      if (code && cls.includes('language-mermaid')) {
        const source = toString(code)
        jobs.push(
          renderDiagram(source, input.dark ? 'dark' : 'light').then(
            (svg) => {
              parent.children[index] = {
                type: 'element',
                tagName: 'div',
                properties: { className: ['md-diagram'] },
                children: [
                  {
                    type: 'element',
                    tagName: 'img',
                    properties: { src: svgDataUrl(svg), alt: 'Diagram' },
                    children: [],
                  },
                ],
              }
            },
            () => undefined,
          ),
        )
      }
    }
  })
  await Promise.all(jobs)

  const body = toHtml(tree)
  return `<!doctype html>
<html lang="en"${input.dark ? ' class="dark"' : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Boxy Markdown viewer">
<title>${escapeHtml(input.title)}</title>
${input.hasMath ? `<link rel="stylesheet" href="${KATEX_CSS}">\n` : ''}<style>
html { background: ${input.dark ? '#0d1117' : '#ffffff'}; }
body { margin: 0; padding: 32px 16px; }
.md-body { margin: 0 auto; }
${input.css}
</style>
</head>
<body>
<article class="${escapeHtml(input.bodyClass)}" style="${escapeHtml(input.bodyStyle)}">
${body}
</article>
</body>
</html>
`
}
