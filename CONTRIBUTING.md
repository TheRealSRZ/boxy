# Contributing to Boxy

Thanks for helping out. Boxy is a static site: every tool must run fully in the browser, with no server and no uploads.

## Workflow

1. Pick an issue, or open one first for anything new.
2. Create a branch from `main`, for example `feat/file-renamer`.
3. Keep each pull request to one issue. CI must pass (lint, format, typecheck, build).
4. Pull requests are squash-merged.

## Adding a tool

- Put it in its own folder under `src/tools/<tool-name>/`, with `index.tsx` as the page and pure logic in separate files.
- Import shared code from `src/components/` and `src/lib/`, never from another tool's folder.
- Load heavy libraries (ffmpeg.wasm, pdf.js) only inside the tool, so they download only when someone opens it.

## Security

Files people open here are untrusted. The site is on a `<user>.github.io` origin it shares with the owner's other Pages sites, so localStorage and Cache Storage aren't private to Boxy either.

- Render file names, metadata and document text as React text. Never use `dangerouslySetInnerHTML` or `innerHTML`, and never put file content in an `href`.
- The Markdown viewer is the one place a file becomes HTML: it goes through `rehype-sanitize` (GitHub's allowlist, in `src/tools/markdown-viewer/lib/schema.ts`) and is turned into React elements, never `innerHTML`. Its links and images go through its own components: web links open in a new tab, `javascript:` and other schemes are dropped, and web images load only after the person agrees. Diagrams are shown as `<img>` SVGs, which can't run scripts.
- Check the size a file claims before allocating for it (see `MAX_PIXELS` in `src/lib/imageDecode.ts` and `MAX_PAGES` in `src/lib/pages.ts`), and cap anything that unpacks (ZIP parts, WOFF tables).
- Regular expressions that run on file content must take linear time: use `[^<>]*` rather than `[^>]*` or lazy `[\s\S]*?` scans over XML.
- Name downloads and ZIP entries through `safeName` in `src/lib/download.ts` (it's applied in `downloadBlob` and `zipFiles`).
- Treat saved presets as untrusted: `presetStore` drops values whose type doesn't match the defaults.
- Everything runs from this site. The Content-Security-Policy is in `vite.config.ts`: a new cross-origin fetch must be added to `connect-src` there. Big WebAssembly files go through `packedAssets`, which records their SHA-256 for the app and the service worker (`src/sw.js`) to check.
- GitHub Actions are pinned to commit SHAs. Dependabot opens the updates.

## Look and feel

- Use the colour tokens from `src/index.css` (`bg-surface`, `text-ink-2`, `bg-accent`, `text-danger`…), never raw Tailwind palette colours, so light and dark mode keep working. Each tool gets its own accent with `accent` in `src/app/toolRegistry.ts`.
- Shared class names for inputs and buttons live in `src/lib/formStyles.ts`.
- Report anything that goes wrong with `useToast()` from `src/components/toastContext.ts`: name the problem and how to fix it.
- Add extra explanations with `help` on `Field`, `Section` and `Check` (a "?" tooltip), not with longer labels.
- Use `NumberInput` for numbers: it fixes out-of-range values when the box loses focus and says what it changed.

## Before you push

```bash
npm run lint
npm run format
npm run typecheck
npm test
npm run build
```
