import { toHtml } from 'hast-util-to-html'
import { describe, expect, test } from 'vitest'
import { DEFAULT_ADVANCED } from '../options'
import { renderMarkdown } from './pipeline'

const html = (md: string, settings: Partial<typeof DEFAULT_ADVANCED> = {}) =>
  toHtml(renderMarkdown(md, { ...DEFAULT_ADVANCED, ...settings }).tree)

describe('GitHub Markdown', () => {
  test('tables, task lists, strikethrough and footnotes', () => {
    const out = html('| a |\n|---|\n| 1 |\n\n- [x] done\n\n~~old~~ note[^1]\n\n[^1]: Foot')
    expect(out).toContain('<td>1</td>')
    expect(out).toContain('<input type="checkbox" checked disabled>')
    expect(out).toContain('<del>old</del>')
    expect(out).toContain('id="user-content-fn-1"')
  })

  test('headings get GitHub ids and an outline', () => {
    const r = renderMarkdown(
      '# Hello World\n\n## Hello World\n\n### Set-up & run',
      DEFAULT_ADVANCED,
    )
    expect(r.headings.map((h) => h.id)).toEqual([
      'user-content-hello-world',
      'user-content-hello-world-1',
      'user-content-set-up--run',
    ])
  })

  test('GitHub alerts', () => {
    const out = html('> [!WARNING]\n> Careful')
    expect(out).toContain('class="markdown-alert markdown-alert-warning"')
    expect(out).toContain('<p class="markdown-alert-title">Warning</p>')
    expect(out).toContain('<p>Careful</p>')
  })

  test('an unknown alert type stays a quote', () => {
    expect(html('> [!NOPE]\n> text')).toContain('<blockquote>')
  })

  test('emoji shortcodes', () => {
    expect(html('Yay :tada:')).toContain('🎉')
    expect(html('Yay :tada:', { emoji: false })).toContain(':tada:')
  })

  test('maths and code colours', () => {
    expect(html('$x^2$')).toContain('class="katex"')
    expect(html('```js\nconst a = 1\n```')).toContain('hljs-keyword')
    expect(html('```js\nconst a = 1\n```', { highlight: false })).not.toContain('hljs-keyword')
  })

  test('front matter is a table and sets the accent', () => {
    const r = renderMarkdown('---\ntitle: Notes\naccent: purple\n---\n\nHi', DEFAULT_ADVANCED)
    expect(toHtml(r.tree)).toContain('<th>title</th>')
    expect(r.frontMatter).toEqual({ title: 'Notes', accent: 'purple' })
    expect(html('---\ntitle: x\n---\nHi', { frontMatter: false })).not.toContain('<table')
  })

  test('single line breaks only with the setting', () => {
    expect(html('a\nb')).not.toContain('<br>')
    expect(html('a\nb', { breaks: true })).toContain('<br>')
  })
})

describe('safety', () => {
  test('scripts, event handlers and javascript: links are removed', () => {
    const out = html(
      '<script>alert(1)</script><img src="x.png" onerror="alert(1)"> <a href="javascript:alert(1)">x</a> <iframe src="https://evil"></iframe> <div style="position:fixed">z</div>',
    )
    expect(out).not.toMatch(/script|onerror|javascript:|iframe|position:fixed/)
  })

  test('a Markdown javascript: link loses its address', () => {
    expect(html('[y](javascript:alert)')).toBe('<p><a>y</a></p>')
  })

  test("ids from the document can't clash with the page", () => {
    expect(html('<span id="main">x</span>')).toContain('id="user-content-main"')
  })

  test('raw HTML GitHub allows is kept', () => {
    const out = html('<details><summary>More</summary>\n\nHidden\n\n</details>\n\n<kbd>Ctrl</kbd>')
    expect(out).toContain('<details>')
    expect(out).toContain('<kbd>Ctrl</kbd>')
  })

  test('a made-up colour class or style from raw HTML is dropped', () => {
    const out = html(
      '<span class="evil boxy-text" data-boxy-color="red;background:url(x)">x</span>',
    )
    expect(out).not.toContain('evil')
    expect(out).not.toContain('url(')
  })
})

describe('Boxy Markdown', () => {
  test('coloured text by name and by hex', () => {
    expect(html(':red[stop]')).toContain('<span class="boxy-text boxy-c-red">stop</span>')
    expect(html(':color[go]{#22aa55}')).toContain('style="--c: #22aa55"')
    expect(html(':color[go]{color=blue}')).toContain('boxy-c-blue')
    expect(html(':color[go]{.teal}')).toContain('boxy-c-teal')
  })

  test('formatting inside colours is kept', () => {
    expect(html(':blue[**bold**]')).toContain(
      '<span class="boxy-text boxy-c-blue"><strong>bold</strong></span>',
    )
  })

  test('highlights, badges, progress and keys', () => {
    expect(html('a ==b== c')).toContain('<mark class="boxy-mark">b</mark>')
    expect(html(':mark[x]{green}')).toContain('<mark class="boxy-mark boxy-c-green">x</mark>')
    expect(html(':badge[New]{green}')).toContain('class="boxy-badge boxy-c-green"')
    expect(html(':progress[Done 70%]{teal}')).toContain('--value: 70%')
    expect(html(':progress{value=250}')).toContain('--value: 100%')
    expect(html(':kbd[Ctrl]')).toContain('<kbd>Ctrl</kbd>')
  })

  test('== in code is left alone', () => {
    expect(html('`a == b` and `==x==`')).not.toContain('<mark')
  })

  test('boxes, extra callouts and Docusaurus admonitions', () => {
    const box = html(':::box[Title]{green}\nInside\n:::')
    expect(box).toContain('class="boxy-box boxy-c-green"')
    expect(box).toContain('<p class="boxy-box-title">Title</p>')
    expect(html('> [!SUCCESS]\n> Done')).toContain('markdown-alert-success')
    expect(html('> [!TIP] My title\n> body')).toContain(
      '<p class="markdown-alert-title">My title</p>',
    )
    expect(html(':::danger\nHot\n:::')).toContain('markdown-alert-caution')
  })

  test('a table of contents', () => {
    const out = html('::toc\n\n# One\n\n## Two')
    expect(out).toContain('<nav class="boxy-toc" aria-label="Contents">')
    expect(out).toContain('<a href="#two">Two</a>')
  })

  test('colour swatches beside colour codes', () => {
    expect(html('`#0969da`')).toContain('class="boxy-swatch"')
    expect(html('`not a colour`')).not.toContain('boxy-swatch')
  })

  test('text that only looks like a directive reads as on GitHub', () => {
    const out = html('At 10:30, see:this and :unknown[**bold**]{a=1} :smile:')
    expect(out).toContain('At 10:30, see:this and :unknown[<strong>bold</strong>]{a=1} 😄')
  })

  test('an unknown block directive keeps its text', () => {
    const out = html(':::mystery\nInside\n:::')
    expect(out).toContain(':::mystery')
    expect(out).toContain('Inside')
  })

  test('turned off, files read exactly as on GitHub', () => {
    const out = html(':red[stop] ==x== :::box\n\n> [!SUCCESS]\n> y\n\n> [!TIP] Title\n> z', {
      boxy: false,
    })
    expect(out).toContain(':red[stop] ==x== :::box')
    expect(out).not.toContain('markdown-alert')
    expect(out).not.toContain('<mark')
  })
})
