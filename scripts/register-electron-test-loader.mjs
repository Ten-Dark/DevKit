import { registerHooks } from 'node:module'

const electronStubUrl = 'data:text/javascript,' + encodeURIComponent('export const safeStorage = Object.freeze({})')

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'electron') {
      return { url: electronStubUrl, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})
