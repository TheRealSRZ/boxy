import { presetStore } from '../../lib/presets'
import { DEFAULT_AUDIO, type AudioOptions } from './lib/audio'
import { DEFAULT_FROM_GIF, DEFAULT_TO_GIF, type FromGifOptions, type ToGifOptions } from './lib/gif'
import { DEFAULT_VIDEO, type VideoOptions } from './lib/video'

/** Presets fill in settings added since they were saved */
function store<T extends object>(key: string, defaults: T) {
  return presetStore<T>(key, (saved) => ({ ...defaults, ...saved }))
}

export const videoPresets = store<VideoOptions>('boxy-av-video-presets', DEFAULT_VIDEO)
export const audioPresets = store<AudioOptions>('boxy-av-audio-presets', DEFAULT_AUDIO)
export const toGifPresets = store<ToGifOptions>('boxy-av-to-gif-presets', DEFAULT_TO_GIF)
export const fromGifPresets = store<FromGifOptions>('boxy-av-from-gif-presets', DEFAULT_FROM_GIF)
