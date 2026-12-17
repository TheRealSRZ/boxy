import type { FontStyle } from './model'

/** PostScript names of common fonts, and the family name Word knows them by */
const KNOWN: Record<string, string> = {
  arialmt: 'Arial',
  arial: 'Arial',
  helvetica: 'Arial',
  helveticaneue: 'Helvetica Neue',
  arialnarrow: 'Arial Narrow',
  timesnewromanpsmt: 'Times New Roman',
  timesnewromanps: 'Times New Roman',
  timesnewroman: 'Times New Roman',
  times: 'Times New Roman',
  timesroman: 'Times New Roman',
  couriernewpsmt: 'Courier New',
  couriernewps: 'Courier New',
  couriernew: 'Courier New',
  courier: 'Courier New',
  symbolmt: 'Symbol',
  symbol: 'Symbol',
  zapfdingbats: 'Wingdings',
  wingdings: 'Wingdings',
  calibri: 'Calibri',
  calibrilight: 'Calibri Light',
  cambria: 'Cambria',
  cambriamath: 'Cambria Math',
  candara: 'Candara',
  consolas: 'Consolas',
  constantia: 'Constantia',
  corbel: 'Corbel',
  georgia: 'Georgia',
  verdana: 'Verdana',
  tahoma: 'Tahoma',
  trebuchetms: 'Trebuchet MS',
  segoeui: 'Segoe UI',
  segoeuisemibold: 'Segoe UI Semibold',
  garamond: 'Garamond',
  bookantiqua: 'Book Antiqua',
  palatinolinotype: 'Palatino Linotype',
  centurygothic: 'Century Gothic',
  comicsansms: 'Comic Sans MS',
  impact: 'Impact',
  lucidaconsole: 'Lucida Console',
  aptos: 'Aptos',
  aptosdisplay: 'Aptos Display',
  carlito: 'Calibri',
  caladea: 'Cambria',
  liberationsans: 'Arial',
  liberationserif: 'Times New Roman',
  liberationmono: 'Courier New',
  liberationsansnarrow: 'Arial Narrow',
  dejavusans: 'DejaVu Sans',
  dejavuserif: 'DejaVu Serif',
  dejavusansmono: 'DejaVu Sans Mono',
  opensymbol: 'Symbol',
  nimbusromno9l: 'Times New Roman',
  nimbusroman: 'Times New Roman',
  nimbussanl: 'Arial',
  nimbussans: 'Arial',
  nimbusmonl: 'Courier New',
  nimbusmono: 'Courier New',
  nimbusmonops: 'Courier New',
  texgyretermes: 'Times New Roman',
  texgyreheros: 'Arial',
  texgyrecursor: 'Courier New',
  urwpalladiol: 'Palatino Linotype',
  p052: 'Palatino Linotype',
}

/** TeX's Computer Modern fonts: cmr10, cmbx12, lmroman10-regular… */
const TEX = /^(?:cm|lm|sfrm|sfbx|sfti)([a-z]*)\d*$/

/** Words in a font name that describe its style rather than its family */
const STYLE_WORDS =
  /(?:^|[\s_-])(?:bold|black|heavy|semibold|demibold|demi|extrabold|ultrabold|medium|light|extralight|ultralight|thin|book|regular|roman|normal|italic|oblique|ital|it|condensed|cond|narrow|mt|ps|psmt|std|pro|lt|w\d+)(?=$|[\s_-])/gi

/** "ABCDEF+Calibri-BoldItalic" → Calibri, bold, italic */
export function parseFontName(
  raw: string,
  hints: { mono?: boolean; serif?: boolean } = {},
): FontStyle {
  let name = raw.replace(/^[A-Z]{6}\+/, '').trim()
  const lower = name.toLowerCase()
  // "-Medi" is how URW's Nimbus fonts (used by TeX) name their bold
  const bold = /bold|black|heavy|semibold|demi|-medi(?!um)|,b\b|w[6-9]\b/i.test(lower)
  const italic = /italic|oblique|ital\b|slant|-it\b|,i\b/i.test(lower)

  // Split "Calibri-Bold", "Arial,BoldItalic" and "TimesNewRomanPS-BoldMT" into family and style
  let family = name.split(/[,-]/)[0]
  const key = family.toLowerCase().replace(/[^a-z0-9]/g, '')
  const known =
    KNOWN[key] ??
    KNOWN[key.replace(/(psmt|mt|ps)$/, '')] ??
    KNOWN[key.replace(/(regu|regular|medi|bold|ital|reguital|mediital)$/, '')]
  const tex = key.match(TEX)
  if (tex) {
    // Word has no Computer Modern; the closest common fonts look much the same
    const v = tex[1]
    family =
      v.startsWith('tt') || v.includes('mono')
        ? 'Courier New'
        : v.startsWith('ss') || v.includes('sans')
          ? 'Arial'
          : 'Times New Roman'
    return {
      family,
      bold: bold || /^b|bx/.test(v),
      italic: italic || /^(ti|it|sl|mi)|ti$|it$|sl$/.test(v),
      mono: family === 'Courier New',
      serif: family === 'Times New Roman',
    }
  }
  if (known) {
    family = known
    // Calibri Light is a family of its own
    if (family === 'Calibri' && /light/i.test(name)) family = 'Calibri Light'
  } else {
    // "OpenSans" → "Open Sans", "SourceSans3" → "Source Sans 3", "NotoSans_Bold" → "Noto Sans"
    family = family
      .replace(/_/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([A-Za-z])(\d)/g, '$1 $2')
      .replace(STYLE_WORDS, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (!family) family = hints.serif ? 'Times New Roman' : hints.mono ? 'Courier New' : 'Arial'
  }
  name = family
  const mono = Boolean(hints.mono) || /mono|courier|consolas|code/i.test(name)
  const serif =
    Boolean(hints.serif) || /serif|times|roman|georgia|garamond|cambria|book/i.test(name)
  return { family: name, bold, italic, mono, serif }
}
