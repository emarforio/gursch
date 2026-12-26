import type { ReactNode } from 'react'
import type { GurkaName } from '../../domain/game/emotes'

/**
 * Gurka, the cucumber the game shares its name with, in the moods of a game.
 * Drawn on a 64-unit square with thick outlines, as they are mostly seen small.
 */

const LINE = '#1d3f1c'
const SKIN = '#62b34c'
const DARK = '#3f8a35'
const FLESH = '#d9f0b8'

const line = { fill: 'none', stroke: LINE, strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

/** The upright body without a face: 28 wide, from 7 to 60, its face around (32, 27). */
function Body({ skin = SKIN, dark = DARK }: { skin?: string; dark?: string }) {
  return (
    <>
      <path d="M32 8c-.5-3 1-5 4-5.5" {...line} strokeWidth={3.4} />
      <rect x="18" y="7" width="28" height="53" rx="14" fill={skin} stroke={LINE} strokeWidth="2.6" />
      <path d="M25 46v7M32 49v7M39 46v7M24 13.5l1.5-1.5M39.5 12l1.5 1.5" {...line} stroke={dark} strokeWidth={2.4} />
    </>
  )
}

/** An arm from the side of the body, with a round hand. */
function Arm({ d, x, y, skin = SKIN }: { d: string; x: number; y: number; skin?: string }) {
  return (
    <>
      <path d={d} {...line} strokeWidth={3} />
      <circle cx={x} cy={y} r="3.2" fill={skin} stroke={LINE} strokeWidth="2" />
    </>
  )
}

/** A playing card with its middle at (x, y). The value is drawn, not typed, so it looks the same everywhere. */
function CardInHand({ x, y, turn, value, red = false }: { x: number; y: number; turn: number; value: '2' | 'A'; red?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn})`}>
      <rect x="-8" y="-11" width="16" height="22" rx="2.5" fill="#fff" stroke={LINE} strokeWidth="2" />
      <path
        d={value === '2' ? 'M-3.5-2.5a3.5 3.5 0 1 1 6.2 2.2L-3.5 6H4' : 'M-4.5 6L0-6l4.5 12M-2.8 2h5.6'}
        {...line}
        stroke={red ? '#c8322b' : '#222'}
        strokeWidth={2.6}
      />
    </g>
  )
}

const DRAWINGS: Record<GurkaName, ReactNode> = {
  furious: (
    <>
      {/* Steam from both sides. */}
      <g fill="#fff" stroke={LINE} strokeWidth="2">
        <path d="M14 20c-3 1-4-2-6-1s-5 0-5-3 3-4 5-3c1-3 5-3 6-.5 2 0 3 1.5 3 3.5z" />
        <path d="M50 20c3 1 4-2 6-1s5 0 5-3-3-4-5-3c-1-3-5-3-6-.5-2 0-3 1.5-3 3.5z" />
      </g>
      <Arm d="M19 40c-5 1-8 4-8 8" x={11} y={48} skin="#e4472f" />
      <Arm d="M45 40c5 1 8 4 8 8" x={53} y={48} skin="#e4472f" />
      <Body skin="#e4472f" dark="#a92a1c" />
      <path d="M22 19l8 4.5M42 19l-8 4.5" {...line} strokeWidth={3.2} />
      <circle cx="27" cy="26.5" r="2.4" fill={LINE} />
      <circle cx="37" cy="26.5" r="2.4" fill={LINE} />
      <rect x="24" y="33" width="16" height="7.5" rx="2.5" fill="#fff" stroke={LINE} strokeWidth="2.2" />
      <path d="M28 33v7.5M32 33v7.5M36 33v7.5M24 36.75h16" {...line} strokeWidth={1.5} />
    </>
  ),
  smug: (
    <>
      <Arm d="M19 42c-5 0-7 3-5 7" x={14} y={49} />
      <Body />
      <path d="M19 22h26" {...line} strokeWidth={2.8} />
      <path d="M20.5 22h10.5v3a5.2 5.2 0 0 1-10.5 0zM33 22h10.5v3a5.2 5.2 0 0 1-10.5 0z" fill="#161616" stroke="#161616" strokeWidth="2" strokeLinejoin="round" />
      <path d="M23.5 24.5l2.5-1.5M36 24.5l2.5-1.5" {...line} stroke="#fff" strokeWidth={1.5} />
      <path d="M26 36.5c4 2.5 9 1.5 11.5-3" {...line} />
      <CardInHand x={52} y={33} turn={14} value="2" red />
      <Arm d="M45 45c3 1 5 0 6-1.5" x={51} y={44} />
    </>
  ),
  crying: (
    <>
      <Body />
      <path d="M22 20.5l6-2.5M42 20.5l-6-2.5" {...line} />
      <path d="M22.5 25c1.5 2 5 2 6.5 0M35 25c1.5 2 5 2 6.5 0" {...line} />
      {/* The mouth, and a stream from each eye. */}
      <path d="M27 36.5c0-6 10-6 10 0z" fill="#7c1f22" stroke={LINE} strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M23 28c-1 5-6 8-8 14-1 4 5 5 6 1 1-5 5-9 5-15zM41 28c1 5 6 8 8 14 1 4-5 5-6 1-1-5-5-9-5-15z" fill="#6cc4f5" stroke="#2478a8" strokeWidth="1.6" strokeLinejoin="round" />
      <CardInHand x={32} y={51} turn={-6} value="A" />
      <Arm d="M19 48c1 3 2 4 4 4" x={23.5} y={52} />
      <Arm d="M45 48c-1 3-2 4-4 4" x={40.5} y={51} />
    </>
  ),
  laughing: (
    <>
      <g transform="rotate(-8 32 34)">
        <Body />
        <path d="M22 24.5l3.5-3.5 3.5 3.5M35 24.5l3.5-3.5 3.5 3.5" {...line} strokeWidth={2.8} />
        <path d="M23.5 29.5h17c0 7-3.5 11.5-8.5 11.5s-8.5-4.5-8.5-11.5z" fill="#7c1f22" stroke={LINE} strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M27 38c2.5-3 7.5-3 10 0-1.5 1.8-3 2.6-5 2.6s-3.5-.8-5-2.6z" fill="#f0808a" />
        <path d="M18 24c-4 1-6 4-4.5 6.5s5 .5 4.5-6.5zM46 24c4 1 6 4 4.5 6.5s-5 .5-4.5-6.5z" fill="#6cc4f5" stroke="#2478a8" strokeWidth="1.6" />
      </g>
      <Arm d="M22 47c4 3 7 2 9 0" x={32} y={46.5} />
      {/* Pointing at whoever it is. */}
      <path d="M47 43c4 0 6-1 8-2" {...line} strokeWidth={3} />
      <path d="M55 41.5l6-2.5" {...line} strokeWidth={4.6} />
      <path d="M55 41.5l6-2.5" {...line} stroke={SKIN} strokeWidth={1.8} />
      <circle cx="54" cy="42" r="3.2" fill={SKIN} stroke={LINE} strokeWidth="2" />
    </>
  ),
  doffel: (
    <>
      <path d="M32 2v6M22.5 4.5l3 5M41.5 4.5l-3 5" {...line} stroke="#e8a200" strokeWidth={3} />
      {([1, -1] as const).map((side) => (
        <g key={side} transform={side === 1 ? undefined : 'translate(64 0) scale(-1 1)'}>
          <path d="M22 33c4-4 7-9 9-15" {...line} strokeWidth={3} />
          <g transform="translate(-6.5 13) rotate(-8 20 30) scale(.8)">
            <Body />
            <path d="M22.5 25l3-3 3 3M35.5 25l3-3 3 3" {...line} strokeWidth={2.8} />
            <path d="M25 31h14c0 5.5-3 9-7 9s-7-3.5-7-9z" fill="#7c1f22" stroke={LINE} strokeWidth="2.4" strokeLinejoin="round" />
          </g>
          <circle cx="29.5" cy="16" r="3.6" fill={SKIN} stroke={LINE} strokeWidth="2" />
        </g>
      ))}
    </>
  ),
  broke: (
    <>
      <Body />
      <path d="M23 19.5l5.5-2M41 19.5l-5.5-2" {...line} />
      <circle cx="26.5" cy="24.5" r="3.8" fill="#fff" stroke={LINE} strokeWidth="2" />
      <circle cx="37.5" cy="24.5" r="3.8" fill="#fff" stroke={LINE} strokeWidth="2" />
      <circle cx="26.5" cy="26" r="1.7" fill={LINE} />
      <circle cx="37.5" cy="26" r="1.7" fill={LINE} />
      <path d="M27 35.5c2-3 8-3 10 0" {...line} />
      {/* Down to a barrel with straps, and the last coin gone. */}
      <path d="M22 42L20 30M42 42l2-12" {...line} stroke="#5b3517" strokeWidth={3} />
      <path d="M15 41h34c2 6 2 13 0 19H15c-2-6-2-13 0-19z" fill="#c08a4e" stroke={LINE} strokeWidth="2.4" strokeLinejoin="round" />
      <path d="M23.5 41c-1 6-1 13 0 19M32 41v19M40.5 41c1 6 1 13 0 19" {...line} stroke="#8a5a2b" strokeWidth={1.6} />
      <path d="M14.3 45.5h35.4M14.3 55.5h35.4" {...line} stroke="#6b7280" strokeWidth={3} />
      <Arm d="M19 37c-5 0-8-1-10-5" x={8.5} y={31} />
      <Arm d="M45 37c5 0 8-1 10-5" x={55.5} y={31} />
    </>
  ),
  sleeping: (
    <>
      <g transform="translate(-3 6) rotate(-62 32 34)">
        <Body />
        <g transform="rotate(62 32 26)">
          <path d="M24 24.5c1.5 2 4.5 2 6 0M35 24.5c1.5 2 4.5 2 6 0" {...line} />
          <ellipse cx="32.5" cy="32" rx="2.6" ry="3.2" fill="#7c1f22" stroke={LINE} strokeWidth="2" />
        </g>
      </g>
      <path d="M36 22h7l-7 8h7M48 9h10L48 20h10" {...line} stroke="#3f6fb5" strokeWidth={3.2} />
    </>
  ),
  sliced: (
    <>
      <ellipse cx="32" cy="59" rx="22" ry="3" fill="#000" opacity=".12" />
      {/* The bottom, then the slices from below, each a little out of place. */}
      <path d="M17 49v2a14 9.5 0 0 0 28 0v-2z" fill={SKIN} stroke={LINE} strokeWidth="2.4" strokeLinejoin="round" />
      <Slice x={31} y={49} />
      <path d="M22 39v4a14 5 0 0 0 28 0v-4z" fill={SKIN} stroke={LINE} strokeWidth="2.4" strokeLinejoin="round" />
      <Slice x={36} y={39} />
      <g transform="translate(-5 0) rotate(-7 32 30)">
        <path d="M32 7c-.4-1.8.4-3 2.5-3.5" {...line} strokeWidth={3.4} />
        <path d="M18 34V20a14 14 0 0 1 28 0v14a14 5 0 0 1-28 0z" fill={SKIN} stroke={LINE} strokeWidth="2.6" strokeLinejoin="round" />
        <path d="M23 18l5.5 5.5M28.5 18L23 23.5M35.5 18l5.5 5.5M41 18l-5.5 5.5" {...line} strokeWidth={2.8} />
        <path d="M27 31.5c1.5-3 3-3 5-1s4 1.5 5-1" {...line} />
      </g>
    </>
  ),
}

/** The cut top of a slice, with its seeds. */
function Slice({ x, y }: { x: number; y: number }) {
  return (
    <>
      <ellipse cx={x} cy={y} rx="14" ry="5" fill={FLESH} stroke={LINE} strokeWidth="2.4" />
      <path d={`M${x - 7} ${y + 0.5}h1.5M${x + 5.5} ${y + 0.5}h1.5M${x - 3} ${y + 2.3}h1.5M${x + 2} ${y + 2.3}h1.5`} {...line} stroke="#8dbb5c" strokeWidth={1.8} />
    </>
  )
}

/** One of the cucumbers, as large as the text it stands in unless given a size. */
export function Gurka({ name, className = 'h-[1em] w-[1em]' }: { name: GurkaName; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={className}>
      {DRAWINGS[name]}
    </svg>
  )
}
