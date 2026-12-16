const plannedTools = [
  { name: 'File renamer', blurb: 'Rename one file or a whole batch.' },
  { name: 'Image converter', blurb: 'PNG, JPG and WebP, with resize.' },
  { name: 'PDF tools', blurb: 'Merge, split, images to and from PDF.' },
  { name: 'Audio/video converter', blurb: 'Common formats, powered by ffmpeg.wasm.' },
  { name: 'Audio clip editor', blurb: 'Trim and fade a clip on a waveform.' },
  { name: 'DOCX to PDF', blurb: 'Turn Word documents into PDFs.' },
  { name: 'PDF to DOCX', blurb: 'Turn PDFs into editable Word files.' },
]

export default function App() {
  return (
    <div className="min-h-dvh bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <header className="mx-auto max-w-5xl px-6 pt-16 pb-10">
        <h1 className="text-4xl font-semibold tracking-tight">Boxy</h1>
        <p className="mt-3 max-w-2xl text-lg text-zinc-600 dark:text-zinc-400">
          Free, open-source ease-of-life tools that run entirely in your browser. Your files never
          leave your device.
        </p>
      </header>

      <main className="mx-auto max-w-5xl px-6 pb-16">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {plannedTools.map((tool) => (
            <li
              key={tool.name}
              className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900"
            >
              <h2 className="font-medium">{tool.name}</h2>
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{tool.blurb}</p>
              <p className="mt-3 text-xs font-medium text-zinc-500">Coming soon</p>
            </li>
          ))}
        </ul>
      </main>

      <footer className="mx-auto max-w-5xl px-6 pb-10 text-sm text-zinc-500">
        <a
          className="underline hover:text-zinc-900 dark:hover:text-zinc-100"
          href="https://github.com/TheRealSRZ/boxy"
        >
          Source on GitHub
        </a>{' '}
        · MIT license
      </footer>
    </div>
  )
}
