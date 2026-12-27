import { allInHand, valueOf, without } from './cards'
import type { Card } from './cards'

/**
 * One trick. Play goes clockwise from the starter. A player who has put in
 * fewer cards than the trick requires plays again when the turn comes back,
 * so a set played late in the trick sends the turn round once more.
 */
export type Trick = {
  starterId: string
  /** Every card each player has put into this trick, in the order played. */
  plays: Record<string, Card[]>
  /** Cards each player must put in: the size of the largest set played. 0 before the first play. */
  required: number
  /** The value to match or beat. 0 before the first play. */
  bar: number
  /**
   * Who would win the trick if it ended now: the last player to match or beat
   * the bar with a single card, a set, or a top-up. Different cards that beat
   * the bar do not take the lead.
   */
  holderId: string
  /** Players who failed to match or beat the bar. They cannot win this trick. */
  out: string[]
  /** Whose turn it is, or null when the trick is complete. */
  turnId: string | null
}

export type PlayProblem = 'notYourTurn' | 'notInHand' | 'notASet' | 'wrongCount' | 'tooFew' | 'tooMany' | 'setTooLow' | 'between' | 'outCannotRaise' | 'overFoffel'

/** No trick takes more than four cards from each player: a foffel is the largest finish, also with several decks. */
export const MAX_TRICK_CARDS = 4

export function startTrick(seats: string[], starterId: string): Trick {
  return {
    starterId,
    plays: Object.fromEntries(seats.map((id) => [id, []])),
    required: 0,
    bar: 0,
    holderId: starterId,
    out: [],
    turnId: starterId,
  }
}

const sameValue = (cards: readonly Card[]) => cards.every((c) => valueOf(c) === valueOf(cards[0]!))

/**
 * Cards below the bar are only allowed when they are the lowest in the hand:
 * no card kept back may be lower than any of them.
 */
function lowestRuleHolds(hand: readonly Card[], cards: readonly Card[], bar: number): boolean {
  const low = cards.filter((c) => valueOf(c) < bar)
  if (low.length === 0) return true
  const kept = without(hand, cards)
  if (kept.length === 0) return true
  return Math.max(...low.map(valueOf)) <= Math.min(...kept.map(valueOf))
}

/** How many cards this player has to play now. More is allowed with a set, by a player still in the trick. */
export function cardsToPlay(trick: Trick, playerId: string): number {
  if (trick.required === 0) return 1
  return trick.required - (trick.plays[playerId]?.length ?? 0)
}

/** Why the play is not allowed, or null when it is. */
export function checkPlay(trick: Trick, playerId: string, hand: readonly Card[], cards: readonly Card[]): PlayProblem | null {
  if (trick.turnId !== playerId) return 'notYourTurn'
  if (cards.length === 0 || !allInHand(hand, cards)) return 'notInHand'

  // Starting the trick: one card or a set of the same value.
  if (trick.required === 0) return !sameValue(cards) ? 'notASet' : cards.length > MAX_TRICK_CARDS ? 'overFoffel' : null

  const played = trick.plays[playerId]?.length ?? 0
  const short = trick.required - played

  if (cards.length > short) {
    // A larger set raises the number of cards for everyone, but only if it matches or beats the bar.
    // That goes for a first play and for a top-up, but a player already out of the trick cannot raise.
    if (played > 0 && trick.out.includes(playerId)) return 'outCannotRaise'
    if (!sameValue(cards)) return 'notASet'
    if (played + cards.length > MAX_TRICK_CARDS) return 'overFoffel'
    return valueOf(cards[0]!) >= trick.bar ? null : 'setTooLow'
  }
  if (cards.length < short) return 'tooFew'
  return lowestRuleHolds(hand, cards, trick.bar) ? null : 'between'
}

/** The trick after a play that checkPlay allowed. */
export function applyPlay(trick: Trick, seats: string[], playerId: string, cards: readonly Card[]): Trick {
  const next: Trick = { ...trick, plays: { ...trick.plays }, out: [...trick.out] }
  const played = trick.plays[playerId] ?? []
  const values = cards.map(valueOf)
  const beats = values.every((v) => v >= trick.bar)

  if (trick.required === 0) {
    next.required = cards.length
    next.bar = values[0]!
    next.holderId = playerId
  } else if (played.length === 0) {
    if (!beats) {
      next.out.push(playerId)
    } else if (sameValue(cards)) {
      // Only a set (or a single card) raises the bar and takes the lead. Different cards that
      // all match or beat it keep the player in the trick, but the lead stays where it was.
      next.bar = values[0]!
      next.required = Math.max(trick.required, cards.length)
      next.holderId = playerId
    }
  } else if (!trick.out.includes(playerId) && cards.length > trick.required - played.length) {
    // Raising on a top-up with a set: everyone now needs as many cards as this player has put in.
    next.bar = values[0]!
    next.required = played.length + cards.length
    next.holderId = playerId
  } else if (!trick.out.includes(playerId)) {
    // Topping up: each card only has to match or beat one card of the set on the table.
    if (beats) {
      next.bar = Math.min(...values)
      next.holderId = playerId
    } else {
      next.out.push(playerId)
    }
  }

  next.plays[playerId] = [...played, ...cards]
  next.turnId = nextTurn(next, seats, playerId)
  return next
}

/** The next player clockwise who is still short of cards, or null when everyone has played enough. */
function nextTurn(trick: Trick, seats: string[], fromId: string): string | null {
  const from = seats.indexOf(fromId)
  for (let i = 1; i <= seats.length; i++) {
    const id = seats[(from + i) % seats.length]!
    if ((trick.plays[id]?.length ?? 0) < trick.required) return id
  }
  return null
}

/** Every combination of `k` cards from `cards`. */
function combinations(cards: readonly Card[], k: number): Card[][] {
  if (k === 0) return [[]]
  if (k > cards.length) return []
  const out: Card[][] = []
  const pick = (from: number, chosen: Card[]) => {
    if (chosen.length === k) return void out.push([...chosen])
    for (let i = from; i <= cards.length - (k - chosen.length); i++) {
      chosen.push(cards[i]!)
      pick(i + 1, chosen)
      chosen.pop()
    }
  }
  pick(0, [])
  return out
}

/**
 * Every play the rules allow this player right now. Empty when it is not their
 * turn. Lists every combination of cards, which is far too many for a large
 * hand, so the app uses `selectable`. The tests check that one against this.
 */
export function legalPlays(trick: Trick, playerId: string, hand: readonly Card[]): Card[][] {
  if (trick.turnId !== playerId || hand.length === 0) return []
  const candidates: Card[][] = []
  const short = cardsToPlay(trick, playerId)
  const played = trick.plays[playerId]?.length ?? 0
  // Exactly the cards needed, in any combination. Starting a trick, that is one card.
  candidates.push(...combinations(hand, Math.min(short, hand.length)))
  // Sets larger than needed raise the count: when starting a trick, on a first play, or on a top-up while still in the trick.
  if (trick.required === 0 || played === 0 || !trick.out.includes(playerId)) {
    const byValue = new Map<number, Card[]>()
    for (const c of hand) byValue.set(valueOf(c), [...(byValue.get(valueOf(c)) ?? []), c])
    for (const same of byValue.values()) {
      for (let k = short + 1; k <= Math.min(same.length, MAX_TRICK_CARDS - played); k++) candidates.push(...combinations(same, k))
    }
  }
  return candidates.filter((cards) => checkPlay(trick, playerId, hand, cards) === null)
}

/**
 * One example of every allowed play that differs in its values. Cards of the
 * same value are interchangeable, so this stays small however large the hand is.
 */
function playsByValue(trick: Trick, playerId: string, hand: readonly Card[]): Card[][] {
  if (trick.turnId !== playerId || hand.length === 0) return []
  const byValue = new Map<number, Card[]>()
  for (const c of hand) byValue.set(valueOf(c), [...(byValue.get(valueOf(c)) ?? []), c])
  // One more of each value than can be played is enough to know what would be kept back, and quicker to check.
  const groups = [...byValue.values()].map((same) => same.slice(0, MAX_TRICK_CARDS + 1))
  const few = groups.flat()
  const short = Math.min(cardsToPlay(trick, playerId), hand.length)
  const candidates: Card[][] = []
  // Exactly the cards needed: some number of cards of each value.
  const pick = (group: number, chosen: Card[]) => {
    if (chosen.length === short) return void candidates.push(chosen)
    if (group === groups.length) return
    const same = groups[group]!
    for (let k = 0; k <= Math.min(same.length, short - chosen.length); k++) pick(group + 1, [...chosen, ...same.slice(0, k)])
  }
  pick(0, [])
  // Larger sets, which raise the count. checkPlay knows who may.
  for (const same of groups) for (let k = short + 1; k <= Math.min(same.length, MAX_TRICK_CARDS); k++) candidates.push(same.slice(0, k))
  return candidates.filter((cards) => checkPlay(trick, playerId, few, cards) === null)
}

/**
 * The cards that can be added to `selected` so that it is still part of a
 * play the rules allow. Cards already selected are not included.
 */
export function selectable(trick: Trick, playerId: string, hand: readonly Card[], selected: readonly Card[]): Set<Card> {
  const count = (cards: readonly Card[], value: number) => cards.filter((c) => valueOf(c) === value).length
  const values = new Set<number>()
  for (const play of playsByValue(trick, playerId, hand)) {
    if (!selected.every((c) => count(play, valueOf(c)) >= count(selected, valueOf(c)))) continue
    for (const c of play) if (count(play, valueOf(c)) > count(selected, valueOf(c))) values.add(valueOf(c))
  }
  return new Set(hand.filter((c) => values.has(valueOf(c)) && !selected.includes(c)))
}
