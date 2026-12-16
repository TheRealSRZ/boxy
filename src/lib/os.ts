export type OS = 'windows' | 'macos' | 'linux' | 'chromeos' | 'android' | 'ios' | 'unknown'

export const OS_LABELS: Record<OS, string> = {
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
  chromeos: 'ChromeOS',
  android: 'Android',
  ios: 'iOS',
  unknown: 'Unknown OS',
}

interface UADataLike {
  platform?: string
}

/**
 * Work out the OS from the User-Agent Client Hints platform (Chromium browsers)
 * or, failing that, the classic user agent string. Pure, so it can be unit tested.
 */
export function parseOS(platform: string | undefined, userAgent: string, maxTouchPoints = 0): OS {
  const p = (platform ?? '').toLowerCase()
  if (p) {
    if (p.includes('windows')) return 'windows'
    if (p.includes('android')) return 'android'
    if (p.includes('chrome os') || p.includes('chromeos')) return 'chromeos'
    if (p.includes('macos') || p.includes('mac os')) return 'macos'
    if (p.includes('ios')) return 'ios'
    if (p.includes('linux')) return 'linux'
  }

  const ua = userAgent.toLowerCase()
  if (/iphone|ipad|ipod/.test(ua)) return 'ios'
  // iPadOS 13+ reports itself as a Mac; touch support gives it away
  if (ua.includes('macintosh') && maxTouchPoints > 1) return 'ios'
  if (ua.includes('android')) return 'android'
  if (ua.includes('windows')) return 'windows'
  if (ua.includes('cros')) return 'chromeos'
  if (ua.includes('mac os x') || ua.includes('macintosh')) return 'macos'
  if (ua.includes('linux') || ua.includes('x11')) return 'linux'
  return 'unknown'
}

export function detectOS(): OS {
  if (typeof navigator === 'undefined') return 'unknown'
  const uaData = (navigator as Navigator & { userAgentData?: UADataLike }).userAgentData
  return parseOS(uaData?.platform, navigator.userAgent, navigator.maxTouchPoints)
}
