export type Theme = 'light' | 'dark'
export type Tokens = Map<string, string>
type Triple = [number, number, number]
export type Color = { rgb: Triple, alpha: number }

const OPAQUE_BLACK: Color = { rgb: [0, 0, 0], alpha: 1 }

export function readTokens(css: string): Tokens {
  const tokens: Tokens = new Map()
  for (const match of css.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) tokens.set(match[1]!, match[2]!.trim())
  return tokens
}

export function resolveColor(tokens: Tokens, theme: Theme, name: string): Color {
  const value = tokens.get(name)
  if (value === undefined) throw new Error(`no token --${name}`)
  return parseColor(tokens, theme, value)
}

export function contrastRatio(tokens: Tokens, theme: Theme, foreground: string, layers: string[]): number {
  const [bottom, ...above] = [...layers].reverse()
  let backdrop = resolveColor(tokens, theme, bottom!)
  if (backdrop.alpha < 1) throw new Error(`--${bottom} is see-through, so it cannot be the bottom layer`)
  for (const layer of above) backdrop = paintOver(resolveColor(tokens, theme, layer), backdrop)
  const ink = paintOver(resolveColor(tokens, theme, foreground), backdrop)
  const [lighter, darker] = [luminance(ink), luminance(backdrop)].sort((a, b) => b - a) as [number, number]
  return (lighter + 0.05) / (darker + 0.05)
}

function parseColor(tokens: Tokens, theme: Theme, raw: string): Color {
  const value = raw.trim()
  if (value === 'transparent') return { rgb: [0, 0, 0], alpha: 0 }
  if (/^#[0-9a-f]{6}$/i.test(value)) return { rgb: [1, 3, 5].map(at => parseInt(value.slice(at, at + 2), 16) / 255) as Triple, alpha: 1 }
  const variable = value.match(/^var\(--([\w-]+)\)$/)
  if (variable) return resolveColor(tokens, theme, variable[1]!)
  const rgb = value.match(/^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/)
  if (rgb) return { rgb: [rgb[1], rgb[2], rgb[3]].map(channel => Number(channel) / 255) as Triple, alpha: Number(rgb[4]) }
  if (value.startsWith('light-dark(')) {
    const [light, dark] = functionArguments(value)
    return parseColor(tokens, theme, theme === 'light' ? light! : dark!)
  }
  if (value.startsWith('color-mix(in oklab,')) {
    const [, first, second] = functionArguments(value)
    const share = first!.match(/^(.*) ([\d.]+)%$/)
    if (!share || /%$/.test(second!)) throw new Error(`unsupported mix: ${value}`)
    return mixInOklab(parseColor(tokens, theme, share[1]!), parseColor(tokens, theme, second!), Number(share[2]) / 100)
  }
  throw new Error(`unsupported colour: ${value}`)
}

function functionArguments(value: string): string[] {
  const inner = value.slice(value.indexOf('(') + 1, -1)
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let at = 0; at < inner.length; at++) {
    if (inner[at] === '(') depth++
    if (inner[at] === ')') depth--
    if (inner[at] === ',' && depth === 0) {
      parts.push(inner.slice(start, at).trim())
      start = at + 1
    }
  }
  parts.push(inner.slice(start).trim())
  return parts
}

function mixInOklab(first: Color, second: Color, firstShare: number): Color {
  const firstWeight = first.alpha * firstShare
  const secondWeight = second.alpha * (1 - firstShare)
  const alpha = firstWeight + secondWeight
  if (alpha === 0) return { rgb: [0, 0, 0], alpha: 0 }
  const a = toOklab(first.rgb)
  const b = toOklab(second.rgb)
  const lab = a.map((value, at) => (value * firstWeight + b[at]! * secondWeight) / alpha) as Triple
  return { rgb: fromOklab(lab), alpha }
}

function paintOver(top: Color, below: Color): Color {
  if (below.alpha < 1) return paintOver(top, paintOver(below, OPAQUE_BLACK))
  return { rgb: top.rgb.map((value, at) => value * top.alpha + below.rgb[at]! * (1 - top.alpha)) as Triple, alpha: 1 }
}

function toLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}

function fromLinear(channel: number): number {
  const clamped = Math.min(1, Math.max(0, channel))
  return clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055
}

function luminance(color: Color): number {
  const [red, green, blue] = color.rgb.map(toLinear) as Triple
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

function toOklab(rgb: Triple): Triple {
  const [red, green, blue] = rgb.map(toLinear) as Triple
  const long = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue)
  const medium = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue)
  const short = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue)
  return [
    0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short,
    1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short,
    0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short,
  ]
}

function fromOklab([lightness, a, b]: Triple): Triple {
  const long = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const medium = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const short = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
    -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
  ].map(fromLinear) as Triple
}
