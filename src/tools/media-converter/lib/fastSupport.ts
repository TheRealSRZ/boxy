/** The browser has WebCodecs, so fast mode can work (Chrome, Edge, Opera and other Chromium browsers) */
export function hasWebCodecs(): boolean {
  return (
    typeof VideoEncoder !== 'undefined' &&
    typeof VideoDecoder !== 'undefined' &&
    typeof AudioEncoder !== 'undefined' &&
    typeof AudioDecoder !== 'undefined'
  )
}
