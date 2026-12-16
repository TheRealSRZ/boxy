import { useState } from 'react'
import { DownloadButton } from '../components/DownloadButton'
import { DropZone } from '../components/DropZone'
import { FileList } from '../components/FileList'
import { ProgressBar } from '../components/ProgressBar'

/** Dev-only page (/#/dev/components) for trying the shared components. */
export default function ComponentsDemo() {
  const [files, setFiles] = useState<File[]>([])
  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-semibold">Shared components</h1>
      <DropZone onFiles={(f) => setFiles((prev) => [...prev, ...f])} hint="Any file type" />
      <FileList
        files={files}
        onRemove={(i) => setFiles((prev) => prev.filter((_, j) => j !== i))}
        onClear={() => setFiles([])}
      />
      <DownloadButton files={files.map((f) => ({ name: f.name, blob: f }))} />
      <ProgressBar label="Determinate" value={62} />
      <ProgressBar label="Indeterminate" />
    </div>
  )
}
