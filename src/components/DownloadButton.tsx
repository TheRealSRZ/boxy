import { useState } from 'react'
import { downloadFiles, type NamedBlob } from '../lib/download'

interface DownloadButtonProps {
  files: NamedBlob[]
  /** Used when there is more than one file */
  zipName?: string
  disabled?: boolean
}

export function DownloadButton({
  files,
  zipName = 'boxy-files.zip',
  disabled,
}: DownloadButtonProps) {
  const [busy, setBusy] = useState(false)
  const [percent, setPercent] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const many = files.length > 1

  async function run() {
    setBusy(true)
    setError(null)
    setPercent(0)
    try {
      await downloadFiles(files, zipName, setPercent)
    } catch {
      setError("Couldn't build the ZIP. Try downloading fewer files at once.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={run}
        disabled={disabled || busy || files.length === 0}
        className="inline-flex items-center rounded-md bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy
          ? `Zipping… ${Math.round(percent)}%`
          : many
            ? `Download ${files.length} files as ZIP`
            : 'Download'}
      </button>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  )
}
