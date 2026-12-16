import type { ComponentType } from 'react'

export type ToolStatus = 'ready' | 'planned'

export interface Tool {
  /** URL slug: /boxy/#/<id>. Also the folder name under src/tools/. */
  id: string
  name: string
  description: string
  /** GitHub milestone this tool ships in */
  milestone: string
  status: ToolStatus
  /** Lazy import of src/tools/<id>/index.tsx. Leave out until the tool exists. */
  load?: () => Promise<{ default: ComponentType }>
  optional?: boolean
}

/**
 * Every tool, in roadmap order. To add a tool:
 * 1. create src/tools/<id>/index.tsx with a default export
 * 2. set status to 'ready' and add load: () => import('../tools/<id>')
 */
export const tools: Tool[] = [
  {
    id: 'file-renamer',
    name: 'File renamer',
    description: 'Rename one file or a whole batch with find/replace, numbering and dates.',
    milestone: 'M1',
    status: 'ready',
    load: () => import('../tools/file-renamer'),
  },
  {
    id: 'image-converter',
    name: 'Image converter',
    description:
      'Convert photos to WebP, JPG, PNG, AVIF or icons. Resize, crop, compress and watermark in bulk.',
    milestone: 'M2',
    status: 'ready',
    load: () => import('../tools/image-converter'),
  },
  {
    id: 'pdf-tools',
    name: 'PDF tools',
    description: 'Merge and split PDFs, turn images into a PDF, or pages into images.',
    milestone: 'M3',
    status: 'planned',
  },
  {
    id: 'media-converter',
    name: 'Audio/video converter',
    description: 'Convert MP4, WebM, MP3, WAV and more with ffmpeg.wasm.',
    milestone: 'M5',
    status: 'planned',
  },
  {
    id: 'audio-editor',
    name: 'Audio clip editor',
    description: 'Trim, fade and export a clip from a waveform.',
    milestone: 'M6',
    status: 'planned',
  },
  {
    id: 'docx-to-pdf',
    name: 'DOCX to PDF',
    description: 'Turn Word documents into PDFs.',
    milestone: 'M7',
    status: 'planned',
  },
  {
    id: 'pdf-to-docx',
    name: 'PDF to DOCX',
    description: 'Turn a PDF into an editable Word file.',
    milestone: 'M8',
    status: 'planned',
  },
  {
    id: 'ytdlp-command',
    name: 'yt-dlp command builder',
    description: 'Build the right yt-dlp command for your system. Downloads nothing itself.',
    milestone: 'M9',
    status: 'planned',
    optional: true,
  },
]

export function findTool(id: string | undefined): Tool | undefined {
  return tools.find((t) => t.id === id)
}
