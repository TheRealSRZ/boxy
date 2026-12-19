import { Choices } from '../../components/Controls'
import { Check, Section } from '../../components/Form'
import { ConvertPanel, type ModeSpec } from './ConvertPanel'
import { SelectField, TimeField } from './fields'
import { hasWebCodecs } from './lib/fastSupport'
import {
  checkVideo,
  countVideoAdvanced,
  DEFAULT_VIDEO,
  fastVideo,
  planVideo,
  type VideoFormat,
  type VideoOptions,
} from './lib/video'
import { videoPresets } from './presets'

export const VIDEO_ACCEPT =
  'video/*,.mp4,.m4v,.mov,.mkv,.webm,.avi,.wmv,.flv,.3gp,.3g2,.mpg,.mpeg,.ts,.mts,.m2ts,.ogv,.vob'

const FAST_AVAILABLE = hasWebCodecs()

const FORMAT_LABEL: Record<VideoFormat, string> = {
  mp4: 'MP4',
  webm: 'WebM',
  mkv: 'MKV',
  mov: 'MOV',
}

const spec: ModeSpec<VideoOptions> = {
  id: 'av-video',
  accept: VIDEO_ACCEPT,
  hint: 'MP4, MOV, MKV, WebM, AVI, WMV and most other videos',
  kind: 'video',
  noun: ['video', 'videos'],
  defaults: DEFAULT_VIDEO,
  presets: videoPresets,
  countAdvanced: countVideoAdvanced,
  check: checkVideo,
  plan: planVideo,
  fast: fastVideo,
  action: (o, n) =>
    n === 1
      ? `Convert to ${FORMAT_LABEL[o.format]}`
      : `Convert ${n} videos to ${FORMAT_LABEL[o.format]}`,
  zipName: 'boxy-videos.zip',
  settingsHelp:
    'Basic picks the format, quality and size. Advanced cuts a part out, picks the codec and encoding speed, changes the frame rate, turns or flips the picture, and removes sound or hidden details.',
  listHelp:
    "Each video becomes its own file, named after it, converted right here in your browser. Where it can, your browser's own video encoder does it (fast mode, often on the graphics chip); otherwise ffmpeg does, which takes longer. The time left shows as it goes.",
  basic: (o, set) => (
    <>
      <Section title="Format">
        <Choices
          label="Convert to"
          name="av-video-format"
          value={o.format}
          onChange={(v) => set('format', v)}
          columns="grid-cols-2 sm:grid-cols-4"
          help="MP4 plays everywhere. WebM is for websites. MKV holds almost anything. MOV is Apple's format, for iMovie and Final Cut."
          choices={[
            { id: 'mp4', label: 'MP4', note: 'Plays everywhere' },
            { id: 'webm', label: 'WebM', note: 'For websites' },
            { id: 'mkv', label: 'MKV', note: 'Holds anything' },
            { id: 'mov', label: 'MOV', note: 'For Apple apps' },
          ]}
        />
      </Section>
      <Section title="Quality and size">
        <Choices
          label="Quality"
          name="av-video-quality"
          value={o.quality}
          onChange={(v) => set('quality', v)}
          columns="grid-cols-2 sm:grid-cols-4"
          help="Same as original copies the video as it is when the new format can hold it, which takes seconds and loses nothing. Otherwise it re-encodes at the highest quality. Smaller files lose some detail you may see in fast motion."
          choices={[
            { id: 'original', label: 'Same as original', note: 'Fastest when it can copy' },
            { id: 'high', label: 'High', note: 'Hard to tell apart' },
            { id: 'balanced', label: 'Balanced', note: 'Good for sharing' },
            { id: 'small', label: 'Smallest', note: 'For email and chat' },
          ]}
        />
        <Choices
          label="Size"
          name="av-video-size"
          value={o.size}
          onChange={(v) => set('size', v)}
          columns="grid-cols-3 sm:grid-cols-6"
          help="The height of a wide video, or the width of a tall one. Videos already smaller keep their size: nothing is made bigger."
          choices={[
            { id: 0, label: 'Original' },
            { id: 2160, label: '4K' },
            { id: 1080, label: '1080p' },
            { id: 720, label: '720p' },
            { id: 480, label: '480p' },
            { id: 360, label: '360p' },
          ]}
        />
      </Section>
    </>
  ),
  advanced: (o, set) => (
    <>
      <Section
        title="Cut"
        description="Keep only part of the video. Leave empty to keep all of it."
      >
        <TimeField
          label="Start"
          value={o.start}
          onChange={(v) => set('start', v)}
          placeholder="0:00"
          help="Seconds (90) or minutes:seconds (1:30). Decimals work too, like 1:30.5."
        />
        <TimeField
          label="End"
          value={o.end}
          onChange={(v) => set('end', v)}
          placeholder="The end"
          help="The time in the original video where the part ends, not its length."
        />
      </Section>
      <Section title="Encoding">
        <SelectField
          label="Video codec"
          value={o.format === 'webm' ? 'vp8' : o.codec}
          onChange={(v) => v !== 'vp8' && set('codec', v)}
          choices={
            o.format === 'webm'
              ? [{ id: 'vp8', label: 'VP9 or VP8 (WebM)' }]
              : [
                  { id: 'h264', label: 'H.264 (plays everywhere)' },
                  { id: 'h265', label: 'H.265 / HEVC (smaller, slower)' },
                ]
          }
          help="H.264 plays on every device. H.265 makes files about half the size at the same quality, but takes several times longer here and older Windows PCs may need an extension to play it. WebM uses VP9 in fast mode, else VP8."
        />
        <SelectField
          label="Encoding speed"
          value={o.speed}
          onChange={(v) => set('speed', v)}
          choices={[
            { id: 'faster', label: 'Faster, bigger file' },
            { id: 'balanced', label: 'Balanced' },
            { id: 'smaller', label: 'Slower, smaller file' },
          ]}
          help="How hard the encoder works to save space. The quality stays the same; only the file size and the wait change. Slower, smaller file always uses ffmpeg, not fast mode."
        />
        <SelectField
          label="Frame rate"
          value={o.fps}
          onChange={(v) => set('fps', v)}
          choices={[
            { id: 0, label: 'Same as original' },
            { id: 60, label: '60 fps' },
            { id: 30, label: '30 fps' },
            { id: 24, label: '24 fps (film)' },
            { id: 15, label: '15 fps' },
          ]}
          help="Frames per second. Lowering it makes files smaller; motion looks less smooth. Videos already at a lower rate keep theirs."
        />
      </Section>
      <Section title="Picture and sound">
        <SelectField
          label="Turn"
          value={o.rotate}
          onChange={(v) => set('rotate', v)}
          choices={[
            { id: 0, label: 'No turn' },
            { id: 90, label: '90° clockwise' },
            { id: 180, label: 'Upside down (180°)' },
            { id: 270, label: '90° anticlockwise' },
          ]}
          help="For videos filmed with the phone held the wrong way."
        />
        <div className="flex flex-col gap-2 sm:col-span-2">
          <Check
            label="Mirror (flip left to right)"
            checked={o.flip}
            onChange={(v) => set('flip', v)}
            help="Swaps left and right, like undoing a front camera's mirror image."
          />
          <Check
            label="Remove the sound"
            checked={o.audio === 'remove'}
            onChange={(v) => set('audio', v ? 'remove' : 'keep')}
          />
          <Check
            label="Remove hidden details"
            checked={o.stripMetadata}
            onChange={(v) => set('stripMetadata', v)}
            help="Takes out the recording date, phone model, GPS location, title and chapters stored inside the file."
          />
          {FAST_AVAILABLE && (
            <Check
              label="Fast mode (use your browser's video encoder)"
              checked={o.hardware}
              onChange={(v) => set('hardware', v)}
              help="Converts with your browser's built-in encoder, usually on the graphics chip: often several times faster. Files may come out a little bigger. Turn it off to always use ffmpeg, or if a video looks wrong."
            />
          )}
        </div>
      </Section>
    </>
  ),
}

export function VideoMode() {
  return <ConvertPanel spec={spec} />
}
