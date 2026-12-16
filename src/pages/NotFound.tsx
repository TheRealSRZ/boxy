import { Link } from 'react-router'
import { primaryButton } from '../lib/formStyles'

export function NotFound() {
  return (
    <div className="py-16 text-center">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="mt-2 text-ink-2">That tool doesn't exist (yet).</p>
      <Link to="/" className={`${primaryButton} mt-6`}>
        See all tools
      </Link>
    </div>
  )
}
