import { FileInput, FileOutput } from 'lucide-react'
import { ModeTabs, type Mode } from '../../components/ModeTabs'
import { ToDocxMode } from './ToDocxMode'
import { ToPdfMode } from './ToPdfMode'

type ModeId = 'to-pdf' | 'to-docx'

const MODES: Mode<ModeId>[] = [
  {
    id: 'to-pdf',
    label: 'Word to PDF',
    note: 'Word or Google Docs files, same fonts and layout',
    icon: FileOutput,
    panel: ToPdfMode,
  },
  {
    id: 'to-docx',
    label: 'PDF to Word',
    note: 'An editable .docx for Word or Google Docs',
    icon: FileInput,
    panel: ToDocxMode,
  },
]

/** Word documents to PDF and back, on one page */
export default function DocConverter() {
  return (
    <ModeTabs
      label="Document converter"
      idPrefix="doc"
      modes={MODES}
      columns="grid-cols-1 sm:grid-cols-2"
    />
  )
}
