import type {
  Blockquote,
  Emphasis,
  Nodes,
  Paragraph,
  Parent,
  PhrasingContent,
  Root,
  RootContent,
  Table,
  TableRow,
  Text,
} from 'mdast'
import type { ContainerDirective, LeafDirective, TextDirective } from 'mdast-util-directive'
import { findAndReplace } from 'mdast-util-find-and-replace'
import type { VFile } from 'vfile'
import { parse as parseYaml } from 'yaml'
import { colourFromAttributes, colourProps, paletteName, type PaletteName } from './palette'

type Directive = TextDirective | LeafDirective | ContainerDirective

/** Callout types: GitHub's five, then the ones Boxy adds */
export const GITHUB_ALERTS = ['note', 'tip', 'important', 'warning', 'caution'] as const
export const BOXY_ALERTS = ['success', 'question', 'example'] as const
type AlertType = (typeof GITHUB_ALERTS)[number] | (typeof BOXY_ALERTS)[number]

const ALERT_ALIASES: Record<string, AlertType> = {
  info: 'note',
  hint: 'tip',
  danger: 'caution',
  error: 'caution',
  check: 'success',
  done: 'success',
  faq: 'question',
  help: 'question',
}

function alertType(word: string, boxy: boolean): AlertType | undefined {
  const w = word.toLowerCase()
  if ((GITHUB_ALERTS as readonly string[]).includes(w)) return w as AlertType
  if (!boxy) return undefined
  if ((BOXY_ALERTS as readonly string[]).includes(w)) return w as AlertType
  return Object.hasOwn(ALERT_ALIASES, w) ? ALERT_ALIASES[w] : undefined
}

export const ALERT_TITLES: Record<AlertType, string> = {
  note: 'Note',
  tip: 'Tip',
  important: 'Important',
  warning: 'Warning',
  caution: 'Caution',
  success: 'Success',
  question: 'Question',
  example: 'Example',
}

/** What a document's front matter set, for the page around it */
export interface FrontMatter {
  title?: string
  accent?: PaletteName
}

const TEXT_DIRECTIVES = new Set([
  'color',
  'colour',
  'mark',
  'highlight',
  'badge',
  'kbd',
  'progress',
])

function isKnownDirective(node: Directive): boolean {
  if (node.type === 'textDirective')
    return TEXT_DIRECTIVES.has(node.name) || paletteName(node.name) !== undefined
  if (node.type === 'leafDirective') return node.name === 'toc'
  return node.name === 'box' || alertType(node.name, true) !== undefined
}

const text = (value: string): Text => ({ type: 'text', value })

function slice(source: string, from?: number, to?: number): string {
  return from === undefined || to === undefined ? '' : source.slice(from, to)
}

/**
 * Put a directive Boxy doesn't know back to the text it was written as, so
 * "10:30" or "Note:this" read the same as on GitHub. What was inside its
 * [label] keeps its formatting.
 */
function restore(node: Directive, source: string): RootContent[] {
  const start = node.position?.start.offset
  const end = node.position?.end.offset
  if (node.type === 'textDirective') {
    const kids = node.children
    if (kids.length === 0) return [text(slice(source, start, end))]
    const firstStart = kids[0].position?.start.offset
    const lastEnd = kids[kids.length - 1].position?.end.offset
    if (firstStart === undefined || lastEnd === undefined) return [text(slice(source, start, end))]
    return [
      text(slice(source, start, firstStart)),
      ...(kids as RootContent[]),
      text(slice(source, lastEnd, end)),
    ]
  }
  if (node.type === 'leafDirective') {
    return [{ type: 'paragraph', children: [text(slice(source, start, end))] }]
  }
  // A container: its first line, what's inside, then the closing fence
  const firstLine = slice(source, start, end).split(/\r?\n/, 1)[0]
  const closing = /\n\s*(:{3,})\s*$/.exec(slice(source, start, end))
  return [
    { type: 'paragraph', children: [text(firstLine)] },
    ...(node.children.filter(
      (c) => !(c.data as { directiveLabel?: boolean })?.directiveLabel,
    ) as RootContent[]),
    ...(closing ? [{ type: 'paragraph', children: [text(closing[1])] } as Paragraph] : []),
  ]
}

/** Join neighbouring text nodes, so `:smile` + `:` can become an emoji again */
function mergeText(parent: Parent) {
  const out: RootContent[] = []
  for (const child of parent.children as RootContent[]) {
    const last = out[out.length - 1]
    if (child.type === 'text' && last?.type === 'text') {
      last.value += child.value
      if (last.position && child.position) last.position.end = child.position.end
    } else out.push(child)
  }
  parent.children = out as Parent['children']
}

function walkRestore(parent: Parent, source: string, keepKnown: boolean) {
  let changed = false
  const out: RootContent[] = []
  for (const child of parent.children as RootContent[]) {
    if ('children' in child) walkRestore(child as Parent, source, keepKnown)
    if (
      child.type === 'textDirective' ||
      child.type === 'leafDirective' ||
      child.type === 'containerDirective'
    ) {
      if (!keepKnown || !isKnownDirective(child)) {
        out.push(...restore(child, source))
        changed = true
        continue
      }
    }
    out.push(child)
  }
  if (changed) {
    parent.children = out as Parent['children']
    mergeText(parent)
  }
}

/**
 * Runs first: directives Boxy doesn't use go back to plain text. With Boxy
 * Markdown turned off, every directive does.
 */
export function remarkRestoreDirectives(options: { keepKnown: boolean }) {
  return (tree: Root, file: VFile) => walkRestore(tree, String(file.value), options.keepKnown)
}

/** An mdast node remark-rehype turns into any element we name */
function element(
  tagName: string,
  properties: Record<string, unknown>,
  children: PhrasingContent[],
): Emphasis {
  return { type: 'emphasis', children, data: { hName: tagName, hProperties: properties } as never }
}

function block(
  tagName: string,
  properties: Record<string, unknown>,
  children: RootContent[],
): Blockquote {
  return {
    type: 'blockquote',
    children: children as Blockquote['children'],
    data: { hName: tagName, hProperties: properties } as never,
  }
}

function labelText(node: TextDirective): string {
  return node.children.map((c) => ('value' in c ? c.value : '')).join('')
}

function convertText(node: TextDirective): PhrasingContent {
  const attrs = node.attributes ?? {}
  const name = node.name
  const named = paletteName(name)
  if (named) return element('span', colourProps({ name: named }, ['boxy-text']), node.children)
  switch (name) {
    case 'color':
    case 'colour':
      return element('span', colourProps(colourFromAttributes(attrs), ['boxy-text']), node.children)
    case 'mark':
    case 'highlight':
      return element('mark', colourProps(colourFromAttributes(attrs), ['boxy-mark']), node.children)
    case 'badge':
      return element(
        'span',
        colourProps(colourFromAttributes(attrs), ['boxy-badge']),
        node.children,
      )
    case 'kbd':
      return element('kbd', {}, node.children)
    case 'progress': {
      const raw = attrs.value ?? attrs.v ?? labelText(node).match(/(\d+(?:\.\d+)?)\s*%/)?.[1] ?? ''
      const value = Math.max(0, Math.min(100, Number.parseFloat(raw) || 0))
      const colour = colourFromAttributes(attrs)
      const label = node.children.length > 0 ? node.children : [text(`${Math.round(value)}%`)]
      const props = colourProps(colour, ['boxy-progress'])
      return element('span', props, [
        element(
          'span',
          { className: ['boxy-progress-track'], dataBoxyValue: String(Math.round(value)) },
          [element('span', { className: ['boxy-progress-fill'] }, [])],
        ),
        element('span', { className: ['boxy-progress-label'] }, label),
      ])
    }
  }
  return text(name)
}

function alertBlock(type: AlertType, title: PhrasingContent[] | null, body: RootContent[]) {
  return block('div', { className: ['markdown-alert', `markdown-alert-${type}`] }, [
    {
      type: 'paragraph',
      children: title && title.length > 0 ? title : [text(ALERT_TITLES[type])],
      data: { hProperties: { className: ['markdown-alert-title'] } } as never,
    },
    ...body,
  ])
}

function convertContainer(node: ContainerDirective): RootContent {
  const labelNode = node.children.find(
    (c) => (c.data as { directiveLabel?: boolean } | undefined)?.directiveLabel,
  ) as Paragraph | undefined
  const body = node.children.filter((c) => c !== labelNode) as RootContent[]
  if (node.name === 'box') {
    const colour = colourFromAttributes(node.attributes)
    return block('div', colourProps(colour, ['boxy-box']), [
      ...(labelNode
        ? [
            {
              type: 'paragraph',
              children: labelNode.children,
              data: { hProperties: { className: ['boxy-box-title'] } } as never,
            } as Paragraph,
          ]
        : []),
      ...body,
    ])
  }
  const type = alertType(node.name, true)!
  return alertBlock(type, labelNode?.children ?? null, body)
}

const ALERT_MARK = /^\[!([a-z]+)\]([^\n]*)(\n|$)/i

/** GitHub alerts: a quote that starts with [!NOTE], [!TIP]… on its own line */
function convertAlert(node: Blockquote, boxy: boolean): RootContent | undefined {
  const first = node.children[0]
  if (first?.type !== 'paragraph') return undefined
  const lead = first.children[0]
  if (lead?.type !== 'text') return undefined
  const m = ALERT_MARK.exec(lead.value)
  if (!m) return undefined
  const type = alertType(m[1], boxy)
  if (!type) return undefined
  const titleText = m[2].trim()
  // GitHub wants nothing else on the marker's line; a title there is Boxy's addition
  if (titleText && !boxy) return undefined
  // GitHub also needs something inside the alert
  const restText = lead.value.slice(m[0].length)
  const restKids = [
    ...(restText ? [text(restText)] : []),
    ...first.children.slice(1),
  ] as PhrasingContent[]
  if (!m[3] && restKids.length > 0) return undefined
  // Drop a line break right after the marker line
  if (restKids[0]?.type === 'break') restKids.shift()
  const body: RootContent[] = [
    ...(restKids.length > 0 ? [{ ...first, children: restKids } as Paragraph] : []),
    ...(node.children.slice(1) as RootContent[]),
  ]
  if (body.length === 0 && !boxy) return undefined
  return alertBlock(type, titleText ? [text(titleText)] : null, body)
}

function frontMatterTable(data: Record<string, unknown>): Table {
  const keys = Object.keys(data).slice(0, 50)
  const cell = (v: unknown) => {
    const s =
      v === null || v === undefined
        ? ''
        : typeof v === 'object'
          ? JSON.stringify(v)
          : String(v as string | number | boolean)
    return {
      type: 'tableCell' as const,
      children: [text(s.length > 500 ? `${s.slice(0, 500)}…` : s)],
    }
  }
  const head: TableRow = { type: 'tableRow', children: keys.map((k) => cell(k)) }
  const row: TableRow = { type: 'tableRow', children: keys.map((k) => cell(data[k])) }
  return {
    type: 'table',
    align: keys.map(() => null),
    children: [head, row],
    data: { hProperties: { className: ['boxy-frontmatter'] } } as never,
  }
}

const MAX_FRONT_MATTER = 20_000

/** Read YAML front matter and show it as a table, the way GitHub does */
function convertFrontMatter(value: string, file: VFile, show: boolean): RootContent | undefined {
  let data: unknown
  try {
    data = value.length > MAX_FRONT_MATTER ? undefined : parseYaml(value, { maxAliasCount: 20 })
  } catch {
    data = undefined
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return show
      ? {
          type: 'code',
          lang: 'yaml',
          value,
        }
      : undefined
  }
  const record = data as Record<string, unknown>
  const fm: FrontMatter = {}
  if (typeof record.title === 'string') fm.title = record.title
  const accent = paletteName(
    typeof record.accent === 'string'
      ? record.accent
      : typeof record.color === 'string'
        ? record.color
        : undefined,
  )
  if (accent) fm.accent = accent
  file.data.frontMatter = fm
  if (!show || Object.keys(record).length === 0) return undefined
  return frontMatterTable(record)
}

declare module 'vfile' {
  interface DataMap {
    frontMatter: FrontMatter
  }
}

/** Boxy's additions to Markdown, plus GitHub alerts and front matter */
export function remarkBoxy(options: { boxy: boolean; showFrontMatter: boolean }) {
  const { boxy } = options
  return (tree: Root, file: VFile) => {
    const walk = (parent: Parent) => {
      const kids = parent.children as RootContent[]
      for (let i = 0; i < kids.length; i++) {
        const node = kids[i]
        if ('children' in node) walk(node as Parent)
        let next: RootContent | undefined
        if (node.type === 'textDirective') next = convertText(node)
        else if (node.type === 'containerDirective') next = convertContainer(node)
        else if (node.type === 'leafDirective' && node.name === 'toc')
          next = {
            type: 'paragraph',
            children: [],
            data: { hName: 'nav', hProperties: { className: ['boxy-toc'] } } as never,
          }
        else if (node.type === 'blockquote') next = convertAlert(node, boxy)
        else if (node.type === 'yaml') {
          next = convertFrontMatter(node.value, file, options.showFrontMatter)
          if (!next) {
            kids.splice(i, 1)
            i--
            continue
          }
        }
        if (next) kids[i] = next
      }
    }
    walk(tree)

    if (boxy) {
      // ==highlighted text==, as in Obsidian and Typora
      findAndReplace(tree as Nodes, [
        /==(?=[^\s=])([^=\n]*[^\s=])==/g,
        (_: string, inner: string) => element('mark', { className: ['boxy-mark'] }, [text(inner)]),
      ])
    }
  }
}
