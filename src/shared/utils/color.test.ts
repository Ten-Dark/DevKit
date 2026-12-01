import { describe, expect, it } from 'vitest'
import { createColorPalette, formatHsl, formatRgb, hslToRgb, parseColor, rgbToHsl, toColorValue } from './color'

describe('color conversion', () => {
  it('parses and normalizes three- and six-digit HEX', () => {
    expect(parseColor('#f0a')).toMatchObject({ hex: '#FF00AA', rgb: { r: 255, g: 0, b: 170 } })
    expect(parseColor('336699')).toMatchObject({ hex: '#336699', rgb: { r: 51, g: 102, b: 153 } })
  })

  it('parses RGB and HSL input', () => {
    expect(parseColor('rgb(12, 34, 56)')?.hex).toBe('#0C2238')
    expect(parseColor('hsl(210, 50%, 20%)')?.hex).toBe('#1A334D')
  })

  it('rejects unsupported, malformed and out-of-range values', () => {
    expect(parseColor('#12')).toBeNull()
    expect(parseColor('#11223344')).toBeNull()
    expect(parseColor('rgb(256, 0, 0)')).toBeNull()
    expect(parseColor('rgba(1, 2, 3)')).toBeNull()
    expect(parseColor('rgba(1, 2, 3, 0.5)')).toBeNull()
    expect(parseColor('hsla(0, 100%, 50%)')).toBeNull()
    expect(parseColor('hsla(0, 100%, 50%, 0.5)')).toBeNull()
    expect(parseColor('hsl(0, 120%, 50%)')).toBeNull()
    expect(parseColor('rebeccapurple')).toBeNull()
  })

  it('round-trips RGB and HSL with documented integer display precision', () => {
    const rgb = { r: 52, g: 120, b: 190 }
    const hsl = rgbToHsl(rgb)
    const roundTripped = hslToRgb(hsl)
    expect(Math.abs(roundTripped.r - rgb.r)).toBeLessThanOrEqual(2)
    expect(Math.abs(roundTripped.g - rgb.g)).toBeLessThanOrEqual(2)
    expect(Math.abs(roundTripped.b - rgb.b)).toBeLessThanOrEqual(2)
    expect(formatRgb(rgb)).toBe('rgb(52, 120, 190)')
    expect(formatHsl(hsl)).toMatch(/^hsl\(\d+, \d+%, \d+%\)$/)
  })

  it('normalizes HEX output and clamps internal RGB values', () => {
    expect(toColorValue({ r: 300, g: -1, b: 12.4 }).hex).toBe('#FF000C')
  })

  it('creates analogous and complementary colors around the selected hue', () => {
    const palette = createColorPalette(parseColor('#FF0000')!)
    expect(palette.map((item) => item.label)).toEqual([
      'Analogous −30°', 'Selected', 'Analogous +30°', 'Complementary',
    ])
    expect(palette[1].hex).toBe('#FF0000')
    expect(palette[3].hex).toBe('#00FFFF')
  })
})
