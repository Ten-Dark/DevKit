import { useMemo, useState } from 'react'
import { Copy, Palette } from 'lucide-react'
import { PageHeader } from '../components/page-header'
import {
  createColorPalette,
  formatHsl,
  formatRgb,
  parseColor,
  type ColorValue,
} from '../../shared/utils/color'
import './color-converter.css'

type ColorField = 'hex' | 'rgb' | 'hsl'
type ColorDrafts = Record<ColorField, string>

const INITIAL_COLOR = parseColor('#74162E')!

function getDrafts(color: ColorValue): ColorDrafts {
  return {
    hex: color.hex,
    rgb: formatRgb(color.rgb),
    hsl: formatHsl(color.hsl),
  }
}

export default function ColorConverterPage() {
  const [color, setColor] = useState<ColorValue>(INITIAL_COLOR)
  const [drafts, setDrafts] = useState<ColorDrafts>(() => getDrafts(INITIAL_COLOR))
  const [invalidField, setInvalidField] = useState<ColorField | null>(null)
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null)
  const palette = useMemo(() => createColorPalette(color), [color])

  const updateField = (field: ColorField, value: string) => {
    setDrafts((current) => ({ ...current, [field]: value }))
    const parsed = parseColor(value)
    if (!parsed) {
      setInvalidField(field)
      setCopyFeedback(null)
      return
    }
    setColor(parsed)
    setDrafts(getDrafts(parsed))
    setInvalidField(null)
    setCopyFeedback(null)
  }

  const selectColor = (value: string) => {
    const parsed = parseColor(value)
    if (!parsed) return
    setColor(parsed)
    setDrafts(getDrafts(parsed))
    setInvalidField(null)
    setCopyFeedback(null)
  }

  const copyValue = async (field: ColorField) => {
    try {
      await navigator.clipboard.writeText(getDrafts(color)[field])
      setCopyFeedback(`${field.toUpperCase()} copied`)
    } catch {
      setCopyFeedback('Clipboard access is unavailable')
    }
  }

  const fields: Array<{ id: ColorField; label: string; hint: string }> = [
    { id: 'hex', label: 'HEX', hint: '#RRGGBB or #RGB' },
    { id: 'rgb', label: 'RGB', hint: 'rgb(255, 0, 0)' },
    { id: 'hsl', label: 'HSL', hint: 'hsl(0, 100%, 50%)' },
  ]

  return (
    <div className="page color-converter-page">
      <PageHeader title="Color Converter & Palette" description="Convert HEX, RGB and HSL values and build a quick color harmony palette." />

      <section className="color-workspace" aria-label="Color converter">
        <div className="color-preview-panel">
          <div className="color-preview" style={{ backgroundColor: color.hex }} role="img" aria-label={`Selected color ${color.hex}`} />
          <div className="color-preview-meta">
            <span className="color-preview-label">Selected color</span>
            <strong>{color.hex}</strong>
            <span className="color-preview-subtitle">Live preview</span>
          </div>
          <label className="color-picker-control">
            <Palette size={16} aria-hidden="true" />
            <span>Choose color</span>
            <input
              type="color"
              aria-label="Choose color"
              value={color.hex}
              onChange={(event) => selectColor(event.target.value)}
            />
          </label>
        </div>

        <div className="color-fields-panel">
          {fields.map((field) => (
            <div className="color-field" key={field.id}>
              <label htmlFor={`color-${field.id}`}>{field.label}</label>
              <div className="color-field-control">
                <input
                  id={`color-${field.id}`}
                  className={invalidField === field.id ? 'input input-error' : 'input'}
                  value={drafts[field.id]}
                  onChange={(event) => updateField(field.id, event.target.value)}
                  aria-invalid={invalidField === field.id}
                  aria-describedby={invalidField === field.id ? 'color-validation' : undefined}
                  spellCheck={false}
                  autoComplete="off"
                />
                <button className="btn btn-secondary color-copy-button" type="button" onClick={() => void copyValue(field.id)} aria-label={`Copy ${field.label}`}>
                  <Copy size={14} /> Copy
                </button>
              </div>
              <span className="color-field-hint">{field.hint}</span>
            </div>
          ))}
          {invalidField && (
            <p id="color-validation" className="color-validation" role="alert">
              Invalid {invalidField.toUpperCase()} value. The last valid color is preserved.
            </p>
          )}
          {copyFeedback && <p className="color-copy-feedback" role="status">{copyFeedback}</p>}
        </div>
      </section>

      <section className="color-palette-section" aria-labelledby="color-palette-title">
        <div className="color-section-heading">
          <div>
            <h2 id="color-palette-title">Color harmony</h2>
            <p>Analogous and complementary colors derived from the selected color.</p>
          </div>
        </div>
        <div className="color-palette-grid">
          {palette.map((item) => (
            <button
              className="color-swatch"
              type="button"
              key={item.label}
              onClick={() => selectColor(item.hex)}
              aria-label={`Select ${item.label} color ${item.hex}`}
              aria-pressed={item.label === 'Selected'}
            >
              <span className="color-swatch-preview" style={{ backgroundColor: item.hex }} />
              <span className="color-swatch-meta">
                <strong>{item.label}</strong>
                <code>{item.hex}</code>
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}
