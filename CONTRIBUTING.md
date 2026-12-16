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

## Before you push

```bash
npm run lint
npm run format
npm run typecheck
npm test
npm run build
```
