import 'katex/dist/katex.min.css'
import './markdown.css'
import markdownCss from './markdown.css?raw'
import {
  BookOpenText,
  Code,
  Eye,
  FileCode2,
  FileDown,
  FileText,
  FolderOpen,
  Globe,
  PencilLine,
  Printer,
  Save,
  X,
} from 'lucide-react'
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react'
import { createPortal, flushSync } from 'react-dom'
import { toString } from 'hast-util-to-string'
import { visit } from 'unist-util-visit'
import type { Element } from 'hast'
import { DropZone } from '../../components/DropZone'
import { SettingsArea, SidePanel, StaleNote, Workspace } from '../../components/ToolLayout'
import type { SettingsTab } from '../../components/SettingsTabs'
import { useToast } from '../../components/toastContext'
import { downloadBlob } from '../../lib/download'
import { formatBytes } from '../../lib/format'
import { primaryButton, secondaryButton, smallButton, textButton } from '../../lib/formStyles'
import { DocumentBody, type DocContextValue, type DocTheme } from './Document'
import { scrollToId } from './lib/scroll'
import { EditorView } from './EditorView'
import guide from './guide.md?raw'
import {
  ACCEPT,
  addFiles,
  emptyLibrary,
  isEdited,
  readDoc,
  textStats,
  textToSave,
  TooBigError,
  MAX_TEXT_BYTES,
  type Doc,
  type Library,
} from './lib/files'
import { buildHtml } from './lib/exportHtml'
import { renderDiagram } from './lib/mermaid'
import { renderMarkdown, type Rendered } from './lib/pipeline'
import { countAdvanced, DEFAULT_OPTIONS, type ViewOptions } from './options'
import { Outline } from './Outline'
import { AdvancedPanel, BasicPanel } from './SettingsPanels'
import { SourceView } from './SourceView'

type View = 'preview' | 'source' | 'edit'

const GUIDE_PATH = 'Boxy Markdown guide.md'

/** Light or dark, following the .dark class Boxy puts on <html> */
function useSiteDark(): boolean {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  useEffect(() => {
    const html = document.documentElement
    const observer = new MutationObserver(() => setDark(html.classList.contains('dark')))
    observer.observe(html, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])
  return dark
}

const WIDTH: Record<ViewOptions['width'], string> = {
  narrow: '44rem',
  normal: '52rem',
  full: 'none',
}

function bodyLook(options: ViewOptions, rendered: Rendered | null, theme: DocTheme | 'site') {
  const a = options.advanced
  const className = [
    'md-body',
    `md-font-${options.font}`,
    theme === 'light' ? 'md-light' : theme === 'dark' ? 'md-dark' : '',
    a.wrapCode ? 'md-wrap-code' : '',
    a.boxy && rendered?.frontMatter.accent ? `md-accent-${rendered.frontMatter.accent}` : '',
  ]
    .filter(Boolean)
    .join(' ')
  const style: CSSProperties = {
    fontSize: `${(16 * options.size) / 100}px`,
    maxWidth: WIDTH[options.width],
  }
  return { className, style }
}

/** Sources of ```mermaid blocks, to draw them before printing or saving */
function diagramSources(rendered: Rendered): string[] {
  const out: string[] = []
  visit(rendered.tree, 'element', (el: Element) => {
    const cls = el.properties.className
    if (el.tagName === 'code' && Array.isArray(cls) && cls.includes('language-mermaid'))
      out.push(toString(el))
  })
  return out
}

const fileTitle = (doc: Doc) => doc.name.replace(/\.[^.]+$/, '') || 'Document'

export default function MarkdownViewer() {
  const notify = useToast()
  const [library, setLibrary] = useState<Library>(emptyLibrary)
  const [current, setCurrent] = useState<string | null>(null)
  const [view, setView] = useState<View>('preview')
  const [options, setOptions] = useState<ViewOptions>(DEFAULT_OPTIONS)
  const [tab, setTab] = useState<SettingsTab>('basic')
  const [webAllowed, setWebAllowed] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [closing, setClosing] = useState<'one' | 'all' | null>(null)
  const [busy, setBusy] = useState<'html' | 'print' | null>(null)
  const siteDark = useSiteDark()
  const docRef = useRef<HTMLDivElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)
  const pendingHash = useRef('')

  // One blob: address per opened image, freed when the files close
  const urls = useRef(new Map<File, string>())
  const fileUrl = useCallback((file: File) => {
    let url = urls.current.get(file)
    if (!url) {
      url = URL.createObjectURL(file)
      urls.current.set(file, url)
    }
    return url
  }, [])
  const freeUrls = useCallback(() => {
    for (const url of urls.current.values()) URL.revokeObjectURL(url)
    urls.current.clear()
  }, [])
  useEffect(() => freeUrls, [freeUrls])

  const doc = library.docs.find((d) => d.path === current) ?? null
  const adv = options.advanced
  const theme: DocTheme = options.theme === 'site' ? (siteDark ? 'dark' : 'light') : options.theme
  const anyEdited = library.docs.some(isEdited)

  // Read a document's text the first time it's shown
  useEffect(() => {
    if (!doc || doc.text !== undefined) return
    let live = true
    readDoc(doc).then(
      (read) => {
        if (!live) return
        setLibrary((lib) => ({
          ...lib,
          docs: lib.docs.map((d) => (d.path === read.path ? read : d)),
        }))
      },
      (e: unknown) => {
        if (!live) return
        notify({
          kind: 'error',
          id: 'mv-read',
          title: `Couldn't open ${doc.name}`,
          detail:
            e instanceof TooBigError
              ? `It's over ${formatBytes(MAX_TEXT_BYTES)}, too big to show here. Open it in a code editor instead.`
              : 'The file may have moved or been deleted. Choose it again.',
        })
        setLibrary((lib) => ({ ...lib, docs: lib.docs.filter((d) => d.path !== doc.path) }))
        setCurrent(null)
      },
    )
    return () => {
      live = false
    }
  }, [doc, notify])

  // Warn before leaving with unsaved edits
  useEffect(() => {
    if (!anyEdited) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [anyEdited])

  const text = doc?.text
  const deferredText = useDeferredValue(text)
  const rendered = useMemo<Rendered | null>(() => {
    if (deferredText === undefined) return null
    return renderMarkdown(deferredText, {
      boxy: adv.boxy,
      breaks: adv.breaks,
      math: adv.math,
      emoji: adv.emoji,
      highlight: adv.highlight,
      frontMatter: adv.frontMatter,
    })
  }, [deferredText, adv.boxy, adv.breaks, adv.math, adv.emoji, adv.highlight, adv.frontMatter])

  // After following a link to another document, go to the heading it named
  useEffect(() => {
    if (!rendered || !pendingHash.current) return
    const hash = pendingHash.current
    pendingHash.current = ''
    requestAnimationFrame(() => scrollToId(docRef.current, hash))
  }, [rendered])

  function open(files: File[]) {
    const result = addFiles(library, files)
    if (result.added === 0) {
      if (result.library.assets.size > library.assets.size) {
        setLibrary(result.library)
        notify({
          kind: 'success',
          id: 'mv-open',
          title: 'Added the pictures',
          detail: 'Documents that point to them now show them.',
        })
      } else
        notify({
          kind: 'warning',
          id: 'mv-open',
          title: 'No Markdown files there',
          detail: 'Choose files ending in .md, .markdown or .txt, or a folder that has them.',
        })
      return
    }
    setLibrary(result.library)
    if (result.first) {
      setCurrent(result.first)
      setView('preview')
    }
    if (result.tooMany)
      notify({
        kind: 'warning',
        id: 'mv-many',
        title: 'Some files were left out',
        detail: 'That folder has more files than Boxy opens at once. Open a smaller folder.',
      })
  }

  function openNew(name: string, body: string, startView: View) {
    let path = name
    for (let n = 2; library.docs.some((d) => d.path === path); n++)
      path = name.replace(/(\.md)$/, ` (${n})$1`)
    const fresh: Doc = { path, name: path, text: body, original: name === GUIDE_PATH ? body : '' }
    setLibrary((lib) => ({ ...lib, docs: [...lib.docs, fresh] }))
    setCurrent(path)
    setView(startView)
  }

  function openGuide() {
    if (library.docs.some((d) => d.path === GUIDE_PATH)) setCurrent(GUIDE_PATH)
    else openNew(GUIDE_PATH, guide, 'preview')
    setView('preview')
  }

  // Paste text anywhere on the empty page to read it
  const empty = library.docs.length === 0
  useEffect(() => {
    if (!empty) return
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, [contenteditable="true"]')) return
      const pasted = e.clipboardData?.getData('text/plain') ?? ''
      if (!pasted.trim()) return
      e.preventDefault()
      const fresh: Doc = { path: 'Pasted.md', name: 'Pasted.md', text: pasted, original: '' }
      setLibrary((lib) => ({ ...lib, docs: [fresh] }))
      setCurrent('Pasted.md')
      setView('preview')
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [empty])

  function setText(next: string) {
    if (!doc) return
    setLibrary((lib) => ({
      ...lib,
      docs: lib.docs.map((d) => (d.path === doc.path ? { ...d, text: next } : d)),
    }))
  }

  function saveMd(target = doc) {
    if (!target) return
    const name = /\.[a-z]+$/i.test(target.name) ? target.name : `${target.name}.md`
    downloadBlob(new Blob([textToSave(target)], { type: 'text/markdown;charset=utf-8' }), name)
    // Saved: what's in the box is now the file's content
    setLibrary((lib) => ({
      ...lib,
      docs: lib.docs.map((d) => (d.path === target.path ? { ...d, original: d.text } : d)),
    }))
    notify({
      kind: 'success',
      id: 'mv-save',
      title: `Saved ${name}`,
      detail: 'Find it in your Downloads folder. The original file is unchanged.',
    })
  }

  function closeDoc(force = false) {
    if (!doc) return
    if (!force && isEdited(doc)) {
      setClosing('one')
      return
    }
    setClosing(null)
    const rest = library.docs.filter((d) => d.path !== doc.path)
    setLibrary({ ...library, docs: rest })
    setCurrent(rest[0]?.path ?? null)
    if (rest.length === 0) {
      freeUrls()
      setLibrary(emptyLibrary())
    }
  }

  function closeAll(force = false) {
    if (!force && anyEdited) {
      setClosing('all')
      return
    }
    setClosing(null)
    freeUrls()
    setLibrary(emptyLibrary())
    setCurrent(null)
    setWebAllowed(false)
  }

  const look = bodyLook(options, rendered, options.theme === 'site' ? 'site' : theme)

  async function saveHtml() {
    if (!doc || !rendered) return
    setBusy('html')
    try {
      const html = await buildHtml({
        tree: rendered.tree,
        title: rendered.frontMatter.title || fileTitle(doc),
        css: markdownCss,
        bodyClass: look.className.replace(/\s?md-(light|dark)\b/, ''),
        bodyStyle: `font-size: ${look.style.fontSize}; max-width: ${look.style.maxWidth}`,
        dark: theme === 'dark',
        path: doc.path,
        library,
        diagrams: adv.diagrams,
        hasMath: rendered.hasMath,
      })
      downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `${fileTitle(doc)}.html`)
      notify({
        kind: 'success',
        id: 'mv-save',
        title: `Saved ${fileTitle(doc)}.html`,
        detail: 'It opens in any browser and keeps the colours. Pictures you opened are inside it.',
      })
    } catch {
      notify({
        kind: 'error',
        id: 'mv-save',
        title: "Couldn't save the HTML file",
        detail: 'Try again. If a picture is very large, open the document without it.',
      })
    } finally {
      setBusy(null)
    }
  }

  // Print just the document, in light colours
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true))
    const after = () => setPrinting(false)
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    return () => {
      window.removeEventListener('beforeprint', before)
      window.removeEventListener('afterprint', after)
    }
  }, [])

  async function print() {
    if (!rendered) return
    setBusy('print')
    try {
      if (adv.diagrams) {
        const jobs = diagramSources(rendered).map((s) => renderDiagram(s, 'light').catch(() => ''))
        await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, 15_000))])
      }
    } finally {
      setBusy(null)
    }
    flushSync(() => setPrinting(true))
    requestAnimationFrame(() => window.print())
  }

  const context: DocContextValue = useMemo(
    () => ({
      path: doc?.path ?? '',
      library,
      theme,
      diagrams: adv.diagrams,
      webImages: adv.webImages || webAllowed,
      onAllowWebImages: () => setWebAllowed(true),
      onOpenDoc: (path, hash) => {
        pendingHash.current = hash
        setCurrent(path)
        setView('preview')
        window.scrollTo({ top: 0 })
      },
      onMissing: (_what, target) =>
        notify({
          kind: 'info',
          id: 'mv-link',
          title: `${target} isn't open here`,
          detail: 'Open the folder it is in (Open a folder) and links between files will work.',
        }),
      onCopied: () => notify({ kind: 'success', id: 'mv-copy', title: 'Copied the code' }),
      fileUrl,
      root: () => docRef.current,
    }),
    [doc?.path, library, theme, adv.diagrams, adv.webImages, webAllowed, notify, fileUrl],
  )
  const printContext = useMemo(
    () => ({ ...context, theme: 'light' as const, root: () => null }),
    [context],
  )

  const stats = useMemo(() => (text === undefined ? null : textStats(text)), [text])
  const showOutline =
    options.outline && view === 'preview' && rendered !== null && rendered.headings.length > 1
  const webImages = useMemo(() => {
    if (!rendered) return 0
    let n = 0
    visit(rendered.tree, 'element', (el: Element) => {
      if (el.tagName === 'img' && /^https?:/i.test(String(el.properties.src ?? ''))) n++
    })
    return n
  }, [rendered])
  const askWeb = webImages > 0 && !adv.webImages && !webAllowed && view !== 'source'

  return (
    <div className="space-y-8">
      {doc ? (
        <section
          aria-label={`Document: ${doc.name}`}
          className="rounded-xl border border-line bg-surface shadow-card"
        >
          <DocHeader
            doc={doc}
            docs={library.docs}
            stats={stats}
            view={view}
            onView={setView}
            onSwitch={(p) => {
              setCurrent(p)
              setClosing(null)
            }}
            onClose={() => closeDoc()}
          />
          {closing && (
            <div className="px-4 pt-4 sm:px-6">
              <StaleNote>
                <span className="block font-medium">
                  {closing === 'one'
                    ? `${doc.name} has changes you haven't saved.`
                    : 'Some documents have changes you haven’t saved.'}
                </span>
                <span className="mt-2 flex flex-wrap gap-2">
                  {closing === 'one' && (
                    <button type="button" className={smallButton} onClick={() => saveMd()}>
                      <Save aria-hidden="true" className="size-4" />
                      Save {doc.name}
                    </button>
                  )}
                  <button
                    type="button"
                    className={`${smallButton} hover:border-danger-line hover:bg-danger-soft hover:text-danger`}
                    onClick={() => (closing === 'one' ? closeDoc(true) : closeAll(true))}
                  >
                    Close without saving
                  </button>
                  <button type="button" className={smallButton} onClick={() => setClosing(null)}>
                    Keep open
                  </button>
                </span>
              </StaleNote>
            </div>
          )}
          {askWeb && (
            <div className="px-4 pt-4 sm:px-6">
              <p className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line bg-sunken px-3 py-2 text-sm text-ink-2">
                <Globe aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                <span className="min-w-0 flex-1">
                  {webImages === 1 ? 'One image is' : `${webImages} images are`} on other websites.
                  Loading them lets those sites see that you opened this file.
                </span>
                <button type="button" className={smallButton} onClick={() => setWebAllowed(true)}>
                  Show web images
                </button>
              </p>
            </div>
          )}
          <div className="sm:p-6">
            {!rendered || text === undefined ? (
              <p role="status" className="p-6 text-ink-3">
                Opening {doc.name}…
              </p>
            ) : view === 'edit' ? (
              <div className="grid gap-4 p-3 sm:p-0 xl:grid-cols-2">
                <EditorView text={text} onChange={setText} boxy={adv.boxy} />
                <div
                  ref={docRef}
                  aria-label="Preview"
                  className="min-w-0 overflow-hidden rounded-lg border border-line"
                >
                  <DocumentBody
                    tree={rendered.tree}
                    context={context}
                    className={`${look.className} px-5 py-6 sm:px-8`}
                    style={{ ...look.style, maxWidth: 'none' }}
                  />
                </div>
              </div>
            ) : (
              <div
                className={
                  showOutline
                    ? 'grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_14rem]'
                    : undefined
                }
              >
                <div ref={docRef} className="min-w-0 overflow-hidden rounded-lg border border-line">
                  {view === 'source' ? (
                    <SourceView
                      text={text}
                      className={look.className.replace(/\s?md-wrap-code/, '')}
                    />
                  ) : (
                    <DocumentBody
                      tree={rendered.tree}
                      context={context}
                      className={`${look.className} mx-auto px-4 py-5 sm:px-10 sm:py-8`}
                      style={look.style}
                    />
                  )}
                </div>
                {showOutline && (
                  <div className="hidden max-h-[calc(100dvh-2rem)] overflow-y-auto lg:sticky lg:top-4 lg:block">
                    <Outline headings={rendered.headings} root={() => docRef.current} />
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      ) : (
        <EmptyStart
          onFiles={open}
          onFolder={() => folderInput.current?.click()}
          onNew={() => openNew('Untitled.md', '', 'edit')}
          onGuide={openGuide}
        />
      )}

      <input
        ref={folderInput}
        type="file"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        // A folder's files, with their paths, so links and pictures between them work
        {...{ webkitdirectory: '', directory: '' }}
        multiple
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (files.length > 0) open(files)
        }}
      />

      <Workspace
        main={
          <SettingsArea
            idPrefix="mv"
            tab={tab}
            onTab={setTab}
            advancedCount={countAdvanced(adv)}
            help="Basic sets the font, width, colours and text size. Advanced chooses which kinds of Markdown are understood (Boxy's colours, maths, diagrams, emoji), how code looks, and whether images from other websites load."
            onReset={() => {
              setOptions(DEFAULT_OPTIONS)
              notify({ kind: 'info', id: 'mv-reset', title: 'Settings are back to the defaults' })
            }}
          >
            {tab === 'basic' ? (
              <BasicPanel options={options} setOptions={setOptions} />
            ) : (
              <AdvancedPanel options={options} setOptions={setOptions} />
            )}
          </SettingsArea>
        }
        side={
          <SidePanel
            id="mv-files"
            title="Open documents"
            help="Documents you open stay here while the page is open, so links between them work. Opening a folder also lets documents show the pictures in it."
            onClear={empty ? undefined : () => closeAll()}
            top={
              <div className="grid gap-2">
                <DropZone onFiles={open} accept={ACCEPT} compact hint="Markdown or pictures" />
                <button
                  type="button"
                  className={`${secondaryButton} w-full`}
                  onClick={() => folderInput.current?.click()}
                >
                  <FolderOpen aria-hidden="true" className="size-4" />
                  Open a folder
                </button>
              </div>
            }
            footer={
              <div className="grid gap-2">
                <button
                  type="button"
                  className={doc && isEdited(doc) ? primaryButton : secondaryButton}
                  disabled={!doc || doc.text === undefined}
                  onClick={() => saveMd()}
                >
                  <Save aria-hidden="true" className="size-4" />
                  Save .md{doc && isEdited(doc) ? ' with your changes' : ''}
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    className={secondaryButton}
                    disabled={!rendered || busy !== null}
                    onClick={() => void saveHtml()}
                  >
                    <FileDown aria-hidden="true" className="size-4" />
                    {busy === 'html' ? 'Saving…' : 'Save as HTML'}
                  </button>
                  <button
                    type="button"
                    className={secondaryButton}
                    disabled={!rendered || busy !== null}
                    onClick={() => void print()}
                  >
                    <Printer aria-hidden="true" className="size-4" />
                    {busy === 'print' ? 'Preparing…' : 'Print or PDF'}
                  </button>
                </div>
              </div>
            }
          >
            <DocList
              docs={library.docs}
              current={current}
              assets={library.assets.size}
              onPick={(p) => {
                setCurrent(p)
                setClosing(null)
              }}
            />
          </SidePanel>
        }
      />

      {printing &&
        rendered &&
        createPortal(
          <div className="boxy-print-root">
            <DocumentBody
              tree={rendered.tree}
              context={printContext}
              className={bodyLook(options, rendered, 'light').className}
              style={{ ...look.style, maxWidth: 'none' }}
            />
          </div>,
          document.body,
        )}
    </div>
  )
}

function DocHeader({
  doc,
  docs,
  stats,
  view,
  onView,
  onSwitch,
  onClose,
}: {
  doc: Doc
  docs: Doc[]
  stats: { words: number; minutes: number } | null
  view: View
  onView: (v: View) => void
  onSwitch: (path: string) => void
  onClose: () => void
}) {
  const size =
    doc.text !== undefined && (isEdited(doc) || !doc.file)
      ? new Blob([doc.text]).size
      : (doc.file?.size ?? 0)
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 sm:px-6">
      <span className="hidden size-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-text sm:inline-flex">
        <FileText aria-hidden="true" className="size-5" />
      </span>
      <div className="min-w-0 flex-1 basis-64">
        {docs.length > 1 ? (
          <>
            <label htmlFor="mv-doc" className="sr-only">
              Document
            </label>
            <select
              id="mv-doc"
              value={doc.path}
              onChange={(e) => onSwitch(e.target.value)}
              className="-ml-1 max-w-full truncate rounded-md border border-transparent bg-transparent px-1 py-0.5 text-lg font-semibold text-ink hover:border-line"
            >
              {docs.map((d) => (
                <option key={d.path} value={d.path}>
                  {d.path}
                  {isEdited(d) ? ' (edited)' : ''}
                </option>
              ))}
            </select>
          </>
        ) : (
          <h2 className="truncate text-lg font-semibold" title={doc.path}>
            {doc.name}
          </h2>
        )}
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-ink-3">
          <span>{formatBytes(size)}</span>
          {stats && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                {stats.words.toLocaleString()} {stats.words === 1 ? 'word' : 'words'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{stats.minutes} min read</span>
            </>
          )}
          {isEdited(doc) && (
            <span className="rounded-full bg-warn-soft px-2 py-0.5 text-xs font-medium text-warn">
              Not saved
            </span>
          )}
        </p>
      </div>
      <div className="ml-auto flex items-center gap-2">
        <ViewSwitch view={view} onView={onView} />
        <button
          type="button"
          className={`${smallButton} px-2.5 sm:px-3`}
          onClick={onClose}
          aria-label={`Close ${doc.name}`}
          title={`Close ${doc.name}`}
        >
          <X aria-hidden="true" className="size-4" />
          <span className="hidden sm:inline">Close</span>
        </button>
      </div>
    </div>
  )
}

const VIEWS: { id: View; label: string; icon: typeof Eye }[] = [
  { id: 'preview', label: 'Preview', icon: Eye },
  { id: 'source', label: 'Source', icon: Code },
  { id: 'edit', label: 'Edit', icon: PencilLine },
]

/** Preview / Source / Edit, as a radio group of buttons */
function ViewSwitch({ view, onView }: { view: View; onView: (v: View) => void }) {
  function onKey(e: KeyboardEvent) {
    const i = VIEWS.findIndex((v) => v.id === view)
    let to = -1
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') to = (i + 1) % VIEWS.length
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') to = (i - 1 + VIEWS.length) % VIEWS.length
    if (to < 0) return
    e.preventDefault()
    onView(VIEWS[to].id)
    ;(e.currentTarget.querySelectorAll('button')[to] as HTMLButtonElement | undefined)?.focus()
  }
  return (
    <div
      role="radiogroup"
      aria-label="Show"
      onKeyDown={onKey}
      className="inline-flex gap-1 rounded-lg border border-line bg-sunken p-1"
    >
      {VIEWS.map((v) => {
        const Icon = v.icon
        const on = v.id === view
        return (
          <button
            key={v.id}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onView(v.id)}
            className={[
              'inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium sm:min-h-8',
              on
                ? 'bg-surface text-ink shadow-card ring-1 ring-line'
                : 'text-ink-2 hover:bg-hover hover:text-ink',
            ].join(' ')}
          >
            <Icon aria-hidden="true" className="hidden size-4 sm:block" />
            {v.label}
          </button>
        )
      })}
    </div>
  )
}

function DocList({
  docs,
  current,
  assets,
  onPick,
}: {
  docs: Doc[]
  current: string | null
  assets: number
  onPick: (path: string) => void
}) {
  if (docs.length === 0)
    return (
      <p className="px-4 py-6 text-center text-sm text-ink-3">
        No documents yet. Open a .md file to read it here.
      </p>
    )
  return (
    <>
      <ul className="divide-y divide-line">
        {docs.map((d) => {
          const on = d.path === current
          const folder = d.path.includes('/') ? d.path.slice(0, d.path.lastIndexOf('/')) : ''
          return (
            <li key={d.path}>
              <button
                type="button"
                aria-current={on ? 'true' : undefined}
                onClick={() => onPick(d.path)}
                className={[
                  'flex w-full items-center gap-3 px-4 py-2 text-left text-sm',
                  on ? 'bg-accent-soft' : 'hover:bg-hover',
                ].join(' ')}
              >
                <FileCode2
                  aria-hidden="true"
                  className={`size-4 shrink-0 ${on ? 'text-accent-text' : 'text-ink-3'}`}
                />
                <span className="min-w-0 flex-1">
                  <span className={`block truncate ${on ? 'font-semibold' : 'font-medium'}`}>
                    {d.name}
                  </span>
                  {folder && <span className="block truncate text-xs text-ink-3">{folder}</span>}
                </span>
                {isEdited(d) && (
                  <span className="shrink-0 rounded-full bg-warn-soft px-2 py-0.5 text-xs font-medium text-warn">
                    Not saved
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
      {assets > 0 && (
        <p className="border-t border-line px-4 py-2 text-xs text-ink-3">
          Also open: {assets.toLocaleString()}{' '}
          {assets === 1 ? 'picture or file' : 'pictures and files'} the documents can show.
        </p>
      )}
    </>
  )
}

function EmptyStart({
  onFiles,
  onFolder,
  onNew,
  onGuide,
}: {
  onFiles: (files: File[]) => void
  onFolder: () => void
  onNew: () => void
  onGuide: () => void
}) {
  return (
    <section aria-label="Open a document" className="space-y-3">
      <DropZone
        onFiles={onFiles}
        accept={ACCEPT}
        hint="Markdown files (.md, .markdown, .txt), plus any pictures they show"
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={secondaryButton} onClick={onFolder}>
          <FolderOpen aria-hidden="true" className="size-4" />
          Open a folder
        </button>
        <button type="button" className={secondaryButton} onClick={onNew}>
          <PencilLine aria-hidden="true" className="size-4" />
          Write or paste Markdown
        </button>
        <button type="button" className={textButton} onClick={onGuide}>
          <BookOpenText aria-hidden="true" className="size-4" />
          See what Boxy Markdown can do
        </button>
      </div>
      <p className="text-sm text-ink-3">
        Tip: you can also paste Markdown anywhere on this page with Ctrl+V.
      </p>
    </section>
  )
}
