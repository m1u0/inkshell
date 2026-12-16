/** Reads tokens.css from script, so timings and board colors have one home. */
const cache = new Map<string, string>()

/** A token that does not change between light and dark. */
export function token(name: `--${string}`): string {
  let value = cache.get(name)
  if (value === undefined) {
    value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    cache.set(name, value)
  }
  return value
}

/** A px or ms token as a number. */
export const amount = (name: `--${string}`): number => Number.parseFloat(token(name))
