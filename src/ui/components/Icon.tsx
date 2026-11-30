/** Hand-drawn line icons on a 24-unit grid, in the same stroke style as the menu icon. */
const paths = {
  // A crown: the one who hosts the game.
  host: (
    <>
      <path d="M3 7l4.5 4L12 4l4.5 7L21 7l-2 10H5L3 7z" />
      <path d="M5 21h14" />
    </>
  ),
  // An arrow into a doorway: joining someone else's game.
  join: (
    <>
      <path d="M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5" />
      <path d="M9 17l5-5-5-5" />
      <path d="M14 12H3" />
    </>
  ),
  signIn: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
  soundOn: (
    <>
      <path d="M11 5L6 9H3v6h3l5 4V5z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M18.5 5.5a9 9 0 0 1 0 13" />
    </>
  ),
  soundOff: (
    <>
      <path d="M11 5L6 9H3v6h3l5 4V5z" />
      <path d="M16 9l6 6M22 9l-6 6" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  back: <path d="M15 18l-6-6 6-6" />,
  forward: <path d="M9 18l6-6-6-6" />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
}

export type IconName = keyof typeof paths

export function Icon({ name, size = 20, className = '' }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      aria-hidden
    >
      {paths[name]}
    </svg>
  )
}
