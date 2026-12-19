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
| Audio/video converter             | Video to MP4, WebM, MKV or MOV; audio to MP3, WAV, M4A, FLAC; video ⇄ GIF              | Ready   |
| Audio clip editor                 | Cut, fade, clean up and level a sound on its waveform; effects, markers; MP3, WAV, M4A | Ready   |
| Markdown viewer                   | Read .md files as GitHub shows them, plus Boxy colours; edit, save as HTML or PDF      | Ready   |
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

Vite, React, TypeScript, Tailwind CSS. PDF tools use pdf-lib (the maintained @cantoo fork) and pdf.js. The document converter runs LibreOffice compiled to WebAssembly, and the audio/video converter runs ffmpeg.wasm (multithreaded where the browser allows), with a fast mode that converts videos with the browser's own encoders (WebCodecs, through Mediabunny) in Chrome, Edge and Opera. A service worker makes the site cross-origin isolated and unpacks their files. The audio clip editor draws its own waveform and edits in plain JavaScript, using ffmpeg.wasm for odd formats, speed, pitch and noise reduction. The Markdown viewer uses unified (remark and rehype) with GitHub's HTML allowlist, KaTeX for maths, highlight.js for code and Mermaid for diagrams.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Bug reports and tool ideas are welcome in [Issues](https://github.com/TheRealSRZ/boxy/issues).

## License

[MIT](LICENSE)
