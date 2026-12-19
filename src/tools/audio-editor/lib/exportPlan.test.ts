import { describe, expect, it } from 'vitest'
import { EMPTY_TAGS, type Tags } from './decode'
import {
  checkExport,
  cleanTag,
  countExportAdvanced,
  DEFAULT_EXPORT,
  exportName,
  exportWarning,
  MAX_TAG_LENGTH,
  planExport,
  snapRate,
  type ExportOptions,
  type SourceInfo,
} from './exportPlan'

const SRC: SourceInfo = { sampleRate: 44100, channels: 2, duration: 180, hasCover: true }
const TAGS: Tags = {
  ...EMPTY_TAGS,
  title: 'Song',
  artist: 'Band',
  album: 'Record',
  albumArtist: 'Band',
  year: '2024',
  genre: 'Rock',
  track: '3/12',
  comment: 'Nice',
}

const opts = (o: Partial<ExportOptions>): ExportOptions => ({ ...DEFAULT_EXPORT, ...o })

/** The value after a flag, or undefined */
function arg(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag)
  return i >= 0 ? args[i + 1] : undefined
}

function metadata(args: string[]): string[] {
  return args.flatMap((a, i) => (args[i - 1] === '-metadata' ? [a] : []))
}

describe('planExport encoders', () => {
  it('MP3 CBR follows the quality', () => {
    for (const [quality, rate] of [
      ['high', '320k'],
      ['balanced', '192k'],
      ['small', '128k'],
    ] as const) {
      const p = planExport(opts({ quality }), SRC, TAGS)
      expect(arg(p.args, '-c:a')).toBe('libmp3lame')
      expect(arg(p.args, '-b:a')).toBe(rate)
      expect(arg(p.args, '-q:a')).toBeUndefined()
    }
  })

  it('MP3 VBR uses -q:a and wins over a custom bitrate', () => {
    for (const [quality, q] of [
      ['high', '0'],
      ['balanced', '2'],
      ['small', '5'],
    ] as const) {
      const p = planExport(
        opts({ quality, vbr: true, customBitrate: true, bitrate: 96 }),
        SRC,
        TAGS,
      )
      expect(arg(p.args, '-q:a')).toBe(q)
      expect(arg(p.args, '-b:a')).toBeUndefined()
    }
  })

  it('custom bitrates replace the quality', () => {
    const p = planExport(opts({ customBitrate: true, bitrate: 96 }), SRC, TAGS)
    expect(arg(p.args, '-b:a')).toBe('96k')
    const ogg = planExport(opts({ format: 'ogg', customBitrate: true, bitrate: 160 }), SRC, TAGS)
    expect(arg(ogg.args, '-b:a')).toBe('160k')
    expect(arg(ogg.args, '-q:a')).toBeUndefined()
  })

  it('AAC, Vorbis and Opus follow the quality', () => {
    expect(arg(planExport(opts({ format: 'm4a', quality: 'high' }), SRC, TAGS).args, '-b:a')).toBe(
      '256k',
    )
    expect(arg(planExport(opts({ format: 'm4r', quality: 'small' }), SRC, TAGS).args, '-b:a')).toBe(
      '128k',
    )
    const ogg = planExport(opts({ format: 'ogg', quality: 'high' }), SRC, TAGS)
    expect(arg(ogg.args, '-c:a')).toBe('libvorbis')
    expect(arg(ogg.args, '-q:a')).toBe('8')
    expect(arg(planExport(opts({ format: 'ogg', quality: 'small' }), SRC, TAGS).args, '-q:a')).toBe(
      '3',
    )
    const opus = planExport(opts({ format: 'opus', quality: 'small' }), SRC, TAGS)
    expect(arg(opus.args, '-c:a')).toBe('libopus')
    expect(arg(opus.args, '-b:a')).toBe('64k')
    // Higher complexity crashes the browser tab in ffmpeg.wasm
    expect(arg(opus.args, '-compression_level')).toBe('4')
  })

  it('FLAC writes 16 or 24 bits', () => {
    const f16 = planExport(opts({ format: 'flac', bitDepth: 16, dither: false }), SRC, TAGS)
    expect(arg(f16.args, '-sample_fmt')).toBe('s16')
    expect(arg(f16.args, '-compression_level')).toBe('8')
    expect(f16.args).not.toContain('-bits_per_raw_sample')
    expect(f16.args).not.toContain('-af')
    for (const bitDepth of [24, 32] as const) {
      const f = planExport(opts({ format: 'flac', bitDepth }), SRC, TAGS)
      expect(arg(f.args, '-sample_fmt')).toBe('s32')
      expect(arg(f.args, '-bits_per_raw_sample')).toBe('24')
      expect(f.args).not.toContain('-af')
    }
  })

  it('dithers 16-bit FLAC and WAV in the resampler', () => {
    const f = planExport(opts({ format: 'flac', bitDepth: 16, dither: true }), SRC, TAGS)
    expect(arg(f.args, '-af')).toBe('aresample=osr=44100:osf=s16:dither_method=triangular')
    const w = planExport(
      opts({ format: 'wav', bitDepth: 16, dither: true, sampleRate: 22050 }),
      SRC,
      TAGS,
    )
    expect(arg(w.args, '-af')).toBe('aresample=osr=22050:osf=s16:dither_method=triangular')
    expect(planExport(opts({ dither: true }), SRC, TAGS).args).not.toContain('-af')
  })

  it('has a plan for WAV too, without tags', () => {
    for (const [bitDepth, codec] of [
      [16, 'pcm_s16le'],
      [24, 'pcm_s24le'],
      [32, 'pcm_f32le'],
    ] as const) {
      const p = planExport(opts({ format: 'wav', bitDepth }), SRC, TAGS)
      expect(arg(p.args, '-c:a')).toBe(codec)
      expect(arg(p.args, '-f')).toBe('wav')
      expect(metadata(p.args)).toEqual([])
      expect(p.withCover).toBe(false)
      expect(p.ext).toBe('wav')
    }
  })

  it('names the container and extension', () => {
    const cases = [
      ['mp3', 'mp3', 'mp3', 'audio/mpeg'],
      ['m4a', 'ipod', 'm4a', 'audio/mp4'],
      ['m4r', 'ipod', 'm4r', 'audio/mp4'],
      ['flac', 'flac', 'flac', 'audio/flac'],
      ['ogg', 'ogg', 'ogg', 'audio/ogg'],
      ['opus', 'opus', 'opus', 'audio/ogg'],
    ] as const
    for (const [format, muxer, ext, mime] of cases) {
      const p = planExport(opts({ format }), SRC, TAGS)
      expect(p.args.at(-2)).toBe('-f')
      expect(p.args.at(-1)).toBe(muxer)
      expect(p.ext).toBe(ext)
      expect(p.mime).toBe(mime)
      expect(p.args.slice(0, 2)).toEqual(['-map', '0:a'])
    }
  })

  it('adds faststart for M4A and M4R only', () => {
    expect(arg(planExport(opts({ format: 'm4a' }), SRC, TAGS).args, '-movflags')).toBe('+faststart')
    expect(arg(planExport(opts({ format: 'm4r' }), SRC, TAGS).args, '-movflags')).toBe('+faststart')
    expect(planExport(opts({ format: 'mp3' }), SRC, TAGS).args).not.toContain('-movflags')
  })
})

describe('planExport rates and channels', () => {
  it('keeps the clip rate by default', () => {
    const p = planExport(opts({}), SRC, TAGS)
    expect(p.sampleRate).toBe(44100)
    expect(arg(p.args, '-ar')).toBe('44100')
    expect(p.channels).toBe(2)
    expect(arg(p.args, '-ac')).toBe('2')
  })

  it('uses the chosen rate', () => {
    const p = planExport(opts({ format: 'flac', sampleRate: 22050 }), SRC, TAGS)
    expect(p.sampleRate).toBe(22050)
    expect(arg(p.args, '-ar')).toBe('22050')
  })

  it('snaps rates to what the encoder takes', () => {
    const hi = { ...SRC, sampleRate: 96000 }
    expect(planExport(opts({ format: 'mp3' }), hi, TAGS).sampleRate).toBe(48000)
    expect(planExport(opts({ format: 'm4a' }), hi, TAGS).sampleRate).toBe(96000)
    expect(planExport(opts({ format: 'flac' }), hi, TAGS).sampleRate).toBe(96000)
    expect(planExport(opts({ format: 'opus' }), SRC, TAGS).sampleRate).toBe(48000)
    expect(planExport(opts({ format: 'opus', sampleRate: 8000 }), SRC, TAGS).sampleRate).toBe(48000)
    expect(
      planExport(opts({ format: 'ogg' }), { ...SRC, sampleRate: 37800 }, TAGS).sampleRate,
    ).toBe(37800)
  })

  it('snapRate keeps the 44.1 kHz family and picks the nearest otherwise', () => {
    expect(snapRate('mp3', 88200)).toBe(44100)
    expect(snapRate('mp3', 176400)).toBe(44100)
    expect(snapRate('mp3', 96000)).toBe(48000)
    expect(snapRate('mp3', 192000)).toBe(48000)
    expect(snapRate('mp3', 37800)).toBe(32000)
    expect(snapRate('mp3', 11000)).toBe(11025)
    expect(snapRate('mp3', 7000)).toBe(8000)
    expect(snapRate('m4a', 7350)).toBe(8000)
    expect(snapRate('m4a', 192000)).toBe(96000)
    expect(snapRate('wav', 12345)).toBe(12345)
  })

  it('changes channels when asked', () => {
    expect(planExport(opts({ channels: 'mono' }), SRC, TAGS).channels).toBe(1)
    const mono = { ...SRC, channels: 1 }
    expect(planExport(opts({}), mono, TAGS).channels).toBe(1)
    expect(planExport(opts({ channels: 'stereo' }), mono, TAGS).channels).toBe(2)
  })

  it('keeps MP3 to two channels, and gives surround Opus its mapping', () => {
    const six = { ...SRC, channels: 6 }
    expect(planExport(opts({ format: 'mp3' }), six, TAGS).channels).toBe(2)
    expect(planExport(opts({ format: 'flac' }), six, TAGS).channels).toBe(6)
    const opus = planExport(opts({ format: 'opus' }), six, TAGS)
    expect(opus.channels).toBe(6)
    expect(arg(opus.args, '-mapping_family')).toBe('1')
    expect(planExport(opts({ format: 'opus' }), SRC, TAGS).args).not.toContain('-mapping_family')
  })
})

describe('planExport tags and cover', () => {
  it('writes every tag as one argv item', () => {
    const p = planExport(opts({}), SRC, TAGS)
    expect(metadata(p.args)).toEqual([
      'title=Song',
      'artist=Band',
      'album=Record',
      'album_artist=Band',
      'date=2024',
      'genre=Rock',
      'track=3/12',
      'comment=Nice',
    ])
    expect(arg(p.args, '-id3v2_version')).toBe('3')
  })

  it('skips empty tags, and all tags when writeTags is off', () => {
    const p = planExport(opts({}), SRC, { ...EMPTY_TAGS, title: '  ', artist: 'A' })
    expect(metadata(p.args)).toEqual(['artist=A'])
    expect(metadata(planExport(opts({ writeTags: false }), SRC, TAGS).args)).toEqual([])
  })

  it('makes tag values safe', () => {
    const evil = 'a\nb\r\u0000c; rm -rf / $(x) "q"'
    const p = planExport(opts({}), SRC, { ...EMPTY_TAGS, title: evil })
    expect(metadata(p.args)).toEqual(['title=a b c; rm -rf / $(x) "q"'])
    expect(cleanTag('x'.repeat(5000)).length).toBe(MAX_TAG_LENGTH)
    expect(cleanTag('\u2028 hi \u0085')).toBe('hi')
    // Emoji aren't cut in half
    expect(Array.from(cleanTag('😀'.repeat(2000))).length).toBe(MAX_TAG_LENGTH)
  })

  it('keeps the cover for MP3, M4A, M4R and FLAC only', () => {
    for (const format of ['mp3', 'm4a', 'm4r', 'flac'] as const) {
      const p = planExport(opts({ format }), SRC, TAGS)
      expect(p.withCover).toBe(true)
      const i = p.args.indexOf('1:v')
      expect(p.args.slice(i - 1, i + 6)).toEqual([
        '-map',
        '1:v',
        '-c:v',
        'copy',
        '-disposition:v:0',
        'attached_pic',
        '-c:a',
      ])
    }
    for (const format of ['ogg', 'opus', 'wav'] as const) {
      const p = planExport(opts({ format }), SRC, TAGS)
      expect(p.withCover).toBe(false)
      expect(p.args).not.toContain('1:v')
    }
  })

  it('leaves the cover out when asked or when there is none', () => {
    expect(planExport(opts({ keepCover: false }), SRC, TAGS).withCover).toBe(false)
    const bare = planExport(opts({}), { ...SRC, hasCover: false }, TAGS)
    expect(bare.withCover).toBe(false)
    expect(bare.args).not.toContain('1:v')
    // MP3 still gets ID3v2.3 for its tags
    expect(arg(bare.args, '-id3v2_version')).toBe('3')
    const none = planExport(opts({ writeTags: false, keepCover: false }), SRC, TAGS)
    expect(none.args).not.toContain('-id3v2_version')
  })
})

describe('countExportAdvanced', () => {
  it('is 0 for the defaults and ignores Basic settings', () => {
    expect(countExportAdvanced(DEFAULT_EXPORT)).toBe(0)
    expect(countExportAdvanced(opts({ format: 'flac', quality: 'high', what: 'markers' }))).toBe(0)
    // The bitrate only counts with the custom bitrate on
    expect(countExportAdvanced(opts({ bitrate: 256 }))).toBe(0)
  })

  it('counts each changed Advanced setting', () => {
    expect(countExportAdvanced(opts({ sampleRate: 48000 }))).toBe(1)
    expect(
      countExportAdvanced(
        opts({
          sampleRate: 22050,
          channels: 'mono',
          bitDepth: 24,
          customBitrate: true,
          vbr: true,
          writeTags: false,
          keepCover: false,
          dither: false,
          fileName: 'x',
        }),
      ),
    ).toBe(9)
    expect(countExportAdvanced(opts({ fileName: ' {name} (edited) ' }))).toBe(0)
  })
})

describe('checkExport', () => {
  it('accepts the defaults and bitrates in range', () => {
    expect(checkExport(DEFAULT_EXPORT)).toBeNull()
    expect(checkExport(opts({ customBitrate: true, bitrate: 32 }))).toBeNull()
    expect(checkExport(opts({ customBitrate: true, bitrate: 320 }))).toBeNull()
    expect(checkExport(opts({ format: 'opus', customBitrate: true, bitrate: 6 }))).toBeNull()
    expect(checkExport(opts({ format: 'ogg', customBitrate: true, bitrate: 500 }))).toBeNull()
  })

  it('names the range of a bitrate out of range', () => {
    expect(checkExport(opts({ customBitrate: true, bitrate: 400 }))).toMatch(/32 to 320 kbps/)
    expect(checkExport(opts({ format: 'm4a', customBitrate: true, bitrate: 16 }))).toMatch(
      /M4A \(AAC\).*32 to 320/,
    )
    expect(checkExport(opts({ format: 'ogg', customBitrate: true, bitrate: 48 }))).toMatch(
      /64 to 500/,
    )
    expect(checkExport(opts({ format: 'opus', customBitrate: true, bitrate: 600 }))).toMatch(
      /6 to 510/,
    )
    expect(checkExport(opts({ customBitrate: true, bitrate: Number.NaN }))).not.toBeNull()
  })

  it("ignores the bitrate when it isn't used", () => {
    expect(checkExport(opts({ bitrate: 9999 }))).toBeNull()
    expect(checkExport(opts({ format: 'flac', customBitrate: true, bitrate: 9999 }))).toBeNull()
    expect(checkExport(opts({ format: 'wav', customBitrate: true, bitrate: 1 }))).toBeNull()
    expect(checkExport(opts({ vbr: true, customBitrate: true, bitrate: 9999 }))).toBeNull()
  })
})

describe('exportWarning', () => {
  it('warns about ringtones over 40 seconds', () => {
    expect(exportWarning(opts({ format: 'm4r' }), { ...SRC, duration: 72 })).toBe(
      "iPhone ringtones can be up to 40 seconds; this one is 1:12. Select a shorter part and save the selection, or the iPhone won't offer it as a ringtone.",
    )
    expect(exportWarning(opts({ format: 'm4r' }), { ...SRC, duration: 40 })).toBeNull()
    expect(exportWarning(opts({ format: 'm4a' }), { ...SRC, duration: 72 })).toBeNull()
  })

  it('notes Opus rates and low rates for music', () => {
    expect(exportWarning(opts({ format: 'opus', sampleRate: 44100 }), SRC)).toMatch(/48 kHz/)
    expect(exportWarning(opts({ sampleRate: 16000 }), SRC)).toMatch(/16 kHz/)
    expect(exportWarning(opts({ format: 'wav', sampleRate: 8000 }), SRC)).toBeNull()
    expect(exportWarning(DEFAULT_EXPORT, SRC)).toBeNull()
  })
})

describe('exportName', () => {
  it('fills {name} without the extension', () => {
    expect(exportName('{name} (edited)', 'My Song.mp3', null)).toBe('My Song (edited)')
    expect(exportName('{name}', 'archive.tar.gz', null)).toBe('archive.tar')
    expect(exportName('{name}', 'noext', null)).toBe('noext')
  })

  it('pads {n} to two digits', () => {
    expect(exportName('{name} - part {n}', 'a.wav', 3)).toBe('a - part 03')
    expect(exportName('{n} {name}', 'a.wav', 12)).toBe('12 a')
  })

  it('adds the number to a pattern without {n} for parts', () => {
    expect(exportName('{name} (edited)', 'a.wav', 1)).toBe('a (edited) 01')
  })

  it('tidies what is left when {n} is empty', () => {
    expect(exportName('{name} - {n}', 'a.wav', null)).toBe('a')
    expect(exportName('{name} ({n})', 'a.wav', null)).toBe('a')
    expect(exportName('  spaced   out  ', 'a.wav', null)).toBe('spaced out')
  })

  it('falls back when the result is empty', () => {
    expect(exportName('', 'a.wav', null)).toBe('a (edited)')
    expect(exportName('{n}', 'a.wav', null)).toBe('a')
    expect(exportName('{name}', '.mp3', null)).toBe('audio')
  })
})
