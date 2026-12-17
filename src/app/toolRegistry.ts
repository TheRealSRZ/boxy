import {
  AudioLines,
  FileInput,
  FileOutput,
  FilePen,
  FileText,
  Film,
  Image,
  SquareTerminal,
  type LucideIcon,
} from 'lucide-react'
import type { ComponentType } from 'react'

/** Each tool has its own colour, set by a .tone-* class in src/index.css */
export type Accent = 'blue' | 'violet' | 'teal' | 'rose' | 'amber' | 'sky' | 'indigo' | 'slate'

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
  accent: Accent
  icon: LucideIcon
}

/**
 * Every tool, in roadmap order. To add a tool:
 * 1. create src/tools/<id>/index.tsx with a default export
 * 2. set status to 'ready' and add load: () => import('../tools/<id>')
 */
export const tools: Tool[] = [
  {
    id: 'file-renamer',
    accent: 'violet',
    icon: FilePen,
    name: 'File renamer',
    description: 'Rename one file or a whole batch with find/replace, numbering and dates.',
    milestone: 'M1',
    status: 'ready',
    load: () => import('../tools/file-renamer'),
  },
  {
    id: 'image-converter',
    accent: 'teal',
    icon: Image,
    name: 'Image converter',
    description:
      'Convert photos to WebP, JPG, PNG, AVIF or icons. Resize, crop, compress and watermark in bulk.',
    milestone: 'M2',
    status: 'ready',
    load: () => import('../tools/image-converter'),
  },
  {
    id: 'pdf-tools',
    accent: 'rose',
    icon: FileText,
    name: 'PDF tools',
    description: 'Merge and split PDFs, turn images into a PDF, or pages into images.',
    milestone: 'M3',
    status: 'ready',
    load: () => import('../tools/pdf-tools'),
  },
  {
    id: 'media-converter',
    accent: 'amber',
    icon: Film,
    name: 'Audio/video converter',
    description: 'Convert MP4, WebM, MP3, WAV and more with ffmpeg.wasm.',
    milestone: 'M5',
    status: 'planned',
  },
  {
    id: 'audio-editor',
    accent: 'sky',
    icon: AudioLines,
    name: 'Audio clip editor',
    description: 'Trim, fade and export a clip from a waveform.',
    milestone: 'M6',
    status: 'planned',
  },
  {
    id: 'docx-to-pdf',
    accent: 'indigo',
    icon: FileOutput,
    name: 'DOCX to PDF',
    description: 'Turn Word documents into PDFs.',
    milestone: 'M7',
    status: 'planned',
  },
  {
    id: 'pdf-to-docx',
    accent: 'blue',
    icon: FileInput,
    name: 'PDF to DOCX',
    description: 'Turn a PDF into an editable Word file.',
    milestone: 'M8',
    status: 'planned',
  },
  {
    id: 'ytdlp-command',
    accent: 'slate',
    icon: SquareTerminal,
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
