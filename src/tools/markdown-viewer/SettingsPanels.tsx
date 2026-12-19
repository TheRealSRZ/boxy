import { Choices } from '../../components/Controls'
import { Check, Field, Section } from '../../components/Form'
import { NumberInput } from '../../components/NumberInput'
import { PresetsPanel } from '../../components/PresetsPanel'
import type { AdvancedOptions, ViewOptions } from './options'
import { viewerPresets } from './presets'

interface Props {
  options: ViewOptions
  setOptions: (o: ViewOptions) => void
}

export function BasicPanel({ options, setOptions }: Props) {
  const set = <K extends keyof ViewOptions>(key: K, value: ViewOptions[K]) =>
    setOptions({ ...options, [key]: value })
  return (
    <Section
      title="Reading"
      description="How documents look on this page, when printed and when saved as HTML."
    >
      <Choices
        label="Font"
        name="mv-font"
        value={options.font}
        onChange={(v) => set('font', v)}
        help="Fonts for the document only. Code always uses a monospace font."
        choices={[
          { id: 'github', label: 'GitHub', note: "Your system's font, like GitHub" },
          { id: 'boxy', label: 'Easy to read', note: 'Atkinson Hyperlegible' },
          { id: 'serif', label: 'Book', note: 'A serif font for long reads' },
        ]}
      />
      <Choices
        label="Page width"
        name="mv-width"
        value={options.width}
        onChange={(v) => set('width', v)}
        help="How wide lines of text can get. Shorter lines are easier to follow."
        choices={[
          { id: 'narrow', label: 'Narrow', note: 'Short lines' },
          { id: 'normal', label: 'GitHub', note: 'As wide as on GitHub' },
          { id: 'full', label: 'Full', note: 'Use all the space' },
        ]}
      />
      <Choices
        label="Page colours"
        name="mv-theme"
        value={options.theme}
        onChange={(v) => set('theme', v)}
        help="Light or dark for the document only. Follow Boxy uses the switch at the top of the page."
        choices={[
          { id: 'site', label: 'Follow Boxy', note: 'Light or dark, like the site' },
          { id: 'light', label: 'Light', note: 'Dark text on white' },
          { id: 'dark', label: 'Dark', note: 'Light text on dark' },
        ]}
      />
      <Field label="Text size (%)" hint="100 is GitHub's size.">
        {(id) => (
          <NumberInput
            id={id}
            name="Text size"
            value={options.size}
            fallback={100}
            min={60}
            max={200}
            step={10}
            onChange={(v) => set('size', v)}
          />
        )}
      </Field>
      <div className="flex items-end pb-2">
        <Check
          label="Show the outline beside the document"
          checked={options.outline}
          onChange={(v) => set('outline', v)}
          help="A list of the document's headings that stays in view on wide screens. Click one to jump to it."
        />
      </div>
    </Section>
  )
}

export function AdvancedPanel({ options, setOptions }: Props) {
  const a = options.advanced
  const set = <K extends keyof AdvancedOptions>(key: K, value: AdvancedOptions[K]) =>
    setOptions({ ...options, advanced: { ...a, [key]: value } })
  return (
    <>
      <Section title="Markdown" description="Which kinds of Markdown are understood.">
        <Check
          label="Boxy Markdown colours"
          checked={a.boxy}
          onChange={(v) => set('boxy', v)}
          help="Coloured text like :red[this], ==highlights==, :badge[badges], coloured :::box sections, extra callouts, progress bars and colour swatches. Turn off to see a file exactly as GitHub shows it."
        />
        <Check
          label="Emoji shortcodes like :smile:"
          checked={a.emoji}
          onChange={(v) => set('emoji', v)}
        />
        <Check
          label="Every line break starts a new line"
          checked={a.breaks}
          onChange={(v) => set('breaks', v)}
          help="GitHub joins lines in .md files into one paragraph (you need a blank line or two spaces at the end of a line to break it), but keeps line breaks in comments. Turn this on for notes written like comments."
        />
        <Check
          label="Show front matter as a table"
          checked={a.frontMatter}
          onChange={(v) => set('frontMatter', v)}
          help="Front matter is the block between --- lines at the very top of a file. GitHub shows it as a table."
        />
      </Section>
      <Section title="Code, maths and diagrams">
        <Check
          label="Colour code by language"
          checked={a.highlight}
          onChange={(v) => set('highlight', v)}
        />
        <Check
          label="Wrap long lines of code"
          checked={a.wrapCode}
          onChange={(v) => set('wrapCode', v)}
        />
        <Check
          label="Maths formulas"
          checked={a.math}
          onChange={(v) => set('math', v)}
          help="Formulas between $ signs, $$ blocks and ```math blocks, drawn with KaTeX as GitHub does."
        />
        <Check
          label="Mermaid diagrams"
          checked={a.diagrams}
          onChange={(v) => set('diagrams', v)}
          help="Flowcharts, sequence diagrams, pie charts and more from ```mermaid blocks, as on GitHub. The diagram drawer downloads the first time a document has one (under 1 MB)."
        />
      </Section>
      <Section title="Privacy">
        <Check
          label="Always load images from other websites"
          checked={a.webImages}
          onChange={(v) => set('webImages', v)}
          help="Images like badges are often on other sites. Loading one tells that site your address and that you opened the file, so Boxy asks first unless this is on."
        />
      </Section>
      <PresetsPanel
        store={viewerPresets}
        options={options}
        onLoad={setOptions}
        description="Save how you like to read, and switch back to it in one click."
      />
    </>
  )
}
