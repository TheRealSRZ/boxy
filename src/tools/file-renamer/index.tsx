import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { DownloadButton } from '../../components/DownloadButton'
import { DropZone } from '../../components/DropZone'
import { FileList } from '../../components/FileList'
import { ProgressBar } from '../../components/ProgressBar'
import { canRenameInFolder, pickFolder, renameInFolder, type FolderContents } from './folder'
import { AdvancedOptions } from './AdvancedOptions'
import {
  computeRenames,
  countAdvanced,
  DEFAULT_OPTIONS,
  needsHash,
  type FileMeta,
  type RenameOptions,
} from './logic'
import { readMeta } from './meta'
import { Options } from './Options'
import { Preview } from './Preview'

type Source = { kind: 'files'; files: File[] } | ({ kind: 'folder' } & FolderContents)

const button =
  'inline-flex items-center rounded-md px-4 py-2 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50'
const primary = `${button} bg-blue-600 text-white hover:bg-blue-700`
const secondary = `${button} border border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800`

export default function FileRenamer() {
  const [source, setSource] = useState<Source>({ kind: 'files', files: [] })
  const [options, setOptions] = useState<RenameOptions>(DEFAULT_OPTIONS)
  const folderSupported = canRenameInFolder()

  const [tab, setTab] = useState<'basic' | 'advanced'>('basic')
  const [meta, setMeta] = useState<Map<File, FileMeta>>(() => new Map())
  const [reading, setReading] = useState<{ done: number; total: number } | null>(null)

  const files = source.files
  const wantHash = needsHash(options)
  const wantTaken = options.advanced.useDateTaken

  // Read hashes and photo dates only when a rule needs them, one file at a time
  useEffect(() => {
    if (!wantHash && !wantTaken) return
    const todo = files.filter((f) => {
      const m = meta.get(f)
      return (wantHash && m?.hash === undefined) || (wantTaken && !(m && 'taken' in m))
    })
    if (todo.length === 0) return
    let cancelled = false
    ;(async () => {
      setReading({ done: 0, total: todo.length })
      const next = new Map(meta)
      for (let i = 0; i < todo.length; i++) {
        if (cancelled) return
        next.set(
          todo[i],
          await readMeta(todo[i], { hash: wantHash, taken: wantTaken }, next.get(todo[i])),
        )
        setReading({ done: i + 1, total: todo.length })
      }
      if (!cancelled) {
        setMeta(next)
        setReading(null)
      }
    })()
    return () => {
      cancelled = true
      setReading(null)
    }
  }, [files, wantHash, wantTaken, meta])

  const result = useMemo(() => {
    const byIndex = new Map<number, FileMeta>()
    files.forEach((f, i) => {
      const m = meta.get(f)
      if (m) byIndex.set(i, m)
    })
    const r = computeRenames(files, options, {
      meta: byIndex,
      folderName: source.kind === 'folder' ? source.dir.name : '',
    })
    if (source.kind !== 'folder') return r
    // In a folder, a file can't take the name of a sub-folder either
    const folders = new Set(source.folderNames.map((n) => n.toLowerCase()))
    for (const row of r.rows)
      if (folders.has(row.next.toLowerCase()) && !row.issues.includes('duplicate'))
        row.issues.push('duplicate')
    return { ...r, ok: r.ok && r.rows.every((row) => row.issues.length === 0) }
  }, [files, options, source, meta])

  const advancedCount = countAdvanced(options.advanced)
  // Don't save while {hash} or dates are still being read
  const ready = result.ok && reading === null

  async function openFolder() {
    const picked = await pickFolder()
    if (picked) setSource({ kind: 'folder', ...picked })
  }

  const picker = (
    <section className="space-y-3">
      {source.kind === 'files' ? (
        <>
          <DropZone
            onFiles={(f) => setSource({ kind: 'files', files: [...files, ...f] })}
            hint="Any files, one or many"
          />
          {folderSupported && (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Or{' '}
              <button
                type="button"
                onClick={openFolder}
                className="font-medium text-blue-700 underline dark:text-blue-400"
              >
                pick a folder
              </button>{' '}
              to rename its files where they are.
            </p>
          )}
          <FileList
            files={files}
            onRemove={(i) => setSource({ kind: 'files', files: files.filter((_, j) => j !== i) })}
            onClear={() => setSource({ kind: 'files', files: [] })}
          />
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <p>
            Folder <span className="font-medium">{source.dir.name}</span>: {files.length}{' '}
            {files.length === 1 ? 'file' : 'files'}
            {source.folderNames.length > 0 && (
              <span className="text-sm text-zinc-500"> (sub-folders are left alone)</span>
            )}
          </p>
          <button
            type="button"
            className={secondary}
            onClick={() => setSource({ kind: 'files', files: [] })}
          >
            Close folder
          </button>
        </div>
      )}
    </section>
  )

  if (files.length === 0) return picker

  const save =
    source.kind === 'files' ? (
      <>
        <DownloadButton
          files={result.rows.map((r) => ({ name: r.next, blob: files[r.index] }))}
          zipName="renamed-files.zip"
          disabled={!ready}
        />
        <p className="text-xs text-zinc-500">
          You get renamed copies in your Downloads folder. Your originals aren't touched.
        </p>
      </>
    ) : (
      <FolderSave
        source={source}
        renames={result.rows.map((r) => ({ from: r.original, to: r.next }))}
        disabled={!ready}
        onRenamed={(fresh) => setSource({ kind: 'folder', ...fresh })}
      />
    )

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0 space-y-8">
        {picker}
        <section aria-labelledby="rules-heading" className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 id="rules-heading" className="font-semibold">
              Rules
            </h2>
            <button
              type="button"
              onClick={() => setOptions(DEFAULT_OPTIONS)}
              className="text-sm text-zinc-600 underline hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
            >
              Reset rules
            </button>
          </div>
          <Tabs tab={tab} onChange={setTab} advancedCount={advancedCount} />
          {result.regexError && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-400">
              A regular expression isn't valid, so nothing will be renamed: {result.regexError}
            </p>
          )}
          <div
            role="tabpanel"
            id={`renamer-panel-${tab}`}
            aria-labelledby={`renamer-tab-${tab}`}
            tabIndex={0}
            className="focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600"
          >
            {tab === 'basic' ? (
              <Options options={options} onChange={setOptions} />
            ) : (
              <AdvancedOptions
                options={options}
                onChange={setOptions}
                rows={result.rows}
                inFolder={source.kind === 'folder'}
              />
            )}
          </div>
        </section>
      </div>

      {/* Stays in view while scrolling through the rules */}
      <aside className="lg:sticky lg:top-6">
        <Preview
          rows={result.rows}
          reading={reading}
          footer={
            <>
              {save}
              {!result.ok && (
                <p role="status" className="text-sm text-red-700 dark:text-red-400">
                  Fix the highlighted names before saving.
                </p>
              )}
            </>
          }
        />
      </aside>
    </div>
  )
}

function FolderSave({
  source,
  renames,
  disabled,
  onRenamed,
}: {
  source: FolderContents
  renames: { from: string; to: string }[]
  disabled: boolean
  onRenamed: (fresh: FolderContents) => void
}) {
  const [confirming, setConfirming] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [undo, setUndo] = useState<{ from: string; to: string }[] | null>(null)
  const count = renames.filter((r) => r.from !== r.to).length

  async function reload() {
    const files: File[] = []
    for await (const entry of source.dir.values())
      if (entry.kind === 'file') files.push(await entry.getFile())
    onRenamed({ ...source, files })
  }

  async function run(list: { from: string; to: string }[], isUndo: boolean) {
    setConfirming(false)
    setMessage(null)
    setProgress(0)
    const res = await renameInFolder(source.dir, list, (d, t) => setProgress((d / t) * 100))
    setProgress(null)
    setUndo(isUndo ? null : res.done.map((r) => ({ from: r.to, to: r.from })))
    if (res.failed) {
      setMessage({
        kind: 'error',
        text: `Stopped after ${res.done.length} of ${list.length}: couldn't rename "${res.failed.from}" (${res.failed.message}). Files already renamed can be undone below.`,
      })
    } else {
      setMessage({
        kind: 'ok',
        text: isUndo
          ? `Undid ${res.done.length} renames.`
          : `Renamed ${res.done.length} files in "${source.dir.name}".`,
      })
    }
    await reload()
  }

  return (
    <section className="space-y-3">
      {progress !== null ? (
        <ProgressBar label="Renaming" value={progress} />
      ) : confirming ? (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/30">
          <p className="font-medium">
            Rename {count} {count === 1 ? 'file' : 'files'} in "{source.dir.name}"?
          </p>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            This changes the files on your disk. You can undo it until you leave this page.
          </p>
          <div className="mt-3 flex gap-2">
            <button type="button" className={primary} onClick={() => run(renames, false)}>
              Rename {count} {count === 1 ? 'file' : 'files'}
            </button>
            <button type="button" className={secondary} onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className={primary}
          disabled={disabled || count === 0}
          onClick={() => setConfirming(true)}
        >
          Rename {count} {count === 1 ? 'file' : 'files'} in folder…
        </button>
      )}

      {message && (
        <p
          role={message.kind === 'error' ? 'alert' : 'status'}
          className={
            message.kind === 'error'
              ? 'text-sm text-red-700 dark:text-red-400'
              : 'text-sm text-green-700 dark:text-green-400'
          }
        >
          {message.text}
        </p>
      )}
      {undo && undo.length > 0 && progress === null && (
        <button type="button" className={secondary} onClick={() => run(undo, true)}>
          Undo {undo.length} {undo.length === 1 ? 'rename' : 'renames'}
        </button>
      )}
    </section>
  )
}

function Tabs({
  tab,
  onChange,
  advancedCount,
}: {
  tab: 'basic' | 'advanced'
  onChange: (t: 'basic' | 'advanced') => void
  advancedCount: number
}) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})
  const tabs = [
    { id: 'basic' as const, label: 'Basic' },
    {
      id: 'advanced' as const,
      label: 'Advanced',
      badge: advancedCount > 0 ? `${advancedCount} on` : undefined,
    },
  ]

  function onKey(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const next = tab === 'basic' ? 'advanced' : 'basic'
    onChange(next)
    refs.current[next]?.focus()
  }

  return (
    <div
      role="tablist"
      aria-label="Rename settings"
      onKeyDown={onKey}
      className="flex gap-1 border-b border-zinc-200 dark:border-zinc-800"
    >
      {tabs.map((t) => (
        <button
          key={t.id}
          ref={(el) => {
            refs.current[t.id] = el
          }}
          type="button"
          role="tab"
          id={`renamer-tab-${t.id}`}
          aria-selected={tab === t.id}
          aria-controls={`renamer-panel-${t.id}`}
          tabIndex={tab === t.id ? 0 : -1}
          onClick={() => onChange(t.id)}
          className={[
            '-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-blue-600',
            tab === t.id
              ? 'border-blue-600 text-zinc-900 dark:text-zinc-100'
              : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100',
          ].join(' ')}
        >
          {t.label}
          {t.badge && (
            <span className="rounded-full bg-blue-100 px-1.5 py-0.5 text-xs text-blue-800 dark:bg-blue-950 dark:text-blue-300">
              {t.badge}
            </span>
          )}
        </button>
      ))}
    </div>
  )
}
