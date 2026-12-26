/**
 * Handing a guest's games over to an account. Players are known by their uid
 * all through a game: in the seating, the hands, the tricks and the scores. A
 * uid is long and random, so it is replaced wherever it turns up, as a value or
 * as a key, instead of listing every place that holds one.
 */
export function renamed<T>(value: T, from: string, to: string): T {
  if (value === from) return to as T
  if (Array.isArray(value)) return value.map((v) => renamed(v, from, to)) as T
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k === from ? to : k, renamed(v, from, to)])) as T
  }
  return value
}
