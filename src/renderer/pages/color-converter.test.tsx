// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ColorConverterPage from './color-converter'

afterEach(() => cleanup())

describe('Color Converter & Palette', () => {
  it('converts the initial color and keeps all formats synchronized when editing HEX', () => {
    render(<ColorConverterPage />)
    const hex = screen.getByLabelText('HEX') as HTMLInputElement
    const rgb = screen.getByLabelText('RGB') as HTMLInputElement
    const hsl = screen.getByLabelText('HSL') as HTMLInputElement

    fireEvent.change(hex, { target: { value: '#336699' } })
    expect(hex.value).toBe('#336699')
    expect(rgb.value).toBe('rgb(51, 102, 153)')
    expect(hsl.value).toBe('hsl(210, 50%, 40%)')
  })

  it('accepts RGB and HSL input and updates the same selected color', () => {
    render(<ColorConverterPage />)
    fireEvent.change(screen.getByLabelText('RGB'), { target: { value: 'rgb(255, 0, 0)' } })
    expect((screen.getByLabelText('HEX') as HTMLInputElement).value).toBe('#FF0000')
    fireEvent.change(screen.getByLabelText('HSL'), { target: { value: 'hsl(120, 100%, 50%)' } })
    expect((screen.getByLabelText('HEX') as HTMLInputElement).value).toBe('#00FF00')
    expect(screen.getByLabelText('Selected color #00FF00')).toBeTruthy()
  })

  it('shows invalid input without replacing the last valid selected color', () => {
    render(<ColorConverterPage />)
    fireEvent.change(screen.getByLabelText('HEX'), { target: { value: '#12' } })
    expect(screen.getByRole('alert').textContent).toContain('last valid color is preserved')
    expect(screen.getByLabelText('Selected color #74162E')).toBeTruthy()
    expect((screen.getByLabelText('RGB') as HTMLInputElement).value).toBe('rgb(116, 22, 46)')
  })

  it('supports the native color picker and palette swatches', () => {
    render(<ColorConverterPage />)
    fireEvent.change(screen.getByLabelText('Choose color'), { target: { value: '#00ff00' } })
    expect((screen.getByLabelText('HEX') as HTMLInputElement).value).toBe('#00FF00')
    fireEvent.click(screen.getByRole('button', { name: 'Select Complementary color #FF00FF' }))
    expect((screen.getByLabelText('HEX') as HTMLInputElement).value).toBe('#FF00FF')
  })

  it('copies the last valid color when the current draft is invalid', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    render(<ColorConverterPage />)
    fireEvent.change(screen.getByLabelText('HEX'), { target: { value: '#12' } })
    fireEvent.click(screen.getByRole('button', { name: 'Copy HEX' }))
    expect(writeText).toHaveBeenCalledWith('#74162E')
  })

  it('reports when clipboard access fails', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('permission denied'))
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    render(<ColorConverterPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy RGB' }))
    expect((await screen.findByRole('status')).textContent).toContain('Clipboard access is unavailable')
  })

  it('copies each representation and reports clipboard feedback', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    render(<ColorConverterPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy HEX' }))
    expect(await screen.findByRole('status')).toBeTruthy()
    expect(writeText).toHaveBeenCalledWith('#74162E')
  })
})
