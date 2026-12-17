/** LibreOffice's version, set in vite.config.ts */
declare const __OFFICE_VERSION__: string
/** ffmpeg.wasm's versions (single-thread and multithreaded builds), set in vite.config.ts */
declare const __FFMPEG_VERSION__: string
declare const __FFMPEG_MT_VERSION__: string
/** SHA-256 of each packed WebAssembly file, as .gz and unpacked; set by vite.config.ts (empty in development) */
declare module 'virtual:boxy-packed' {
  export const PACKED_SHA256: Record<string, string[]>
}
