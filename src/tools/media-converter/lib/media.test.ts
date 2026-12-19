import { describe, expect, it } from 'vitest'
import { DEFAULT_AUDIO, planAudio } from './audio'
import { DEFAULT_FROM_GIF, DEFAULT_TO_GIF, planFromGif, planToGif } from './gif'
import { explain } from './job'
import { PlanError } from './plan'
import { logTime, parseProbe, type MediaInfo } from './probe'
import { formatTime, parseTime, trimFromLength, trimFromText, trimmedLength } from './time'
import { countVideoAdvanced, DEFAULT_VIDEO, fastVideo, planVideo } from './video'

const st = { threaded: false }
const mt = { threaded: true }

const h264: MediaInfo = {
  duration: 10,
  container: 'mov,mp4,m4a,3gp,3g2,mj2',
  video: { codec: 'h264', width: 1920, height: 1080, fps: 30, alpha: false },
  audio: { codec: 'aac', channels: 2, sampleRate: 48000 },
  cover: false,
}

describe('times', () => {
  it('reads seconds, minutes and hours', () => {
    expect(parseTime('90')).toEqual({ ok: true, seconds: 90 })
    expect(parseTime('1:30')).toEqual({ ok: true, seconds: 90 })
    expect(parseTime('1:02:03.5')).toEqual({ ok: true, seconds: 3723.5 })
    expect(parseTime(' 12,5s ')).toEqual({ ok: true, seconds: 12.5 })
    expect(parseTime('')).toEqual({ ok: true, seconds: null })
  })
  it('rejects nonsense', () => {
    expect(parseTime('abc').ok).toBe(false)
    expect(parseTime('1:75').ok).toBe(false)
    expect(parseTime('1.5:20').ok).toBe(false)
  })
  it('formats', () => {
    expect(formatTime(83.5)).toBe('1:23.5')
    expect(formatTime(3725)).toBe('1:02:05')
  })
  it('builds trims', () => {
    expect(trimFromText('1:00', '1:30')).toEqual({ start: 60, length: 30 })
    expect(trimFromText('', '')).toEqual({ start: 0, length: null })
    expect(trimFromText('10', '5')).toHaveProperty('error')
    expect(trimFromLength('2', '0')).toHaveProperty('error')
    expect(trimmedLength({ start: 8, length: 5 }, 10)).toBe(2)
  })
})

describe('ffprobe', () => {
  it('turns sideways phone videos upright', () => {
    const info = parseProbe(
      JSON.stringify({
        streams: [
          {
            codec_type: 'video',
            codec_name: 'hevc',
            width: 1920,
            height: 1080,
            avg_frame_rate: '30000/1001',
            pix_fmt: 'yuv420p',
            side_data_list: [{ rotation: -90 }],
          },
          { codec_type: 'audio', codec_name: 'aac', channels: 2, sample_rate: '44100' },
          { codec_type: 'video', codec_name: 'mjpeg', disposition: { attached_pic: 1 } },
        ],
        format: { duration: '12.5', format_name: 'mov,mp4' },
      }),
    )
    expect(info.video).toMatchObject({ codec: 'hevc', width: 1080, height: 1920, alpha: false })
    expect(info.video!.fps).toBeCloseTo(29.97, 2)
    expect(info.audio).toEqual({ codec: 'aac', channels: 2, sampleRate: 44100 })
    expect(info.cover).toBe(true)
    expect(info.duration).toBe(12.5)
  })
  it('reads progress lines', () => {
    expect(logTime('frame=  120 fps= 40 q=28.0 size=  512kB time=00:01:04.50 bitrate=')).toBe(64.5)
    expect(logTime('time=-577014:32:22.77')).toBeNull()
    expect(logTime('Stream #0:0')).toBeNull()
  })
})

describe('video', () => {
  it('copies when nothing needs re-encoding', () => {
    const p = planVideo({ ...DEFAULT_VIDEO, format: 'mkv' }, h264, st)
    expect(p.copied).toBe(true)
    expect(p.args).toEqual(expect.arrayContaining(['-c:v', 'copy', '-c:a', 'copy']))
    expect(p.input).toEqual([])
  })
  it('re-encodes when trimmed, and seeks before the input', () => {
    const p = planVideo({ ...DEFAULT_VIDEO, start: '2', end: '5' }, h264, st)
    expect(p.copied).toBe(false)
    expect(p.input).toEqual(['-ss', '2', '-t', '3'])
    expect(p.duration).toBe(3)
    expect(p.args).toContain('libx264')
  })
  it('sets x264 threads only on the multithreaded build', () => {
    const o = { ...DEFAULT_VIDEO, quality: 'balanced' as const }
    expect(planVideo(o, h264, mt).args).toContain('threads=4')
    expect(planVideo(o, h264, st).args).not.toContain('threads=4')
  })
  it('scales the short side and turns', () => {
    const p = planVideo({ ...DEFAULT_VIDEO, size: 720, rotate: 90 }, h264, st)
    const vf = p.args[p.args.indexOf('-vf') + 1]
    expect(vf).toContain('transpose=1')
    expect(vf).toContain('scale=720:1280')
  })
  it('uses VP8 and Opus for WebM', () => {
    const p = planVideo({ ...DEFAULT_VIDEO, format: 'webm' }, h264, st)
    expect(p.args).toEqual(expect.arrayContaining(['libvpx', 'libopus']))
  })
  it('tags H.265 for Apple players', () => {
    const p = planVideo({ ...DEFAULT_VIDEO, codec: 'h265' }, h264, st)
    expect(p.args).toEqual(expect.arrayContaining(['libx265', '-tag:v', 'hvc1']))
  })
  it('explains files with no video', () => {
    expect(() => planVideo(DEFAULT_VIDEO, { ...h264, video: undefined }, st)).toThrow(PlanError)
  })
  it('counts advanced settings', () => {
    expect(countVideoAdvanced(DEFAULT_VIDEO)).toBe(0)
    expect(countVideoAdvanced({ ...DEFAULT_VIDEO, flip: true, start: '1' })).toBe(2)
  })
})

describe('audio', () => {
  it('takes the sound from a video as MP3', () => {
    const p = planAudio(DEFAULT_AUDIO, h264)
    expect(p.args).toEqual(['-map', '0:a:0', '-vn', '-c:a', 'libmp3lame', '-b:a', '192k'])
  })
  it('chains speed, loudness, volume and fades', () => {
    const p = planAudio(
      { ...DEFAULT_AUDIO, speed: 2, normalize: true, volume: 3, fadeIn: 1, fadeOut: 2 },
      h264,
    )
    const af = p.args[p.args.indexOf('-af') + 1]
    expect(af).toBe(
      'atempo=2,loudnorm=I=-16:TP=-1.5:LRA=11,volume=3dB,afade=t=in:st=0:d=1,afade=t=out:st=3:d=2',
    )
    expect(p.args).toEqual(expect.arrayContaining(['-ar', '48000']))
    expect(p.duration).toBe(5)
  })
  it('keeps album covers', () => {
    const p = planAudio(DEFAULT_AUDIO, { ...h264, video: undefined, cover: true })
    expect(p.args).toEqual(expect.arrayContaining(['-c:v', 'copy', '-disposition:v:0']))
    const stripped = planAudio({ ...DEFAULT_AUDIO, stripMetadata: true }, { ...h264, cover: true })
    expect(stripped.args).toContain('-vn')
  })
  it('picks a sample rate Opus can write', () => {
    const p = planAudio({ ...DEFAULT_AUDIO, format: 'opus', sampleRate: 22050 }, h264)
    expect(p.args).toEqual(expect.arrayContaining(['-ar', '48000']))
  })
})

describe('GIF', () => {
  it('makes a palette GIF of a part of the video', () => {
    const p = planToGif({ ...DEFAULT_TO_GIF, start: '1', length: '3' }, h264)
    expect(p.input).toEqual(['-ss', '1', '-t', '3'])
    const graph = p.args[p.args.indexOf('-filter_complex') + 1]
    expect(graph).toContain('fps=15,scale=480:-1')
    expect(graph).toContain('palettegen=max_colors=256')
    expect(p.args).toEqual(expect.arrayContaining(['-loop', '0']))
    expect(p.duration).toBe(3)
  })
  it('plays back and forth at double length', () => {
    const p = planToGif({ ...DEFAULT_TO_GIF, direction: 'boomerang', length: '2' }, h264)
    expect(p.args.join(' ')).toContain('reverse')
    expect(p.duration).toBe(4)
  })
  it('makes animated WebP', () => {
    const p = planToGif({ ...DEFAULT_TO_GIF, format: 'webp', loop: 'once' }, h264)
    expect(p.args).toEqual(expect.arrayContaining(['libwebp', '-loop', '1']))
  })
  it('turns a GIF into an MP4 on a background, repeated', () => {
    const gif: MediaInfo = {
      duration: 2,
      container: 'gif',
      video: { codec: 'gif', width: 301, height: 200, fps: 10, alpha: true },
      cover: false,
    }
    const p = planFromGif({ ...DEFAULT_FROM_GIF, plays: 3 }, gif, st)
    expect(p.input).toEqual(['-stream_loop', '2'])
    expect(p.args.join(' ')).toContain('drawbox=c=#ffffff@1')
    expect(p.duration).toBe(6)
    const clear = planFromGif(
      { ...DEFAULT_FROM_GIF, format: 'webm', keepTransparency: true },
      gif,
      st,
    )
    expect(clear.args.join(' ')).toContain('yuva420p')
  })
})

describe('errors', () => {
  it('names the problem', () => {
    expect(explain(['input.mp4: Invalid data found when processing input'])).toMatch(
      /couldn't be read/,
    )
    expect(explain(['Output file #0 does not contain any stream'])).toMatch(/right kind of track/)
  })
})

describe('fast mode (WebCodecs) plans', () => {
  it('copies what ffmpeg would copy', () => {
    const plan = fastVideo(DEFAULT_VIDEO, h264)!
    expect(plan.video).toEqual({ copy: true })
    expect(plan.audio).toEqual({ copy: true })
    expect(plan.trim).toBeNull()
    expect(plan.container).toBe('mp4')
  })
  it('re-encodes with even sizes, turned and trimmed', () => {
    const plan = fastVideo(
      {
        ...DEFAULT_VIDEO,
        quality: 'balanced',
        size: 720,
        rotate: 90,
        flip: true,
        start: '2',
        end: '6',
      },
      { ...h264, video: { ...h264.video!, width: 1921, height: 1081 } },
    )!
    expect(plan.video).toMatchObject({
      copy: false,
      codecs: ['avc'],
      width: 720,
      height: 1280,
      rotate: 90,
      flip: true,
    })
    expect(plan.audio).toEqual({ copy: false, codec: 'aac', bitrate: 128_000 })
    expect(plan.trim).toEqual({ start: 2, end: 6 })
    expect(plan.duration).toBe(4)
  })
  it('rounds odd sizes down to even ones', () => {
    const odd = { ...h264, video: { ...h264.video!, width: 1921, height: 1081 } }
    const plan = fastVideo({ ...DEFAULT_VIDEO, quality: 'high' }, odd)!
    expect(plan.video).toMatchObject({ width: 1920, height: 1080 })
  })
  it('uses VP9, else VP8, and Opus for WebM', () => {
    const plan = fastVideo({ ...DEFAULT_VIDEO, format: 'webm', quality: 'high' }, h264)!
    expect(plan.video).toMatchObject({ copy: false, codecs: ['vp9', 'vp8'] })
    expect(plan.audio).toEqual({ copy: false, codec: 'opus', bitrate: 160_000 })
  })
  it('only lowers the frame rate', () => {
    const plan = fastVideo({ ...DEFAULT_VIDEO, quality: 'high', fps: 60 }, h264)!
    expect(plan.video).toMatchObject({ frameRate: 0 })
    const lower = fastVideo({ ...DEFAULT_VIDEO, quality: 'high', fps: 24 }, h264)!
    expect(lower.video).toMatchObject({ frameRate: 24 })
  })
  it('drops sound and hidden details when asked', () => {
    const plan = fastVideo({ ...DEFAULT_VIDEO, audio: 'remove', stripMetadata: true }, h264)!
    expect(plan.audio).toBe('drop')
    expect(plan.stripMetadata).toBe(true)
  })
  it('leaves slow, thorough encodes and switched-off fast mode to ffmpeg', () => {
    expect(fastVideo({ ...DEFAULT_VIDEO, speed: 'smaller' }, h264)).toBeNull()
    expect(fastVideo({ ...DEFAULT_VIDEO, hardware: false }, h264)).toBeNull()
    expect(countVideoAdvanced({ ...DEFAULT_VIDEO, hardware: false })).toBe(1)
  })
  it('gives the same errors as ffmpeg', () => {
    expect(() => fastVideo({ ...DEFAULT_VIDEO, start: '20' }, h264)).toThrow(PlanError)
    expect(() => fastVideo(DEFAULT_VIDEO, { ...h264, video: undefined })).toThrow(PlanError)
  })
})
