import {
  AudioLines,
  BookOpenText,
  FileType2,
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
    id: 'doc-converter',
    accent: 'indigo',
    icon: FileType2,
    name: 'Document converter',
    description:
      'Turn Word and Google Docs files into PDFs with the same fonts and layout, or a PDF back into an editable Word file.',
    milestone: 'M7 + M8',
    status: 'ready',
    load: () => import('../tools/doc-converter'),
  },
  {
    id: 'media-converter',
    accent: 'amber',
    icon: Film,
    name: 'Audio/video converter',
    description:
      'Convert videos and audio between MP4, MOV, WebM, MP3, WAV and more. Turn clips into GIFs, or GIFs into videos.',
    milestone: 'M5',
    status: 'ready',
    load: () => import('../tools/media-converter'),
  },
  {
    id: 'audio-editor',
    accent: 'sky',
    icon: AudioLines,
    name: 'Audio clip editor',
    description:
      'Cut, fade, clean up and level a sound on its waveform, add effects and markers, then save it as MP3, WAV, M4A and more.',
    milestone: 'M6',
    status: 'ready',
    load: () => import('../tools/audio-editor'),
  },
  {
    id: 'markdown-viewer',
    accent: 'blue',
    icon: BookOpenText,
    name: 'Markdown viewer',
    description:
      'Read .md files the way GitHub shows them, with Boxy colours, callouts, maths and diagrams. Edit, then save as Markdown, HTML or PDF.',
    milestone: 'M10',
    status: 'ready',
    load: () => import('../tools/markdown-viewer'),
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

/** Old addresses that now open part of another tool */
export const movedTools: Record<string, string> = {
  'video-gif': '/media-converter?do=to-gif',
}

export function findTool(id: string | undefined): Tool | undefined {
  return tools.find((t) => t.id === id)
}
