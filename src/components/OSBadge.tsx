import { useMemo } from 'react'
import { detectOS, OS_LABELS } from '../lib/os'

export function OSBadge() {
  const os = useMemo(() => detectOS(), [])
  return (
    <span
      className="rounded-full border border-zinc-200 px-2.5 py-0.5 text-xs text-zinc-600 dark:border-zinc-800 dark:text-zinc-400"
      title="Tools use this to pick the right options for your system"
    >
      Detected: {OS_LABELS[os]}
    </span>
  )
}
