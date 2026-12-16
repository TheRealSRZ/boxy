interface ProgressBarProps {
  /** 0 to 100. Leave out while the length of the work is unknown. */
  value?: number
  label: string
}

export function ProgressBar({ value, label }: ProgressBarProps) {
  const indeterminate = value === undefined
  const pct = indeterminate ? 0 : Math.max(0, Math.min(100, value))

  return (
    <div>
      <div className="mb-1 flex justify-between text-sm">
        <span>{label}</span>
        {!indeterminate && <span className="tabular-nums text-zinc-500">{Math.round(pct)}%</span>}
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={indeterminate ? undefined : Math.round(pct)}
        className="h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800"
      >
        {indeterminate ? (
          <div className="h-full w-1/3 animate-[boxy-indeterminate_1.2s_ease-in-out_infinite] rounded-full bg-blue-600 motion-reduce:w-full motion-reduce:animate-pulse" />
        ) : (
          <div
            className="h-full rounded-full bg-blue-600 transition-[width] duration-200"
            style={{ width: `${pct}%` }}
          />
        )}
      </div>
    </div>
  )
}
