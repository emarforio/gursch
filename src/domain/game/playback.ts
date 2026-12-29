import { valueOf } from './cards'
import type { Card } from './cards'
import { fromSeat } from './engine'
import type { PublicGame } from './engine'
import { applyPlay, cardsToPlay, startTrick } from './trick'
import type { Trick } from './trick'

/**
 * The plays between two states of the game, one at a time. When players have no
 * choice the engine plays for them, so a whole trick can arrive in one update.
 * The table shows it play by play instead, so everyone can follow.
 */

/** How much a set is celebrated: as a doffel, a troffel or a foffel. Larger sets are celebrated as a foffel. */
export type Feat = 2 | 3 | 4
export const featOf = (size: number): Feat => Math.min(size, 4) as Feat

export type Play = { playerId: string; cards: Card[] }

/** The game at one moment of the playback, and how long it is shown before the next one. */
export type Frame = {
  game: PublicGame
  /** The cards being put on the table in this frame. */
  placed: Play | null
  ms: number
}

/** A card on its way from the player to the table. */
export const SLIDE_MS = 300
/** From one card having landed until the next one is played. */
const BETWEEN_MS = 250
/** A finished trick, before the next one starts by itself. */
const TRICK_MS = 1000
/** Extra time for a doffel, troffel or foffel to be celebrated, when more follows by itself. */
const SET_MS: Record<Feat, number> = { 2: 300, 3: 900, 4: 1700 }
/** The last card of the round, before the winner and the loser are shown. */
const LAST_MS = 900
/** The most that can happen in one update: a trick is finished, and the last one plays itself. More means updates were missed. */
const MOST_TRICKS = 2

/**
 * The size of the set just played, or null when it was none. It has to take the
 * lead: two equal cards given away because they are the lowest are no feat.
 */
export function setPlayed(game: PublicGame, placed: Play | null): number | null {
  if (!placed || game.trick?.holderId !== placed.playerId) return null
  const { cards } = placed
  if (cards.length < 2 || cards.some((c) => valueOf(c) !== valueOf(cards[0]!))) return null
  return cards.length
}

const total = (trick: Trick, id: string) => trick.plays[id]?.length ?? 0

function reached(trick: Trick, target: Trick, seats: string[]): boolean {
  return (
    trick.turnId === target.turnId &&
    trick.required === target.required &&
    trick.bar === target.bar &&
    trick.holderId === target.holderId &&
    trick.out.length === target.out.length &&
    trick.out.every((id) => target.out.includes(id)) &&
    seats.every((id) => total(trick, id) === total(target, id))
  )
}

/**
 * The plays that lead from one state of a trick to a later one, or null when
 * there are none. Whose turn it was is known at each step, but not whether
 * someone with several cards played them in one go, so that is tried out.
 */
export function playsBetween(trick: Trick, target: Trick, seats: string[]): Play[] | null {
  if (reached(trick, target, seats)) return []
  const playerId = trick.turnId
  if (playerId === null) return null
  const played = total(trick, playerId)
  const left = (target.plays[playerId] ?? []).slice(played)
  const short = cardsToPlay(trick, playerId)
  for (let n = short; n <= left.length; n++) {
    const cards = left.slice(0, n)
    // More cards than needed are only allowed as a set that matches or beats the bar.
    if (n > short) {
      const value = valueOf(cards[0]!)
      if (value < trick.bar || cards.some((c) => valueOf(c) !== value) || (played > 0 && trick.out.includes(playerId))) continue
    }
    const rest = playsBetween(applyPlay(trick, seats, playerId, cards), target, seats)
    if (rest) return [{ playerId, cards }, ...rest]
  }
  return null
}

/**
 * What to show on the way from `before` to `after`, which comes last and is not
 * included. Empty when no cards were played, or when so much has happened that
 * updates must have been missed: then the table goes straight to `after`.
 */
export function framesBetween(before: PublicGame, after: PublicGame): Frame[] {
  const { seats } = after
  if (before.phase !== 'play' && before.phase !== 'openTrade') return []
  if (after.tricks.length - before.tricks.length > MOST_TRICKS) return []
  const targets = after.tricks.slice(before.tricks.length)
  if (after.trick) targets.push(after.trick)

  const all = (tricks: Trick[], id: string) => tricks.reduce((n, t) => n + total(t, id), 0)
  const played = after.trick ? [...after.tricks, after.trick] : after.tricks
  let tricks = before.tricks
  let trick = before.trick ?? startTrick(seats, after.leaderId, after.decks)
  const frames: Frame[] = []
  let extra = 0
  const show = (now: Trick, placed: Play | null, ms: number) => {
    const shown = [...tricks, now]
    // Cards not yet shown on the table are still in the hands.
    const handSizes = Object.fromEntries(seats.map((id) => [id, (after.handSizes[id] ?? 0) + all(played, id) - all(shown, id)]))
    frames.push({ game: { ...after, phase: 'play', result: null, tricks, lastTrick: tricks.at(-1) ?? null, trick: now, handSizes }, placed, ms })
  }

  for (const target of targets) {
    const plays = playsBetween(trick, target, seats)
    if (!plays) return []
    for (const play of plays) {
      const next = applyPlay(trick, seats, play.playerId, play.cards)
      // The turn stays with the player until their cards have landed, and only then moves on.
      show({ ...next, turnId: play.playerId }, play, SLIDE_MS)
      const size = setPlayed(frames.at(-1)!.game, play)
      extra = size ? SET_MS[featOf(size)] : 0
      if (next.turnId !== null) {
        trick = next
        show(trick, null, BETWEEN_MS + extra)
      } else {
        tricks = [...tricks, next]
        trick = startTrick(seats, next.holderId, after.decks)
        show(trick, null, TRICK_MS + extra)
      }
    }
  }
  // The last moment is `after` itself.
  frames.pop()
  const last = frames.at(-1)
  if (last && after.phase === 'over') last.ms = LAST_MS + extra
  return frames
}

/**
 * One card on its way between a pile and a player outside the tricks: dealt from
 * the deck, or thrown on the discard pile. `card` is set when everyone sees it.
 */
export type Flight = { kind: 'deal' | 'discard'; playerId: string; card: Card | null; delay: number }

/** From one card leaving the deck until the next one does. */
export const DEAL_STEP_MS = 70
/** The longest a new round takes to deal, however many cards there are. */
const DEAL_MS = 1400
/** The most cards seen flying when a round is dealt. With more, only some of them are shown. */
const MOST_FLIGHTS = 60

/** The time between two cards when a round is dealt, one card at a time to each player in turn. */
export const roundStep = (players: number, cards: number) => Math.min(DEAL_STEP_MS, DEAL_MS / (players * cards))

/** The deal of a new round. Only the last card of each player is face up, and none is with one card each. */
export function dealFlights(game: PublicGame): Flight[] {
  const { seats, cardsDealt, faceUp } = game
  const step = roundStep(seats.length, cardsDealt)
  const every = Math.ceil((seats.length * cardsDealt) / MOST_FLIGHTS)
  const out: Flight[] = []
  for (let i = 0; i < cardsDealt; i++) {
    const last = i === cardsDealt - 1
    seats.forEach((playerId, k) => {
      const n = i * seats.length + k
      if (last || n % every === 0) out.push({ kind: 'deal', playerId, card: last ? (faceUp[playerId] ?? null) : null, delay: n * step })
    })
  }
  return out
}

/**
 * The cards dealt and discarded in the trades between two states of the same
 * round. Worked out from what everyone sees, so it says how many cards moved and
 * not which, except for those that are face up.
 */
export function flightsBetween(before: PublicGame, after: PublicGame): Flight[] {
  const out: Flight[] = []
  let at = 0
  const move = (kind: Flight['kind'], playerId: string, cards: (Card | null)[], from: number) =>
    cards.forEach((card, i) => out.push({ kind, playerId, card, delay: from + i * DEAL_STEP_MS }))
  const hidden = (n: number) => Array<null>(n).fill(null)

  // Weak hands thrown, for new cards.
  for (const { playerId, cards } of after.thrown.slice(before.thrown.length)) {
    move('discard', playerId, cards, 0)
    move('deal', playerId, hidden(cards.length), SLIDE_MS)
  }

  // The first trade. When the last player has thrown, the game is already in the open trade phase.
  const count = after.tradeCount ?? 0
  if (count > 0 && (before.phase === 'firstTrade' || before.phase === 'firstDiscard') && (after.phase === 'firstDiscard' || after.phase === 'openTrade')) {
    const trading = before.phase === 'firstDiscard'
    const over = after.phase === 'openTrade'
    const isNew = (was: string[], now: string[]) => (id: string) => (over || now.includes(id)) && !(trading && was.includes(id))
    const order = fromSeat(after.seats, after.leaderId)
    const thrown = order.filter(isNew(before.chosen, after.chosen))
    for (const id of thrown) move('discard', id, hidden(count), 0)
    if (thrown.length > 0) at = SLIDE_MS
    // One player at a time, as the cards are dealt in seat order.
    for (const id of order.filter(isNew(before.dealt, after.dealt))) {
      move('deal', id, hidden(count), at)
      at += count * DEAL_STEP_MS
    }
  }

  // An open trade everyone agreed to: the cards are dealt face up.
  if (before.phase === 'openVote' && after.phase === 'openTake') {
    for (const id of fromSeat(after.seats, after.leaderId)) {
      const cards = after.open?.offered[id] ?? []
      move('deal', id, cards, at)
      at += cards.length * DEAL_STEP_MS
    }
  }

  // Each player who has picked discards as many cards as they were offered: the ones they left, and one for each they took.
  if (before.phase === 'openTake') {
    const taken = after.phase === 'openTake' ? after.open?.taken : after.phase === 'openTrade' ? after.lastOpen?.taken : undefined
    for (const id of Object.keys(taken ?? {})) if (!before.open?.taken[id]) move('discard', id, hidden(before.open?.count ?? 0), 0)
  }
  return out
}
