import type { KeePassXCProvider } from './keepassxc-provider.js'

export function createKeePassXCUnlockGate(
  provider: Pick<KeePassXCProvider, 'hasActiveUnlockSession' | 'unlockSession'>,
  prompt: () => Promise<string>,
): () => Promise<void> {
  let pendingUnlock: Promise<void> | null = null

  return async () => {
    if (provider.hasActiveUnlockSession()) return
    if (!pendingUnlock) {
      pendingUnlock = (async () => {
        const password = await prompt()
        provider.unlockSession(password)
      })()
    }

    const currentUnlock = pendingUnlock
    try {
      await currentUnlock
    } finally {
      if (pendingUnlock === currentUnlock) pendingUnlock = null
    }
  }
}
