import {
  Component,
  createElement,
  lazy,
  Suspense,
  type ComponentType,
  type LazyExoticComponent,
  type ReactNode,
} from 'react'
import { Link, useParams } from 'react-router'
import { ProgressBar } from '../components/ProgressBar'
import { NotFound } from '../pages/NotFound'
import { findTool, tools, type Tool } from './toolRegistry'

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
      <div role="alert" className="rounded-lg border border-red-200 p-6 dark:border-red-900">
        <h2 className="font-medium">This tool didn't load</h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Check your connection and reload the page. If you're offline, open this tool once while
          online first.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-4 rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
        >
          Reload page
        </button>
      </div>
    )
  }
}

export function ToolRoute() {
  const { toolId } = useParams()
  const tool = findTool(toolId)
  if (!tool) return <NotFound />
  const ToolComponent = lazyTools.get(tool.id)

  return (
    <article>
      <Link to="/" className="text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100">
        ← All tools
      </Link>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">{tool.name}</h1>
      <p className="mt-1 text-zinc-600 dark:text-zinc-400">{tool.description}</p>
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
    <div className="rounded-lg border border-dashed border-zinc-300 p-8 text-center dark:border-zinc-700">
      <p className="font-medium">Coming in milestone {tool.milestone}</p>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        Follow progress on{' '}
        <a
          className="underline"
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
