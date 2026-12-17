import { FolderOpen, RotateCcw, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { DownloadButton } from '../../components/DownloadButton'
import { DropZone } from '../../components/DropZone'
import { FileList } from '../../components/FileList'
import { ProgressBar } from '../../components/ProgressBar'
import { HelpTip } from '../../components/HelpTip'
import { SettingsTabs, type SettingsTab } from '../../components/SettingsTabs'
import { useToast } from '../../components/toastContext'
import {
  primaryButton as primary,
  secondaryButton as secondary,
  textButton,
} from '../../lib/formStyles'
import { canRenameInFolder, pickFolder, renameInFolder, type FolderContents } from './folder'
import { AdvancedOptions } from './AdvancedOptions'
import {
  computeRenames,
  countAdvanced,
  DEFAULT_OPTIONS,
  needsHash,
  sameNameKey,
  type FileMeta,
  type RenameOptions,
} from './logic'
import { readMeta } from './meta'
import { Options } from './Options'
import { Preview } from './Preview'

type Source = { kind: 'files'; files: File[] } | ({ kind: 'folder' } & FolderContents)

/** Waits until typing pauses before reporting a problem, so each keystroke doesn't pop up a message */
const SETTLE_MS = 700

export default function FileRenamer() {
  const [source, setSource] = useState<Source>({ kind: 'files', files: [] })
  const [options, setOptions] = useState<RenameOptions>(DEFAULT_OPTIONS)
  const folderSupported = canRenameInFolder()
  const notify = useToast()

  const [tab, setTab] = useState<SettingsTab>('basic')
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
        // A file that can't be read (too big for memory, removed) just gets no details
        const read = await readMeta(
          todo[i],
          { hash: wantHash, taken: wantTaken },
          next.get(todo[i]),
        ).catch(() => ({ ...next.get(todo[i]), hash: '', taken: undefined }))
        next.set(todo[i], read)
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
    const folders = new Set(source.folderNames.map(sameNameKey))
    for (const row of r.rows)
      if (folders.has(sameNameKey(row.next)) && !row.issues.includes('duplicate'))
        row.issues.push('duplicate')
    return { ...r, ok: r.ok && r.rows.every((row) => row.issues.length === 0) }
  }, [files, options, source, meta])

  const advancedCount = countAdvanced(options.advanced)
  // Don't save while {hash} or dates are still being read
  const ready = result.ok && reading === null

  // Tell the person about an invalid regular expression once typing settles
  const regexError = result.regexError
  useEffect(() => {
    if (!regexError) return
    const t = setTimeout(
      () =>
        notify({
          kind: 'error',
          id: 'renamer-regex',
          title: "A regular expression isn't valid",
          detail: `Nothing will be renamed until it's fixed. ${regexError}`,
        }),
      SETTLE_MS,
    )
    return () => clearTimeout(t)
  }, [regexError, notify])

  // Report clashing, empty or too-long names when they first appear or change
  const counts = useMemo(() => {
    const c = { duplicate: 0, empty: 0, 'too-long': 0, example: '' }
    for (const r of result.rows)
      for (const issue of r.issues) {
        c[issue]++
        if (issue === 'duplicate' && !c.example) c.example = r.next
      }
    return c
  }, [result.rows])
  const problemKey =
    counts.duplicate + counts.empty + counts['too-long'] > 0
      ? `${counts.duplicate}|${counts.empty}|${counts['too-long']}`
      : ''
  const reported = useRef('')
  useEffect(() => {
    if (!problemKey) {
      reported.current = ''
      return
    }
    if (problemKey === reported.current) return
    const t = setTimeout(() => {
      reported.current = problemKey
      const total = result.rows.filter((r) => r.issues.length > 0).length
      notify({
        kind: 'warning',
        id: 'renamer-problems',
        title: `${total} ${total === 1 ? 'name needs' : 'names need'} fixing before saving`,
        detail: (
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {counts.duplicate > 0 && (
              <li>
                {counts.duplicate} would share a name, like "{counts.example}". Add {'{n}'} to the
                pattern, or turn on "Fix clashing names" under Advanced.
              </li>
            )}
            {counts.empty > 0 && (
              <li>
                {counts.empty} {counts.empty === 1 ? 'name is' : 'names are'} empty.
              </li>
            )}
            {counts['too-long'] > 0 && (
              <li>
                {counts['too-long']} {counts['too-long'] === 1 ? 'is' : 'are'} longer than 255
                bytes, which most systems refuse.
              </li>
            )}
          </ul>
        ),
      })
    }, SETTLE_MS)
    return () => clearTimeout(t)
  }, [problemKey, counts, result.rows, notify])

  async function openFolder() {
    try {
      const picked = await pickFolder()
      if (picked) setSource({ kind: 'folder', ...picked })
    } catch (e) {
      notify({
        kind: 'error',
        title: "Couldn't open that folder",
        detail: `${e instanceof Error ? e.message : 'The browser refused access.'} Try another folder, or add the files instead.`,
      })
    }
  }

  const picker = (
    <section className="space-y-3">
      {source.kind === 'files' ? (
        <>
          <DropZone
            onFiles={(f) => setSource({ kind: 'files', files: [...files, ...f] })}
            hint="Any files, one or many"
            compact={files.length > 0}
          />
          {folderSupported && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-ink-2">
              <button type="button" onClick={openFolder} className={secondary}>
                <FolderOpen aria-hidden="true" className="size-4" />
                Pick a folder
              </button>
              <span className="inline-flex items-center gap-1">
                to rename its files where they are
                <HelpTip label="About renaming in a folder">
                  Your browser asks for permission to change that folder. Files are renamed on disk,
                  without copies, and you can undo the whole batch until you leave the page. Works
                  in Chrome and Edge.
                </HelpTip>
              </span>
            </div>
          )}
          <FileList
            files={files}
            onRemove={(i) => setSource({ kind: 'files', files: files.filter((_, j) => j !== i) })}
            onClear={() => setSource({ kind: 'files', files: [] })}
          />
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-card">
          <p className="flex min-w-0 items-center gap-3">
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-text">
              <FolderOpen aria-hidden="true" className="size-5" />
            </span>
            <span className="min-w-0">
              <span className="block truncate font-semibold">{source.dir.name}</span>
              <span className="block text-sm text-ink-3">
                {files.length} {files.length === 1 ? 'file' : 'files'}
                {source.folderNames.length > 0 && ' · sub-folders are left alone'}
              </span>
            </span>
          </p>
          <button
            type="button"
            className={secondary}
            onClick={() => setSource({ kind: 'files', files: [] })}
          >
            <X aria-hidden="true" className="size-4" />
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
        <p className="text-xs text-ink-3">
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
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1">
              <h2 id="rules-heading" className="text-xl font-semibold">
                Rules
              </h2>
              <HelpTip label="About Basic and Advanced rules">
                Basic covers most jobs. Advanced adds filters, more find and replace steps, clean-up
                and presets. Advanced rules stay on while you look at Basic; the badge counts them.
              </HelpTip>
            </div>
            <button
              type="button"
              onClick={() => {
                setOptions(DEFAULT_OPTIONS)
                notify({
                  kind: 'info',
                  id: 'renamer-reset',
                  title: 'Rules are back to the defaults',
                })
              }}
              className={textButton}
            >
              <RotateCcw aria-hidden="true" className="size-4" />
              Reset rules
            </button>
          </div>
          <SettingsTabs
            tab={tab}
            onChange={setTab}
            advancedCount={advancedCount}
            idPrefix="renamer"
          />
          {result.regexError && (
            <p
              role="alert"
              className="rounded-lg border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger"
            >
              A regular expression isn't valid, so nothing will be renamed: {result.regexError}
            </p>
          )}
          <div
            role="tabpanel"
            id={`renamer-panel-${tab}`}
            aria-labelledby={`renamer-tab-${tab}`}
            tabIndex={0}
            className="rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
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
      <aside className="lg:sticky lg:top-4">
        <Preview
          rows={result.rows}
          reading={reading}
          footer={
            <>
              {save}
              {!result.ok && (
                <p role="status" className="text-sm text-danger">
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
  const notify = useToast()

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
      const text = `Stopped after ${res.done.length} of ${list.length}: couldn't rename "${res.failed.from}" (${res.failed.message}). Files already renamed can be undone below.`
      setMessage({ kind: 'error', text })
      notify({
        kind: 'error',
        id: 'folder-rename',
        title: `Couldn't rename "${res.failed.from}"`,
        detail: `${res.failed.message} ${res.done.length} of ${list.length} were renamed before it stopped. You can undo them.`,
      })
    } else {
      const text = isUndo
        ? `Undid ${res.done.length} renames.`
        : `Renamed ${res.done.length} files in "${source.dir.name}".`
      setMessage({ kind: 'ok', text })
      notify({ kind: 'success', id: 'folder-rename', title: text })
    }
    await reload()
  }

  return (
    <section className="space-y-3">
      {progress !== null ? (
        <ProgressBar label="Renaming" value={progress} />
      ) : confirming ? (
        <div className="rounded-xl border border-warn-line bg-warn-soft p-4">
          <p className="font-semibold">
            Rename {count} {count === 1 ? 'file' : 'files'} in "{source.dir.name}"?
          </p>
          <p className="mt-1 text-sm text-ink-2">
            This changes the files on your disk. You can undo it until you leave this page.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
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
          className={`${primary} w-full`}
          disabled={disabled || count === 0}
          onClick={() => setConfirming(true)}
        >
          Rename {count} {count === 1 ? 'file' : 'files'} in folder…
        </button>
      )}

      {message && (
        <p
          role={message.kind === 'error' ? 'alert' : 'status'}
          className={message.kind === 'error' ? 'text-sm text-danger' : 'text-sm text-ok'}
        >
          {message.text}
        </p>
      )}
      {undo && undo.length > 0 && progress === null && (
        <button type="button" className={`${secondary} w-full`} onClick={() => run(undo, true)}>
          <RotateCcw aria-hidden="true" className="size-4" />
          Undo {undo.length} {undo.length === 1 ? 'rename' : 'renames'}
        </button>
      )}
    </section>
  )
}
