import {
  Component,
  createElement,
  lazy,
  Suspense,
  type ComponentType,
  type LazyExoticComponent,
  type ReactNode,
} from 'react'
import { ArrowLeft, Clock } from 'lucide-react'
import { Link, Navigate, useParams } from 'react-router'
import { secondaryButton } from '../lib/formStyles'
import { ProgressBar } from '../components/ProgressBar'
import { NotFound } from '../pages/NotFound'
import { findTool, movedTools, tools, type Tool } from './toolRegistry'

// One lazy component per ready tool, created once at startup
const lazyTools = new Map<string, LazyExoticComponent<ComponentType>>(
  tools.flatMap((t) => (t.load ? [[t.id, lazy(t.load)] as const] : [])),
)

class ToolErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert" className="rounded-xl border border-danger-line bg-danger-soft p-6">
        <h2 className="font-semibold text-danger">This tool didn't load</h2>
        <p className="mt-1 text-sm text-ink-2">
          Check your connection and reload the page. If you're offline, open this tool once while
          online first.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className={`${secondaryButton} mt-4`}
        >
          Reload page
        </button>
      </div>
    )
  }
}

export function ToolRoute() {
  const { toolId } = useParams()
  const moved = toolId && Object.hasOwn(movedTools, toolId) ? movedTools[toolId] : undefined
  if (moved) return <Navigate to={moved} replace />
  const tool = findTool(toolId)
  if (!tool) return <NotFound />
  const ToolComponent = lazyTools.get(tool.id)
  const Icon = tool.icon

  return (
    // The tone class gives the whole page this tool's accent colour
    <article className={`tone-${tool.accent}`}>
      <Link
        to="/"
        className="-ml-1.5 inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-sm font-medium text-ink-2 hover:bg-hover hover:text-ink"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        All tools
      </Link>
      <div className="mt-3 flex items-start gap-4">
        <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-xl bg-accent text-on-accent">
          <Icon aria-hidden="true" className="size-6" />
        </span>
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{tool.name}</h1>
          <p className="mt-1 max-w-3xl text-ink-2">{tool.description}</p>
        </div>
      </div>
      <div className="mt-8">
        {ToolComponent ? (
          <ToolErrorBoundary key={tool.id}>
            <Suspense fallback={<ProgressBar label={`Loading ${tool.name}`} />}>
              {/* The component comes from lazyTools, built once at startup, so it is stable */}
              {createElement(ToolComponent)}
            </Suspense>
          </ToolErrorBoundary>
        ) : (
          <ComingSoon tool={tool} />
        )}
      </div>
    </article>
  )
}

function ComingSoon({ tool }: { tool: Tool }) {
  return (
    <div className="rounded-xl border border-dashed border-accent-line bg-surface p-8 text-center">
      <Clock aria-hidden="true" className="mx-auto size-8 text-accent-text" />
      <p className="mt-3 font-semibold">Coming in milestone {tool.milestone}</p>
      <p className="mt-1 text-sm text-ink-2">
        Follow progress on{' '}
        <a
          className="font-medium text-accent-text underline underline-offset-2"
          href={`https://github.com/TheRealSRZ/boxy/milestones`}
          target="_blank"
          rel="noreferrer"
        >
          GitHub
        </a>
        .
      </p>
    </div>
  )
}
