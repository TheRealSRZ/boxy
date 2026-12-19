import type { Root } from 'hast'
import rehypeHighlight from 'rehype-highlight'
import rehypeKatex from 'rehype-katex'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize from 'rehype-sanitize'
import remarkBreaks from 'remark-breaks'
import remarkDirective from 'remark-directive'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGemoji from 'remark-gemoji'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified, type PluggableList } from 'unified'
import { VFile } from 'vfile'
import type { AdvancedOptions } from '../options'
import { rehypeBoxy, type Heading } from './rehypeBoxy'
import { remarkBoxy, remarkRestoreDirectives, type FrontMatter } from './remarkBoxy'
import { schema } from './schema'

export interface Rendered {
  tree: Root
  headings: Heading[]
  frontMatter: FrontMatter
  /** Languages of ```mermaid blocks etc. are found while showing the tree */
  hasMath: boolean
}

type RenderSettings = Pick<
  AdvancedOptions,
  'boxy' | 'breaks' | 'math' | 'emoji' | 'highlight' | 'frontMatter'
>

/** Unified processors are reused for the same settings */
const cache = new Map<string, ReturnType<typeof build>>()

function build(s: RenderSettings) {
  const remark: PluggableList = [remarkGfm, [remarkFrontmatter, ['yaml']]]
  if (s.math) remark.push(remarkMath)
  if (s.boxy) remark.push(remarkDirective)
  remark.push([remarkRestoreDirectives, { keepKnown: s.boxy }])
  if (s.emoji) remark.push(remarkGemoji)
  if (s.breaks) remark.push(remarkBreaks)
  remark.push([remarkBoxy, { boxy: s.boxy, showFrontMatter: s.frontMatter }])

  const rehype: PluggableList = [
    rehypeRaw,
    [rehypeSanitize, schema],
    [rehypeBoxy, { boxy: s.boxy }],
  ]
  if (s.math)
    rehype.push([
      rehypeKatex,
      { throwOnError: false, strict: 'ignore', maxSize: 50, maxExpand: 500 },
    ])
  if (s.highlight)
    rehype.push([rehypeHighlight, { plainText: ['mermaid', 'math', 'text', 'txt', 'plain'] }])

  return (
    unified()
      .use(remarkParse)
      .use(remark)
      // Ids from the document get GitHub's user-content- prefix when sanitised
      .use(remarkRehype, { allowDangerousHtml: true, clobberPrefix: '' })
      .use(rehype)
  )
}

/** Markdown text → a safe HTML tree (hast) plus its headings and front matter */
export function renderMarkdown(markdown: string, settings: RenderSettings): Rendered {
  const key = JSON.stringify([
    settings.boxy,
    settings.breaks,
    settings.math,
    settings.emoji,
    settings.highlight,
    settings.frontMatter,
  ])
  let processor = cache.get(key)
  if (!processor) {
    processor = build(settings)
    cache.set(key, processor)
  }
  const file = new VFile({ value: markdown })
  const tree = processor.runSync(processor.parse(file), file) as Root
  return {
    tree,
    headings: file.data.headings ?? [],
    frontMatter: file.data.frontMatter ?? {},
    hasMath: settings.math && /\$|```math/.test(markdown),
  }
}
