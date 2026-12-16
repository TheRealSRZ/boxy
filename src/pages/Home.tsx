import { ArrowRight, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router'
import { tools } from '../app/toolRegistry'

export function Home() {
  return (
    <>
      <section className="pb-8 sm:pb-10">
        <p className="inline-flex items-center gap-1.5 rounded-full bg-ok-soft px-3 py-1 text-sm font-medium text-ok">
          <ShieldCheck aria-hidden="true" className="size-4" />
          Nothing is uploaded
        </p>
        <h1 className="mt-4 max-w-3xl text-3xl font-semibold tracking-tight sm:text-4xl">
          Handy file tools, right in your browser
        </h1>
        <p className="mt-3 max-w-2xl text-lg text-ink-2">
          Free and open source. Everything runs on your device, so your files stay with you.
        </p>
      </section>

      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tools.map((tool) => {
          const Icon = tool.icon
          const ready = tool.status === 'ready'
          return (
            <li key={tool.id} className={`tone-${tool.accent}`}>
              <Link
                to={`/${tool.id}`}
                className="group flex h-full flex-col rounded-xl border border-line bg-surface p-5 shadow-card hover:border-accent-line"
              >
                <span className="flex items-start justify-between gap-3">
                  <span
                    className={[
                      'inline-flex size-11 items-center justify-center rounded-xl',
                      ready ? 'bg-accent text-on-accent' : 'bg-accent-soft text-accent-text',
                    ].join(' ')}
                  >
                    <Icon aria-hidden="true" className="size-6" />
                  </span>
                  <span
                    className={[
                      'rounded-full px-2.5 py-0.5 text-xs font-medium',
                      ready ? 'bg-accent-soft text-accent-text' : 'bg-sunken text-ink-3',
                    ].join(' ')}
                  >
                    {ready ? 'Ready' : `Coming in ${tool.milestone}`}
                    {tool.optional ? ' · optional' : ''}
                  </span>
                </span>
                <span className="mt-4 text-lg font-semibold">{tool.name}</span>
                <span className="mt-1 flex-1 text-ink-2">{tool.description}</span>
                {ready && (
                  <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-accent-text">
                    Open tool
                    <ArrowRight
                      aria-hidden="true"
                      className="size-4 transition-transform duration-[var(--dur-fast)] group-hover:translate-x-0.5"
                    />
                  </span>
                )}
              </Link>
            </li>
          )
        })}
      </ul>
    </>
  )
}
