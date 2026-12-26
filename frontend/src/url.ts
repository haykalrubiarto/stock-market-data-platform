export const pathOf = (symbol: string | null) => symbol === null ? '/' : `/stocks/${encodeURIComponent(symbol)}`

export function symbolIn(path: string) {
  const part = /^\/stocks\/([^/]+)\/?$/.exec(path)?.[1]
  if (!part) return null
  try {
    return decodeURIComponent(part).toUpperCase()
  } catch {
    return part // A stray % is not valid, so show it as an unknown ticker.
  }
}
