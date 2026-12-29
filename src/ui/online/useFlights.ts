import { useEffect, useState } from 'react'
import type { Card } from '../../domain/game/cards'
import type { PublicGame } from '../../domain/game/engine'
import { DEAL_STEP_MS, dealFlights, flightsBetween, roundStep, SLIDE_MS } from '../../domain/game/playback'
import type { Flight } from '../../domain/game/playback'

/** A card in the air, with a key of its own. */
export type Flying = Flight & { key: string }

type State = { game: PublicGame; round: number; count: number; flying: Flying[] }

const keyed = (flights: Flight[], count: number): Flying[] => flights.map((f, i) => ({ ...f, key: `${count}:${i}` }))

/**
 * The cards on their way between the piles and the players right now. Opening
 * the page shows none, except when the game starts while the page is open
 * (`fromStart`). Nothing waits for them.
 */
export function useFlights(game: PublicGame, round: number, fromStart: boolean): Flying[] {
  const [stored, setState] = useState<State>(() => ({ game, round, count: 0, flying: fromStart ? keyed(dealFlights(game), 0) : [] }))
  let state = stored
  if (state.game !== game || state.round !== round) {
    // Worked out while rendering, so a card is never seen lying where it has yet to land.
    const more = document.hidden ? [] : round !== state.round ? dealFlights(game) : flightsBetween(state.game, game)
    const count = state.count + 1
    state = { game, round, count, flying: more.length > 0 ? [...state.flying, ...keyed(more, count)] : state.flying }
    setState(state)
  }

  const { flying } = state
  useEffect(() => {
    if (flying.length === 0) return
    // New cards start the wait again, so those before them are gone by then too.
    const timer = setTimeout(() => setState((s) => (s.flying === flying ? { ...s, flying: [] } : s)), Math.max(...flying.map((f) => f.delay)) + SLIDE_MS + 100)
    return () => clearTimeout(timer)
  }, [flying])
  return flying
}

/**
 * When each new card comes into this player's hand, in milliseconds, so that it
 * comes as the card dealt to them on the table arrives. The hand and the table
 * are received separately, so this goes by the hand alone. Forgotten once the
 * cards have come, or they would come again whenever the hand is drawn anew,
 * such as when the window gets wide enough for the other layout.
 */
export function useArrivals(hand: Card[] | null, game: PublicGame, me: string | null, fromStart: boolean): Map<Card, number> {
  const [state, setState] = useState<{ hand: Card[] | null; arrivals: Map<Card, number> }>({ hand: null, arrivals: new Map() })
  const { arrivals: coming } = state
  useEffect(() => {
    if (coming.size === 0) return
    const timer = setTimeout(() => setState((s) => (s.arrivals === coming ? { ...s, arrivals: new Map() } : s)), Math.max(...coming.values()) + SLIDE_MS)
    return () => clearTimeout(timer)
  }, [coming])

  // A hand that is not known for a moment is not an empty one: the same cards are not new when it is back.
  const same = hand === null || state.hand === hand || (state.hand !== null && state.hand.join() === hand.join())
  if (same) return state.arrivals

  const before = state.hand
  const arrivals = new Map<Card, number>()
  const got = hand.filter((c) => !before?.includes(c))
  if (me && got.length > 0 && (before || fromStart)) {
    const { seats, phase } = game
    if (got.length === hand.length && !before?.length) {
      // A new round, dealt one card at a time to each player in turn.
      const step = roundStep(seats.length, got.length)
      got.forEach((c, i) => arrivals.set(c, (i * seats.length + seats.indexOf(me)) * step + SLIDE_MS))
    } else {
      // Cards taken in an open trade are right above the hand. In the first trade the ones thrown go first.
      const from = phase === 'openTake' ? 0 : got.length + before!.length > hand.length ? 2 * SLIDE_MS : SLIDE_MS
      got.forEach((c, i) => arrivals.set(c, from + i * DEAL_STEP_MS))
    }
  }
  setState({ hand, arrivals })
  return arrivals
}
