/**
 * Quick details and a thumbnail from the browser's own player, shown as soon
 * as a file is added. Files the browser can't play (AVI, WMV…) get none, and
 * ffmpeg reads them when converting.
 */
export interface Preview {
  /** Seconds */
  duration?: number
  width?: number
  height?: number
  /** A small JPEG data: URL */
  thumb?: string
}

const THUMB_WIDTH = 160

function draw(source: CanvasImageSource, w: number, h: number): string | undefined {
  if (!w || !h) return undefined
  const canvas = document.createElement('canvas')
  canvas.width = THUMB_WIDTH
  canvas.height = Math.max(1, Math.round((h * THUMB_WIDTH) / w))
  const ctx = canvas.getContext('2d')
  if (!ctx) return undefined
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  try {
    return canvas.toDataURL('image/jpeg', 0.7)
  } catch {
    return undefined
  }
}

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))])
}

export function readPreview(file: File, kind: 'video' | 'audio' | 'image'): Promise<Preview> {
  const url = URL.createObjectURL(file)
  const job =
    kind === 'image' ? imagePreview(url) : kind === 'audio' ? audioPreview(url) : videoPreview(url)
  return withTimeout(job, 8000, {}).finally(() => URL.revokeObjectURL(url))
}

function imagePreview(url: string): Promise<Preview> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () =>
      resolve({
        width: img.naturalWidth,
        height: img.naturalHeight,
        thumb: draw(img, img.naturalWidth, img.naturalHeight),
      })
    img.onerror = () => resolve({})
    img.src = url
  })
}

/** Let go of the file, so the player stops reading it once the URL is revoked */
function release(media: HTMLMediaElement) {
  media.removeAttribute('src')
  media.load()
}

function audioPreview(url: string): Promise<Preview> {
  const audio = document.createElement('audio')
  return new Promise<Preview>((resolve) => {
    audio.preload = 'metadata'
    audio.onloadedmetadata = () =>
      resolve({ duration: Number.isFinite(audio.duration) ? audio.duration : undefined })
    audio.onerror = () => resolve({})
    audio.src = url
  }).finally(() => release(audio))
}

function videoPreview(url: string): Promise<Preview> {
  const video = document.createElement('video')
  return new Promise<Preview>((resolve) => {
    video.preload = 'auto'
    video.muted = true
    video.playsInline = true
    let info: Preview = {}
    video.onloadedmetadata = () => {
      info = {
        duration: Number.isFinite(video.duration) ? video.duration : undefined,
        width: video.videoWidth || undefined,
        height: video.videoHeight || undefined,
      }
      // Audio-only files open in a <video> too, with no picture
      if (!video.videoWidth) return resolve(info)
      video.currentTime = Math.min(1, (info.duration ?? 0) / 10)
    }
    video.onseeked = () =>
      resolve({ ...info, thumb: draw(video, video.videoWidth, video.videoHeight) })
    video.onerror = () => resolve(info)
    video.src = url
  }).finally(() => release(video))
}
