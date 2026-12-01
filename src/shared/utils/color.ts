export interface RgbColor {
  r: number
  g: number
  b: number
}

export interface HslColor {
  h: number
  s: number
  l: number
}

export interface ColorValue {
  rgb: RgbColor
  hsl: HslColor
  hex: string
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function normalizeHue(hue: number): number {
  return ((hue % 360) + 360) % 360
}

export function rgbToHsl({ r, g, b }: RgbColor): HslColor {
  const red = r / 255
  const green = g / 255
  const blue = b / 255
  const max = Math.max(red, green, blue)
  const min = Math.min(red, green, blue)
  const delta = max - min
  let h = 0
  let s = 0
  const l = (max + min) / 2

  if (delta !== 0) {
    s = delta / (1 - Math.abs(2 * l - 1))
    switch (max) {
      case red: h = 60 * (((green - blue) / delta) % 6); break
      case green: h = 60 * ((blue - red) / delta + 2); break
      default: h = 60 * ((red - green) / delta + 4)
    }
  }

  return {
    h: Math.round(normalizeHue(h)),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  }
}

export function hslToRgb({ h, s, l }: HslColor): RgbColor {
  const hue = normalizeHue(h) / 360
  const saturation = clamp(s, 0, 100) / 100
  const lightness = clamp(l, 0, 100) / 100
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation
  const section = hue * 6
  const secondary = chroma * (1 - Math.abs((section % 2) - 1))
  const match = lightness - chroma / 2
  let rgb: [number, number, number]
  switch (Math.floor(section)) {
    case 0: rgb = [chroma, secondary, 0]; break
    case 1: rgb = [secondary, chroma, 0]; break
    case 2: rgb = [0, chroma, secondary]; break
    case 3: rgb = [0, secondary, chroma]; break
    case 4: rgb = [secondary, 0, chroma]; break
    default: rgb = [chroma, 0, secondary]
  }
  const [red, green, blue] = rgb

  return {
    r: Math.round((red + match) * 255),
    g: Math.round((green + match) * 255),
    b: Math.round((blue + match) * 255),
  }
}

export function toColorValue(rgb: RgbColor): ColorValue {
  const normalized = {
    r: clamp(Math.round(rgb.r), 0, 255),
    g: clamp(Math.round(rgb.g), 0, 255),
    b: clamp(Math.round(rgb.b), 0, 255),
  }
  return {
    rgb: normalized,
    hsl: rgbToHsl(normalized),
    hex: `#${[normalized.r, normalized.g, normalized.b].map((part) => part.toString(16).padStart(2, '0')).join('').toUpperCase()}`,
  }
}

function parseHex(value: string): RgbColor | null {
  const hex = value.trim().replace(/^#/, '')
  if (/^[\da-fA-F]{3}$/.test(hex)) {
    return {
      r: Number.parseInt(hex[0] + hex[0], 16),
      g: Number.parseInt(hex[1] + hex[1], 16),
      b: Number.parseInt(hex[2] + hex[2], 16),
    }
  }
  if (!/^[\da-fA-F]{6}$/.test(hex)) return null
  return {
    r: Number.parseInt(hex.slice(0, 2), 16),
    g: Number.parseInt(hex.slice(2, 4), 16),
    b: Number.parseInt(hex.slice(4, 6), 16),
  }
}

function parseRgb(value: string): RgbColor | null {
  const match = value.trim().match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i)
  if (!match) return null
  const channels = match.slice(1).map(Number)
  if (channels.some((channel) => channel < 0 || channel > 255)) return null
  return { r: channels[0], g: channels[1], b: channels[2] }
}

function parseHsl(value: string): RgbColor | null {
  const match = value.trim().match(/^hsl\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)%\s*,\s*(\d+(?:\.\d+)?)%\s*\)$/i)
  if (!match) return null
  const [, hue, saturation, lightness] = match
  const s = Number(saturation)
  const l = Number(lightness)
  if (s < 0 || s > 100 || l < 0 || l > 100) return null
  return hslToRgb({ h: Number(hue), s, l })
}

export function parseColor(value: string): ColorValue | null {
  const input = value.trim()
  if (!input) return null
  const rgb = input.startsWith('#') || /^[\da-fA-F]{3}$/.test(input) || /^[\da-fA-F]{6}$/.test(input)
    ? parseHex(input)
    : /^rgb\(/i.test(input)
      ? parseRgb(input)
      : /^hsl\(/i.test(input)
        ? parseHsl(input)
        : null
  return rgb ? toColorValue(rgb) : null
}

export function formatRgb({ r, g, b }: RgbColor): string {
  return `rgb(${r}, ${g}, ${b})`
}

export function formatHsl({ h, s, l }: HslColor): string {
  return `hsl(${h}, ${s}%, ${l}%)`
}

export function createColorPalette(color: ColorValue) {
  const { h, s, l } = color.hsl
  const fromHue = (hue: number) => toColorValue(hslToRgb({ h: hue, s, l }))
  return [
    { label: 'Analogous −30°', ...fromHue(h - 30) },
    { label: 'Selected', ...color },
    { label: 'Analogous +30°', ...fromHue(h + 30) },
    { label: 'Complementary', ...fromHue(h + 180) },
  ]
}
