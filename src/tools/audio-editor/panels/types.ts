import type { RefObject } from 'react'
import type { Notify } from '../../../components/toastContext'
import type { EditorDoc } from '../editorState'
import type { EditorOptions, FxSettings } from '../fxSettings'
import type { ExportOptions } from '../lib/exportPlan'
import type { Tags } from '../lib/decode'
import type { EditorApi } from '../useEditor'
import type { WaveformHandle } from '../Waveform'

export type Setter<O> = <K extends keyof O>(key: K, value: O[K]) => void

/** What the Basic and Advanced panels work with */
export interface PanelProps {
  editor: EditorApi
  doc: EditorDoc
  fx: FxSettings
  setFx: Setter<FxSettings>
  options: EditorOptions
  setOption: Setter<EditorOptions>
  exportOptions: ExportOptions
  setExport: Setter<ExportOptions>
  tags: Tags
  setTags: (t: Tags) => void
  loadExport: (o: ExportOptions) => void
  waveform: RefObject<WaveformHandle | null>
  notify: Notify
}
