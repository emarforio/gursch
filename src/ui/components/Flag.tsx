import { useId } from 'react'

/**
 * A small flag for a language choice, drawn here rather than as an emoji,
 * since some systems show flag emoji as two letters.
 */
export function Flag({ country }: { country: 'gb' | 'se' }) {
  // Made safe for use in url(#…), whatever characters React puts in the id.
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const box = 'h-3.5 w-5.5 shrink-0 rounded-[2px] ring-1 ring-black/15'
  if (country === 'se') {
    return (
      <svg viewBox="0 0 16 10" className={box} preserveAspectRatio="none" aria-hidden>
        <rect width="16" height="10" fill="#006aa7" />
        <rect x="5" width="2" height="10" fill="#fecc02" />
        <rect y="4" width="16" height="2" fill="#fecc02" />
      </svg>
    )
  }
  // The Union flag. The red diagonals are offset, so each is clipped to its own quarter.
  return (
    <svg viewBox="0 0 60 30" className={box} preserveAspectRatio="none" aria-hidden>
      <clipPath id={`${id}t`}>
        <path d="M30 15h30v15zv15H0zH0V0zV0h30z" />
      </clipPath>
      <rect width="60" height="30" fill="#012169" />
      <path d="M0 0l60 30M60 0L0 30" stroke="#fff" strokeWidth="6" />
      <path d="M0 0l60 30M60 0L0 30" stroke="#c8102e" strokeWidth="4" clipPath={`url(#${id}t)`} />
      <path d="M30 0v30M0 15h60" stroke="#fff" strokeWidth="10" />
      <path d="M30 0v30M0 15h60" stroke="#c8102e" strokeWidth="6" />
    </svg>
  )
}
