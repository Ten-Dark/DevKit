import { describe, expect, it, vi } from 'vitest'
import { createKeePassXCUnlockGate } from './keepassxc-unlock-gate.js'

describe('KeePassXC unlock gate', () => {
  it('coalesces concurrent Worker credential requests into one unlock prompt', async () => {
    let unlocked = false
    let releasePrompt!: (password: string) => void
    const prompt = vi.fn(() => new Promise<string>((resolve) => { releasePrompt = resolve }))
    const provider = {
      hasActiveUnlockSession: vi.fn(() => unlocked),
      unlockSession: vi.fn(() => { unlocked = true }),
    }
    const ensureUnlocked = createKeePassXCUnlockGate(provider, prompt)

    const requests = [ensureUnlocked(), ensureUnlocked(), ensureUnlocked()]
    await Promise.resolve()
    expect(prompt).toHaveBeenCalledTimes(1)
    releasePrompt('master-password')
    await Promise.all(requests)
    expect(provider.unlockSession).toHaveBeenCalledTimes(1)

    await ensureUnlocked()
    expect(prompt).toHaveBeenCalledTimes(1)
  })

  it('allows a new prompt after the previous unlock session expires', async () => {
    let unlocked = false
    const prompt = vi.fn().mockResolvedValue('master-password')
    const provider = {
      hasActiveUnlockSession: vi.fn(() => unlocked),
      unlockSession: vi.fn(() => { unlocked = true }),
    }
    const ensureUnlocked = createKeePassXCUnlockGate(provider, prompt)

    await ensureUnlocked()
    unlocked = false
    await ensureUnlocked()
    expect(prompt).toHaveBeenCalledTimes(2)
  })
})
