import { describe, expect, it } from 'vitest'
import { AudioEditError, MAX_SAMPLES } from './clip'
import {
  checkSize,
  cleanTags,
  EMPTY_TAGS,
  ffmpegLabel,
  labelFromName,
  parseFfprobe,
  tooLongMessage,
  type FfprobeInfo,
} from './decode'
import { mapTags, mbLabel } from './io-mediabunny'

describe('size limit', () => {
  it('names the limit in minutes for the rate and channels', () => {
    const minutes = Math.floor(MAX_SAMPLES / (48000 * 2) / 60)
    expect(tooLongMessage(48000, 2)).toContain(`${minutes} minutes of stereo sound at 48 kHz`)
    expect(tooLongMessage(44100, 1)).toContain('mono sound at 44.1 kHz')
    expect(tooLongMessage(48000, 6)).toContain('6-channel')
  })

  it('throws only past the limit', () => {
    expect(() => checkSize(40 * 60, 48000, 2)).not.toThrow()
    expect(() => checkSize(60 * 60, 48000, 2)).toThrow(AudioEditError)
    expect(() => checkSize(0, 48000, 2)).not.toThrow()
  })
})

describe('parseFfprobe', () => {
  it('reads the sound stream, cover and tags', () => {
    const info = parseFfprobe(
      JSON.stringify({
        streams: [
          { codec_type: 'audio', codec_name: 'wmav2', sample_rate: '44100', channels: 2 },
          { codec_type: 'video', codec_name: 'mjpeg', disposition: { attached_pic: 1 } },
        ],
        format: {
          format_name: 'asf',
          duration: '12.5',
          tags: {
            TITLE: 'Song',
            Artist: 'Band',
            album: 'LP',
            album_artist: 'Band',
            date: '2019-05-01',
            genre: 'Pop',
            track: '4',
            comment: 'line\nbreak',
          },
        },
      }),
    )
    expect(info).toEqual({
      sampleRate: 44100,
      channels: 2,
      duration: 12.5,
      codec: 'wmav2',
      container: 'asf',
      hasVideo: false,
      coverCodec: 'mjpeg',
      tags: {
        title: 'Song',
        artist: 'Band',
        album: 'LP',
        albumArtist: 'Band',
        year: '2019',
        genre: 'Pop',
        track: '4',
        comment: 'line break',
      },
    })
  })

  it('gives null without a sound stream', () => {
    expect(
      parseFfprobe(JSON.stringify({ streams: [{ codec_type: 'video', codec_name: 'h264' }] })),
    ).toBeNull()
    expect(() => parseFfprobe('{}')).toThrow()
  })

  it('tells videos from covers', () => {
    const info = parseFfprobe(
      JSON.stringify({
        streams: [
          { codec_type: 'video', codec_name: 'mpeg4' },
          {
            codec_type: 'audio',
            codec_name: 'mp3',
            sample_rate: '22050',
            channels: 1,
            duration: '3',
          },
        ],
        format: { format_name: 'avi' },
      }),
    )!
    expect(info.hasVideo).toBe(true)
    expect(info.coverCodec).toBe('')
    expect(info.duration).toBe(3)
    expect(info.tags).toEqual(EMPTY_TAGS)
  })
})

describe('labels', () => {
  const base: FfprobeInfo = {
    sampleRate: 44100,
    channels: 2,
    duration: 1,
    codec: '',
    container: '',
    hasVideo: false,
    coverCodec: '',
    tags: EMPTY_TAGS,
  }
  it('names what ffmpeg read', () => {
    expect(ffmpegLabel({ ...base, container: 'aiff', codec: 'pcm_s16be' })).toBe('AIFF')
    expect(ffmpegLabel({ ...base, container: 'asf', codec: 'wmav2' })).toBe('WMA')
    expect(ffmpegLabel({ ...base, container: 'asf', codec: 'wmav2', hasVideo: true })).toBe(
      'WMV video (WMA)',
    )
    expect(ffmpegLabel({ ...base, container: 'amr', codec: 'amr_nb' })).toBe('AMR')
    expect(ffmpegLabel({ ...base, container: 'ac3', codec: 'ac3' })).toBe('AC-3')
    expect(ffmpegLabel({ ...base, container: 'avi', codec: 'mp3', hasVideo: true })).toBe(
      'AVI video (MP3)',
    )
    expect(ffmpegLabel({ ...base, container: 'wv', codec: 'wavpack' })).toBe('WavPack')
    expect(ffmpegLabel({ ...base, container: 'caf', codec: 'alac' })).toBe('CAF (ALAC)')
    expect(ffmpegLabel({ ...base, container: 'tta', codec: 'tta' })).toBe('TTA')
    expect(ffmpegLabel({ ...base, container: 'matroska,webm', codec: 'aac' })).toBe('MKA (AAC)')
    expect(ffmpegLabel({ ...base, container: 'mov,mp4,m4a', codec: 'alac' })).toBe('M4A (ALAC)')
  })

  it('names what Mediabunny read', () => {
    expect(mbLabel('MP3', 'mp3', false, 'a.mp3')).toBe('MP3')
    expect(mbLabel('WAVE', 'pcm-s24', false, 'a.wav')).toBe('WAV')
    expect(mbLabel('MP4', 'aac', false, 'a.m4a')).toBe('M4A (AAC)')
    expect(mbLabel('MP4', 'aac', true, 'a.mp4')).toBe('MP4 video (AAC)')
    expect(mbLabel('QuickTime File Format', 'aac', true, 'a.mov')).toBe('MOV video (AAC)')
    expect(mbLabel('WebM', 'opus', true, 'a.webm')).toBe('WebM video (Opus)')
    expect(mbLabel('Ogg', 'vorbis', false, 'a.ogg')).toBe('OGG (Vorbis)')
    expect(mbLabel('Ogg', 'opus', false, 'a.opus')).toBe('Opus')
    expect(mbLabel('ADTS', 'aac', false, 'a.aac')).toBe('AAC')
    expect(mbLabel('Matroska', 'ac3', true, 'a.mkv')).toBe('MKV video (AC-3)')
  })

  it('falls back to the extension', () => {
    expect(labelFromName('voice.AMR')).toBe('AMR')
    expect(labelFromName('noext')).toBe('Audio')
  })
})

describe('tags', () => {
  it('maps Mediabunny tags and picks the front cover', () => {
    const front = new Uint8Array([0xff, 0xd8, 1])
    const { tags, cover } = mapTags({
      title: ' Song ',
      artist: 'Band',
      albumArtist: 'Various',
      album: 'LP',
      date: new Date(Date.UTC(1999, 5, 1)),
      genre: 'Jazz',
      trackNumber: 3,
      tracksTotal: 10,
      description: 'About',
      images: [
        { data: new Uint8Array([1]), mimeType: 'image/png', kind: 'coverBack' },
        { data: front, mimeType: '', kind: 'coverFront' },
      ],
    })
    expect(tags).toEqual({
      title: 'Song',
      artist: 'Band',
      album: 'LP',
      albumArtist: 'Various',
      year: '1999',
      genre: 'Jazz',
      track: '3/10',
      comment: 'About',
    })
    expect(cover).toEqual({ data: front, mime: 'image/jpeg' })
    expect(mapTags({}).cover).toBeNull()
    expect(mapTags({ trackNumber: 7 }).tags.track).toBe('7')
  })

  it('cleans and caps tag text', () => {
    const t = cleanTags({ title: 'a\u0000b\r\nc', comment: 'x'.repeat(3000), artist: undefined })
    expect(t.title).toBe('a b c')
    expect(t.comment.length).toBe(1000)
    expect(t.artist).toBe('')
  })
})
