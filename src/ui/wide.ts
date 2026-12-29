import { useEffect, useState } from 'react'

/** A landscape screen at least as wide as a laptop. Matches the `wall` variant in index.css. */
const WIDE = '(min-width: 64rem) and (orientation: landscape)'

export function useWide(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches)
  useEffect(() => {
    const query = window.matchMedia(WIDE)
    const change = () => setWide(query.matches)
    query.addEventListener('change', change)
    return () => query.removeEventListener('change', change)
  }, [])
  return wide
}
