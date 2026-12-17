import { Clapperboard, Film, Music, Video } from 'lucide-react'
import { ModeTabs, type Mode } from '../../components/ModeTabs'
import { AudioMode } from './AudioMode'
import { FromGifMode } from './FromGifMode'
import { ToGifMode } from './ToGifMode'
import { VideoMode } from './VideoMode'

type ModeId = 'video' | 'audio' | 'to-gif' | 'from-gif'

const MODES: Mode<ModeId>[] = [
  {
    id: 'video',
    label: 'Convert video',
    note: 'MP4, WebM, MKV, MOV; resize and compress',
    icon: Video,
    panel: VideoMode,
  },
  {
    id: 'audio',
    label: 'Convert audio',
    note: 'MP3, WAV, M4A, FLAC; or sound from a video',
    icon: Music,
    panel: AudioMode,
  },
  {
    id: 'to-gif',
    label: 'Video to GIF',
    note: 'A GIF or animated WebP from a clip',
    icon: Clapperboard,
    panel: ToGifMode,
  },
  {
    id: 'from-gif',
    label: 'GIF to video',
    note: 'A much smaller MP4 or WebM',
    icon: Film,
    panel: FromGifMode,
  },
]

/** Audio and video conversions, and Video ⇄ GIF, on one page */
export default function MediaConverter() {
  return <ModeTabs label="Audio/video converter" idPrefix="av" modes={MODES} />
}
