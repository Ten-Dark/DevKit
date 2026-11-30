// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Sidebar } from './sidebar'

afterEach(cleanup)

describe('Sidebar navigation', () => {
  it('uses native buttons and exposes the active page semantically', () => {
    render(<Sidebar activeId="services" onSelect={vi.fn()} />)

    const services = screen.getByRole('button', { name: 'Services' })
    expect(services.getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('navigation', { name: 'Primary navigation' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Infrastructure' })).toBeTruthy()
  })

  it('groups only implemented destinations and navigates on activation', () => {
    const onSelect = vi.fn()
    render(<Sidebar activeId="home" onSelect={onSelect} />)

    expect(screen.queryByRole('button', { name: 'Projects' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'MCP & Integrations' }))
    expect(onSelect).toHaveBeenCalledWith('mcp-library')
  })

  it('supports a caller-provided item list without rendering empty groups', () => {
    render(
      <Sidebar
        activeId="custom"
        onSelect={vi.fn()}
        items={[{ id: 'custom', title: 'Custom', icon: <span aria-hidden="true">C</span> }]}
      />,
    )

    expect(screen.getByRole('button', { name: 'Custom' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getAllByRole('region')).toHaveLength(1)
  })
})
