/**
 * Cross-origin isolation, which browsers require before a page may use
 * SharedArrayBuffer (and so threaded WebAssembly, like LibreOffice). GitHub
 * Pages can't send the headers that turn it on, so src/sw.js (built to dist/sw.js) adds them.
 */

const BASE = import.meta.env.BASE_URL
const SW_URL = `${BASE}sw.js`
const RELOADED = 'boxy-isolation-reload'

/** Start the service worker, so the next visit is isolated from the start */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  if (window.crossOriginIsolated) sessionStorage.removeItem(RELOADED)
  navigator.serviceWorker.register(SW_URL, { scope: BASE }).catch(() => {
    // Private windows in some browsers don't allow service workers
  })
}

export type Isolation = 'ready' | 'reloading' | 'unsupported'

/**
 * Make sure this page is isolated. The first time, that means reloading once
 * the service worker is running, so call this before the person adds files.
 */
export async function ensureIsolated(): Promise<Isolation> {
  if (window.crossOriginIsolated) return 'ready'
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return 'unsupported'
  // Reloaded once already and still not isolated: the browser won't allow it
  if (sessionStorage.getItem(RELOADED)) return 'unsupported'
  try {
    await navigator.serviceWorker.register(SW_URL, { scope: BASE })
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
          once: true,
        })
        setTimeout(resolve, 3000)
      })
  } catch {
    return 'unsupported'
  }
  sessionStorage.setItem(RELOADED, '1')
  location.reload()
  return 'reloading'
}
