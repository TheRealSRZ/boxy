import GithubSlugger from 'github-slugger'
import type { Element, ElementContent, Root } from 'hast'
import { toString } from 'hast-util-to-string'
import { visit } from 'unist-util-visit'
import type { VFile } from 'vfile'

export interface Heading {
  depth: number
  text: string
  /** Element id, user-content-<slug> */
  id: string
}

declare module 'vfile' {
  interface DataMap {
    headings: Heading[]
  }
}

const HEADING = /^h([1-6])$/

/** The same prefix GitHub puts in front of ids from a document */
export const ID_PREFIX = 'user-content-'

const classes = (el: Element): string[] => {
  const c: unknown = el.properties.className
  return Array.isArray(c) ? c.map(String) : typeof c === 'string' ? c.split(' ') : []
}

const COLOUR_FN = /^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla|oklch|oklab|lab|lch)\([^()]{1,60}\))$/i

/**
 * Runs after sanitising, so what it adds is trusted:
 * - heading ids like GitHub's (user-content-<slug>) and the outline
 * - ::toc filled with the outline
 * - colours from {#hex} and progress widths turned into styles
 * - a swatch beside inline code that is a colour, like `#0a776d`
 */
export function rehypeBoxy(options: { boxy: boolean }) {
  return (tree: Root, file: VFile) => {
    const slugger = new GithubSlugger()
    const headings: Heading[] = []
    const tocs: Element[] = []

    visit(tree, 'element', (el, _index, parent) => {
      const m = HEADING.exec(el.tagName)
      // GitHub's hidden "Footnotes" heading stays out of the outline
      if (m && !classes(el).includes('sr-only')) {
        const text = toString(el).trim()
        // A heading with its own (already prefixed) id keeps it
        const own = typeof el.properties.id === 'string' ? el.properties.id : ''
        const id = own || `${ID_PREFIX}${slugger.slug(text)}`
        el.properties.id = id
        headings.push({ depth: Number(m[1]), text, id })
        return
      }
      const cls = classes(el)
      if (el.tagName === 'nav' && cls.includes('boxy-toc')) {
        tocs.push(el)
        return
      }
      const hex = el.properties.dataBoxyColor
      if (typeof hex === 'string') el.properties.style = `--c: ${hex}`
      const value = el.properties.dataBoxyValue
      if (typeof value === 'string') el.properties.style = `--value: ${Number(value)}%`

      if (
        options.boxy &&
        el.tagName === 'code' &&
        !(parent && parent.type === 'element' && parent.tagName === 'pre')
      ) {
        const value = toString(el).trim()
        if (COLOUR_FN.test(value) && isColour(value)) {
          el.children.push({
            type: 'element',
            tagName: 'span',
            properties: {
              className: ['boxy-swatch'],
              style: `background-color: ${value}`,
              ariaHidden: 'true',
            },
            children: [],
          })
        }
      }
    })

    for (const nav of tocs) {
      nav.properties.ariaLabel = 'Contents'
      nav.children = [tocList(headings.filter((h) => h.depth <= 3))]
    }
    file.data.headings = headings
  }
}

/** Accept only what the browser parses as a colour (no url(), no var()) */
function isColour(value: string): boolean {
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function')
    return /^#[0-9a-f]{3,8}$/i.test(value)
  return CSS.supports('color', value)
}

function tocList(headings: Heading[]): Element {
  const top = Math.min(...headings.map((h) => h.depth), 6)
  const items: ElementContent[] = headings.map((h) => ({
    type: 'element',
    tagName: 'li',
    properties: { className: [`boxy-toc-${Math.min(h.depth - top, 3)}`] },
    children: [
      {
        type: 'element',
        tagName: 'a',
        properties: { href: `#${h.id.slice(ID_PREFIX.length)}` },
        children: [{ type: 'text', value: h.text }],
      },
    ],
  }))
  return { type: 'element', tagName: 'ul', properties: {}, children: items }
}
