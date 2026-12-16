import { Link, Outlet } from 'react-router'
import { OSBadge } from '../components/OSBadge'
import { ThemeToggle } from '../components/ThemeToggle'

export function Layout() {
  return (
    <div className="flex min-h-dvh flex-col bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <a
        href="#main"
        onClick={(e) => {
          // Hash routing owns the URL hash, so move focus without navigating
          e.preventDefault()
          document.getElementById('main')?.focus()
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:rounded focus:bg-white focus:px-3 focus:py-2 focus:text-zinc-900"
      >
        Skip to content
      </a>
      <header className="border-b border-zinc-200 dark:border-zinc-800">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-6 py-4">
          <Link to="/" className="text-lg font-semibold tracking-tight">
            Boxy
          </Link>
          <div className="ml-auto flex items-center gap-3">
            <OSBadge />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main
        id="main"
        tabIndex={-1}
        className="mx-auto w-full max-w-6xl flex-1 px-6 py-10 outline-none"
      >
        <Outlet />
      </main>

      <footer className="border-t border-zinc-200 dark:border-zinc-800">
        <div className="mx-auto flex max-w-6xl flex-wrap gap-x-4 gap-y-1 px-6 py-6 text-sm text-zinc-500">
          <span>Your files never leave your device.</span>
          <a
            className="underline hover:text-zinc-900 dark:hover:text-zinc-100"
            href="https://github.com/TheRealSRZ/boxy"
          >
            Source on GitHub
          </a>
          <span>MIT license</span>
        </div>
      </footer>
    </div>
  )
}
