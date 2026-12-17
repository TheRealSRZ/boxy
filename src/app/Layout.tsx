import { Box, ShieldCheck } from 'lucide-react'
import { Link, Outlet } from 'react-router'
import { OSBadge } from '../components/OSBadge'
import { ThemeToggle } from '../components/ThemeToggle'
import { ToastProvider } from '../components/Toast'

export function Layout() {
  return (
    <ToastProvider>
      <div className="flex min-h-dvh flex-col bg-canvas text-ink">
        <a
          href="#main"
          onClick={(e) => {
            // Hash routing owns the URL hash, so move focus without navigating
            e.preventDefault()
            document.getElementById('main')?.focus()
          }}
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:text-ink focus:shadow-float"
        >
          Skip to content
        </a>
        <header className="border-b border-line bg-surface">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
            <Link
              to="/"
              className="-ml-1 inline-flex items-center gap-2.5 rounded-lg px-1 py-1 text-lg font-semibold"
            >
              <span className="inline-flex size-8 items-center justify-center rounded-lg bg-accent text-on-accent">
                <Box aria-hidden="true" className="size-5" strokeWidth={2.25} />
              </span>
              Boxy
            </Link>
            <p
              title="Nothing is uploaded to any server"
              className="inline-flex items-center gap-1.5 rounded-full bg-ok-soft p-1.5 text-sm font-medium whitespace-nowrap text-ok lg:px-3 lg:py-1"
            >
              <ShieldCheck aria-hidden="true" className="size-4" />
              {/* Only the shield on narrower screens, so the header stays on one line */}
              <span className="sr-only lg:not-sr-only">Nothing is uploaded to any server</span>
            </p>
            <div className="ml-auto flex items-center gap-2 sm:gap-3">
              <OSBadge />
              <ThemeToggle />
            </div>
          </div>
        </header>

        <main
          id="main"
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 outline-none sm:px-6 sm:py-10"
        >
          <Outlet />
        </main>

        <footer className="border-t border-line bg-surface">
          <div className="mx-auto flex max-w-6xl flex-wrap gap-x-5 gap-y-1 px-4 py-5 text-sm text-ink-3 sm:px-6">
            <span>Your files never leave your device.</span>
            <a
              className="rounded underline underline-offset-2 hover:text-ink"
              href="https://github.com/TheRealSRZ/boxy"
            >
              Source on GitHub
            </a>
            <span>MIT license</span>
          </div>
        </footer>
      </div>
    </ToastProvider>
  )
}
