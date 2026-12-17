# Boxy

Free, open-source ease-of-life tools that run entirely in your browser.
Your files never leave your device: no uploads, no accounts, no tracking.

**Live site:** https://TheRealSRZ.github.io/boxy/

## Tools

| Tool                              | What it does                                                                           | Status  |
| --------------------------------- | -------------------------------------------------------------------------------------- | ------- |
| File renamer                      | Rename one file or a whole batch with patterns, numbering, find/replace                | Ready   |
| Image converter                   | To WebP, JPG, PNG, AVIF or ICO, from HEIC, TIFF, SVG and more; resize, crop, watermark | Ready   |
| PDF tools                         | Merge, split, images to PDF, PDF to images; opens password-protected PDFs              | Ready   |
| Document converter                | Word and Google Docs files to PDF with the same fonts, or a PDF to an editable .docx   | Ready   |
| Audio/video converter             | Convert between common formats with ffmpeg.wasm                                        | Planned |
| Audio clip editor                 | Trim, fade and export a clip from a waveform                                           | Planned |
| Video ⇄ GIF                       | Any video to a GIF, or a GIF to an MP4 or WebM video                                   | Planned |
| yt-dlp command builder (optional) | Builds the right yt-dlp command for your OS; downloads nothing itself                  | Planned |

## Privacy

Everything runs locally with WebAssembly and browser APIs. The site is static and has no server.

## Run it locally

You need [Node.js](https://nodejs.org/) LTS and Git.

```bash
git clone https://github.com/TheRealSRZ/boxy.git
cd boxy
npm install
npm run dev
```

Then open the `http://localhost:5173/boxy/` link it prints.

| Command             | What it does                    |
| ------------------- | ------------------------------- |
| `npm run dev`       | Start the dev server            |
| `npm run build`     | Type-check and build to `dist/` |
| `npm run lint`      | Lint with oxlint                |
| `npm run typecheck` | Type-check only                 |
| `npm test`          | Run unit tests with Vitest      |
| `npm run format`    | Format every file with Prettier |

## Tech stack

Vite, React, TypeScript, Tailwind CSS. PDF tools use pdf-lib (the maintained @cantoo fork) and pdf.js. The document converter runs LibreOffice compiled to WebAssembly, served through a service worker that makes the site cross-origin isolated. Tools will add ffmpeg.wasm and wavesurfer.js as they land.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Bug reports and tool ideas are welcome in [Issues](https://github.com/TheRealSRZ/boxy/issues).

## License

[MIT](LICENSE)
