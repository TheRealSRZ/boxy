import { Combine, FileImage, Images, Scissors } from 'lucide-react'
import { ModeTabs, type Mode } from '../../components/ModeTabs'
import { ImagesMode } from './ImagesMode'
import { MergeMode } from './MergeMode'
import { SplitMode } from './SplitMode'
import { ToImagesMode } from './ToImagesMode'

type ModeId = 'merge' | 'split' | 'images' | 'pages'

const MODES: Mode<ModeId>[] = [
  {
    id: 'merge',
    label: 'Merge PDFs',
    note: 'Join several PDFs into one',
    icon: Combine,
    panel: MergeMode,
  },
  {
    id: 'split',
    label: 'Split a PDF',
    note: 'Pull out pages or cut it up',
    icon: Scissors,
    panel: SplitMode,
  },
  {
    id: 'images',
    label: 'Images to PDF',
    note: 'Photos or scans into a PDF',
    icon: FileImage,
    panel: ImagesMode,
  },
  {
    id: 'pages',
    label: 'PDF to images',
    note: 'Save pages as JPG, PNG, WebP',
    icon: Images,
    panel: ToImagesMode,
  },
]

/** Four PDF tools on one page */
export default function PdfTools() {
  return <ModeTabs label="PDF tools" idPrefix="pdf" modes={MODES} />
}
