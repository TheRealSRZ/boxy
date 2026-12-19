import { defaultSchema } from 'rehype-sanitize'
import type { Options as Schema } from 'rehype-sanitize'

const boxyClass = /^boxy-[a-z0-9-]+$/
type Attrs = NonNullable<Schema['attributes']>[string]
const colourAttrs: Attrs = [
  ['dataBoxyColor', /^#[0-9a-f]{3,8}$/i],
  ['dataBoxyValue', /^\d{1,3}$/],
]
const boxyAttrs: Attrs = [['className', boxyClass], ...colourAttrs]

/**
 * GitHub's rules for what HTML a Markdown file may contain (rehype-sanitize's
 * default), plus the classes Boxy's own additions, alerts and maths use.
 * Everything a document produces passes through this, its raw HTML included.
 */
export const schema: Schema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'mark', 'nav'],
  attributes: {
    ...defaultSchema.attributes,
    span: [...(defaultSchema.attributes?.span ?? []), ...boxyAttrs],
    mark: boxyAttrs,
    kbd: [...(defaultSchema.attributes?.kbd ?? [])],
    nav: [['className', 'boxy-toc']],
    div: [
      ...(defaultSchema.attributes?.div ?? []),
      ...colourAttrs,
      ['className', boxyClass, 'markdown-alert', /^markdown-alert-[a-z]+$/],
    ],
    p: [...(defaultSchema.attributes?.p ?? []), ['className', boxyClass, 'markdown-alert-title']],
    table: [...(defaultSchema.attributes?.table ?? []), ['className', 'boxy-frontmatter']],
    code: [['className', /^language-./, 'math-inline', 'math-display']],
  },
  protocols: {
    ...defaultSchema.protocols,
    // data: images are checked again where they're shown (only data:image/…)
    src: [...(defaultSchema.protocols?.src ?? []), 'data'],
  },
}
