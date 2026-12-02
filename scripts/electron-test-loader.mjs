export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'electron') {
    return {
      url: 'data:text/javascript,export const safeStorage = Object.freeze({})',
      shortCircuit: true,
    }
  }
  return nextResolve(specifier, context)
}
