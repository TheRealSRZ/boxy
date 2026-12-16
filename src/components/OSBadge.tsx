import { useMemo } from 'react'
import { detectOS, OS_LABELS } from '../lib/os'
import { HelpTip } from './HelpTip'

export function OSBadge() {
  const os = useMemo(() => detectOS(), [])
  return (
    <span className="hidden items-center gap-0.5 rounded-full border border-line bg-sunken py-0.5 pr-0.5 pl-3 text-sm text-ink-2 sm:inline-flex">
      <span>
        <span className="text-ink-3">Detected:</span> {OS_LABELS[os]}
      </span>
      <HelpTip label="About the detected system">
        Boxy reads this from your browser. Tools use it to pick options that suit your system, such
        as the right commands in the yt-dlp builder. Nothing about it is sent anywhere.
      </HelpTip>
    </span>
  )
}
