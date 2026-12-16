import { Download } from 'lucide-react'
import { useState } from 'react'
import { downloadFiles, type NamedBlob } from '../lib/download'
import { primaryButton } from '../lib/formStyles'
import { useToast } from './toastContext'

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
  const notify = useToast()
  const many = files.length > 1

  async function run() {
    setBusy(true)
    setPercent(0)
    try {
      await downloadFiles(files, zipName, setPercent)
    } catch {
      notify({
        kind: 'error',
        id: 'download',
        title: "Couldn't build the ZIP",
        detail: 'Your browser may be low on memory. Try downloading fewer files at once.',
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      onClick={run}
      disabled={disabled || busy || files.length === 0}
      className={`${primaryButton} w-full`}
    >
      <Download aria-hidden="true" className="size-4" />
      {busy
        ? `Zipping… ${Math.round(percent)}%`
        : many
          ? `Download ${files.length} files as ZIP`
          : 'Download'}
    </button>
  )
}
