import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { featOf, setPlayed, SLIDE_MS } from '../../domain/game/playback'
import type { Feat, Frame } from '../../domain/game/playback'
import { useT } from '../../i18n'
import { playSet } from '../sound'

/**
 * The celebration when a doffel, troffel or foffel takes the lead. It grows
 * with how rare the set is: a few stars round a doffel, more and the name for a
 * troffel, and stars over the whole table for a foffel or larger.
 */

export type Burst = { n: number; playerId: string; size: number }

/** How long each lasts, a little more than its animations in index.css. */
const LASTS_MS: Record<Feat, number> = { 2: 950, 3: 1700, 4: 2600 }

/** The celebrations going on, each starting when the cards of its set have landed. */
export function useSetEffects({ game, placed }: Pick<Frame, 'game' | 'placed'>, slideMs = SLIDE_MS): Burst[] {
  const [bursts, setBursts] = useState<Burst[]>([])
  const seen = useRef(placed)
  const count = useRef(0)
  useEffect(() => {
    if (placed === seen.current) return
    seen.current = placed
    const size = setPlayed(game, placed)
    if (!placed || !size) return
    const n = ++count.current
    // Not stopped when the next card is played, or a quick player would cut it short.
    setTimeout(() => {
      setBursts((b) => [...b, { n, playerId: placed.playerId, size }])
      playSet(featOf(size))
    }, slideMs)
    setTimeout(() => setBursts((b) => b.filter((x) => x.n !== n)), slideMs + LASTS_MS[featOf(size)])
  }, [game, placed, slideMs])
  return bursts
}

type Star = { x: number; y: number; size: number; turn: number; delay: number }

/** A ring of stars flying out from the cards. Distances are in percent of the table's width. */
function ring(count: number, reach: number, size: number, delay = 0): Star[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * 2 * Math.PI - Math.PI / 2
    // Every other star flies a little shorter, so it looks like a burst and not a wheel.
    const far = reach * (i % 2 ? 0.7 : 1)
    return { x: far * Math.cos(angle), y: far * Math.sin(angle), size: size * (i % 2 ? 0.7 : 1), turn: i % 2 ? 140 : -100, delay }
  })
}

const STARS: Record<Feat, Star[]> = {
  2: ring(10, 15, 5),
  3: [...ring(12, 21, 6.5), ...ring(10, 14, 4.5, 180)],
  4: [...ring(16, 34, 8), ...ring(14, 25, 6, 220), ...ring(16, 42, 7, 520), ...ring(10, 16, 5, 800)],
}

type Props = {
  bursts: Burst[]
  nameOf: (id: string) => string
  /** Where a player's cards lie. */
  place: (id: string) => CSSProperties
}

/** The stars and names, on top of the table. They take no taps, so nobody has to wait for them. */
export function SetEffects({ bursts, nameOf, place }: Props) {
  const t = useT()
  return (
    // Reaches as far as the page's margin and no further, so stars never make the page scroll sideways.
    <div role="status" className="pointer-events-none absolute -inset-4 z-10 overflow-hidden">
      <div className="absolute inset-4">
        {bursts.map((b) => (
          <div key={b.n}>
            <span className="sr-only">
              {nameOf(b.playerId)}: {t.common.finishes(b.size)}
            </span>
            {/* The stars of a foffel come from the middle and fill the table. */}
            <div aria-hidden className="absolute" style={b.size >= 4 ? { left: '50%', top: '50%' } : place(b.playerId)}>
              {STARS[featOf(b.size)].map((s, i) => (
                <svg
                  key={i}
                  viewBox="-12 -12 24 24"
                  className="set-star absolute"
                  style={
                    {
                      width: `${s.size}cqw`,
                      height: `${s.size}cqw`,
                      margin: `${-s.size / 2}cqw`,
                      animationDelay: `${s.delay}ms`,
                      '--star-x': `${s.x}cqw`,
                      '--star-y': `${s.y}cqw`,
                      '--star-turn': `${s.turn}deg`,
                    } as CSSProperties
                  }
                >
                  <path d="M0-10 2.9-3.7 9.8-2.9 4.7 1.8 6.1 8.6 0 5.2-6.1 8.6-4.7 1.8-9.8-2.9-2.9-3.7Z" fill="#fcd34d" stroke="#b45309" strokeWidth="1.4" strokeLinejoin="round" />
                </svg>
              ))}
            </div>
            {b.size > 2 && (
              <p
                aria-hidden
                className={`set-name absolute inset-x-0 top-1/2 text-center font-extrabold whitespace-nowrap text-amber-300 ${b.size === 4 ? 'text-[17cqw]' : b.size > 4 ? 'text-[14cqw]' : 'text-[12cqw]'}`}
                style={{ animationDuration: `${LASTS_MS[featOf(b.size)] - 100}ms` }}
              >
                {t.common.finishes(b.size)}!
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
