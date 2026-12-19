import type { Element, Root } from 'hast'
import { toJsxRuntime, type Components } from 'hast-util-to-jsx-runtime'
import { toString } from 'hast-util-to-string'
import { Check, Copy, Globe, ImageOff, TriangleAlert } from 'lucide-react'
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ComponentProps,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { Fragment, jsx, jsxs } from 'react/jsx-runtime'
import { findAsset, findDoc, type Library } from './lib/files'
import { cachedSvg, renderDiagram, svgDataUrl, svgWidth } from './lib/mermaid'
import { scrollToId } from './lib/scroll'

export type DocTheme = 'light' | 'dark'

/** What links, images and diagrams in a document need from the page */
export interface DocContextValue {
  /** Path of the document being shown, for relative links */
  path: string
  library: Library
  theme: DocTheme
  diagrams: boolean
  webImages: boolean
  onAllowWebImages: () => void
  onOpenDoc: (path: string, hash: string) => void
  onMissing: (what: 'link' | 'image', target: string) => void
  onCopied: () => void
  /** A blob: address for a file, made once and freed when the files close */
  fileUrl: (file: File) => string
  /** The element the document is shown in, to find headings by id */
  root: () => HTMLElement | null
}

const DocContext = createContext<DocContextValue | null>(null)

function useDoc(): DocContextValue {
  const ctx = useContext(DocContext)
  if (!ctx) throw new Error('Document parts need a DocContext')
  return ctx
}

const WEB = /^(https?:|mailto:)/i

function DocLink({
  href,
  children,
  node: _node,
  ...rest
}: ComponentProps<'a'> & { node?: Element }) {
  const ctx = useDoc()
  if (!href) return <a {...rest}>{children}</a>
  if (href.startsWith('#')) {
    return (
      <a
        {...rest}
        href={href}
        onClick={(e) => {
          e.preventDefault()
          scrollToId(ctx.root(), href.slice(1))
        }}
      >
        {children}
      </a>
    )
  }
  if (WEB.test(href)) {
    return (
      <a {...rest} href={href} target="_blank" rel="noopener noreferrer nofollow">
        {children}
      </a>
    )
  }
  // A link to another file next to this one: open it here if it's a document
  function follow(e: MouseEvent | { preventDefault: () => void }) {
    e.preventDefault()
    const doc = findDoc(ctx.library, ctx.path, href!)
    const hash = href!.includes('#') ? href!.slice(href!.indexOf('#') + 1) : ''
    if (doc) ctx.onOpenDoc(doc.path, hash)
    else ctx.onMissing('link', href!)
  }
  return (
    <a
      {...rest}
      role="link"
      tabIndex={0}
      title={href}
      onClick={follow}
      onKeyDown={(e) => {
        if (e.key === 'Enter') follow(e)
      }}
    >
      {children}
    </a>
  )
}

const DATA_IMAGE = /^data:image\/(png|jpe?g|gif|webp|avif|bmp|x-icon|svg\+xml)[;,]/i

function DocImage({ src, alt, node: _node, ...rest }: ComponentProps<'img'> & { node?: Element }) {
  const ctx = useDoc()
  const [failed, setFailed] = useState(false)
  const source = typeof src === 'string' ? src : ''
  if (!source) return null
  const label = alt || source.split('/').pop() || 'image'

  if (DATA_IMAGE.test(source)) return <img {...rest} src={source} alt={alt ?? ''} />

  if (/^https?:/i.test(source)) {
    if (!ctx.webImages) {
      let site = ''
      try {
        site = new URL(source).hostname
      } catch {
        site = 'the web'
      }
      return (
        <button
          type="button"
          className="md-missing"
          onClick={ctx.onAllowWebImages}
          title={`Load images from other websites. ${site} would see that you opened this file.`}
        >
          <Globe aria-hidden="true" size={14} />
          <span>
            {alt ? `${alt}: ` : ''}image from {site}. Show web images
          </span>
        </button>
      )
    }
    if (failed)
      return (
        <span className="md-missing">
          <ImageOff aria-hidden="true" size={14} />
          {label} didn't load
        </span>
      )
    return (
      <img
        {...rest}
        src={source}
        alt={alt ?? ''}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    )
  }

  const file = findAsset(ctx.library, ctx.path, source)
  if (!file)
    return (
      <span className="md-missing" title={source}>
        <ImageOff aria-hidden="true" size={14} />
        {label} isn't open here. Open its folder to see it.
      </span>
    )
  return <img {...rest} src={ctx.fileUrl(file)} alt={alt ?? ''} />
}

function CopyButton({ text }: { text: string }) {
  const ctx = useDoc()
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!done) return
    const t = setTimeout(() => setDone(false), 1500)
    return () => clearTimeout(t)
  }, [done])
  return (
    <button
      type="button"
      className="md-code-copy"
      aria-label={done ? 'Copied' : 'Copy code'}
      title={done ? 'Copied' : 'Copy code'}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(
          () => {
            setDone(true)
            ctx.onCopied()
          },
          () => undefined,
        )
      }}
    >
      {done ? <Check aria-hidden="true" size={16} /> : <Copy aria-hidden="true" size={16} />}
    </button>
  )
}

function Diagram({ source, fallback }: { source: string; fallback: ReactNode }) {
  const { theme } = useDoc()
  const [state, setState] = useState<{ key: string; svg?: string; error?: string }>(() => ({
    key: `${theme}${source}`,
    svg: cachedSvg(source, theme),
  }))
  const k = `${theme}${source}`
  const current = state.key === k ? state : { key: k, svg: cachedSvg(source, theme) }

  useEffect(() => {
    if (cachedSvg(source, theme)) return
    let live = true
    renderDiagram(source, theme).then(
      (svg) => live && setState({ key: `${theme}${source}`, svg }),
      (e: unknown) =>
        live &&
        setState({
          key: `${theme}${source}`,
          error: e instanceof Error ? e.message : 'Mermaid could not read it.',
        }),
    )
    return () => {
      live = false
    }
  }, [source, theme])

  const url = useMemo(() => (current.svg ? svgDataUrl(current.svg) : ''), [current.svg])
  if (current.error)
    return (
      <div className="md-code">
        <p className="md-missing" role="note">
          <TriangleAlert aria-hidden="true" size={14} />
          This diagram has a mistake: {current.error.split('\n')[0].slice(0, 200)}
        </p>
        {fallback}
      </div>
    )
  if (!current.svg)
    return (
      <div className="md-diagram" aria-busy="true">
        <span className="md-missing">Drawing diagram…</span>
      </div>
    )
  const width = svgWidth(current.svg)
  return (
    <div className="md-diagram">
      <img src={url} alt="Diagram" width={width} />
    </div>
  )
}

function CodeBlock({ node, children, ...rest }: ComponentProps<'pre'> & { node?: Element }) {
  const ctx = useDoc()
  const code = node?.children.find(
    (c): c is Element => c.type === 'element' && c.tagName === 'code',
  )
  const classes = (code?.properties.className as string[] | undefined) ?? []
  const lang = classes.find((c) => c.startsWith('language-'))?.slice('language-'.length) ?? ''
  const text = code ? toString(code) : ''
  const pre = <pre {...rest}>{children}</pre>
  if (lang === 'mermaid' && ctx.diagrams) return <Diagram source={text} fallback={pre} />
  return (
    <div className="md-code">
      {pre}
      <div className="md-code-tools">
        {lang && lang !== 'math' && <span className="md-code-lang">{lang}</span>}
        <CopyButton text={text.replace(/\n$/, '')} />
      </div>
    </div>
  )
}

const components: Partial<Components> = {
  a: DocLink as Components['a'],
  img: DocImage as Components['img'],
  pre: CodeBlock as Components['pre'],
  // <picture><source srcset> could load web images without asking; the <img> inside is enough
  source: () => null,
}

/** The document itself. Rebuilt only when its tree changes. */
export function DocumentBody({
  tree,
  context,
  className,
  style,
}: {
  tree: Root
  context: DocContextValue
  className: string
  style?: CSSProperties
}) {
  const content = useMemo(
    () =>
      toJsxRuntime(tree, {
        Fragment,
        jsx,
        jsxs,
        components,
        passNode: true,
        ignoreInvalidStyle: true,
      }),
    [tree],
  )
  return (
    <DocContext.Provider value={context}>
      <div className={className} style={style}>
        {content}
      </div>
    </DocContext.Provider>
  )
}
