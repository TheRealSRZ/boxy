import { useMemo, useState } from 'react'
import { DownloadButton } from '../../components/DownloadButton'
import { DropZone } from '../../components/DropZone'
import { FileList } from '../../components/FileList'
import { ProgressBar } from '../../components/ProgressBar'
import { canRenameInFolder, pickFolder, renameInFolder, type FolderContents } from './folder'
import { computeRenames, DEFAULT_OPTIONS, type RenameOptions } from './logic'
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

  const files = source.files
  const result = useMemo(() => {
    const r = computeRenames(files, options)
    if (source.kind !== 'folder') return r
    // In a folder, a file can't take the name of a sub-folder either
    const folders = new Set(source.folderNames.map((n) => n.toLowerCase()))
    for (const row of r.rows)
      if (folders.has(row.next.toLowerCase()) && !row.issues.includes('duplicate'))
        row.issues.push('duplicate')
    return { ...r, ok: r.ok && r.rows.every((row) => row.issues.length === 0) }
  }, [files, options, source])

  async function openFolder() {
    const picked = await pickFolder()
    if (picked) setSource({ kind: 'folder', ...picked })
  }

  return (
    <div className="space-y-8">
      {/* Step 1: choose files */}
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

      {files.length > 0 && (
        <>
          {/* Step 2: rules */}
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
            <Options options={options} onChange={setOptions} regexError={result.regexError} />
          </section>

          {/* Step 3: preview */}
          <Preview rows={result.rows} />

          {/* Step 4: save */}
          {source.kind === 'files' ? (
            <section className="space-y-2">
              <DownloadButton
                files={result.rows.map((r) => ({ name: r.next, blob: files[r.index] }))}
                zipName="renamed-files.zip"
                disabled={!result.ok}
              />
              <p className="text-sm text-zinc-500">
                Browsers can't rename files on your disk from here, so you get renamed copies in
                your Downloads folder. Your originals aren't touched.
              </p>
            </section>
          ) : (
            <FolderSave
              source={source}
              renames={result.rows.map((r) => ({ from: r.original, to: r.next }))}
              disabled={!result.ok}
              onRenamed={(fresh) => setSource({ kind: 'folder', ...fresh })}
            />
          )}
          {!result.ok && (
            <p role="status" className="text-sm text-red-700 dark:text-red-400">
              Fix the highlighted names before saving.
            </p>
          )}
        </>
      )}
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
