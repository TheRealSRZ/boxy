import { Link } from 'react-router'
import { tools } from '../app/toolRegistry'

export function Home() {
  return (
    <>
      <section className="pb-10">
        <h1 className="text-4xl font-semibold tracking-tight">
          Handy file tools, right in your browser
        </h1>
        <p className="mt-3 max-w-2xl text-lg text-zinc-600 dark:text-zinc-400">
          Free and open source. Everything runs on your device, so your files are never uploaded.
        </p>
      </section>

      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tools.map((tool) => (
          <li key={tool.id}>
            <Link
              to={`/${tool.id}`}
              className="flex h-full flex-col rounded-lg border border-zinc-200 bg-white p-5 transition-colors hover:border-zinc-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-600"
            >
              <span className="font-medium">{tool.name}</span>
              <span className="mt-1 flex-1 text-sm text-zinc-600 dark:text-zinc-400">
                {tool.description}
              </span>
              <span className="mt-3 text-xs font-medium text-zinc-500">
                {tool.status === 'ready' ? 'Open tool →' : 'Coming soon'}
                {tool.optional ? ' · optional' : ''}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}
