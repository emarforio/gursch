import type { DealRule, SessionConfig } from './types'

export const DECK_SIZE = 52

/** Most decks that can be mixed together. Not a rule of the game, only a limit for the settings. */
export const MAX_DECKS = 5

/** How many decks a game is played with. */
export const decksOf = (config: Pick<SessionConfig, 'decks'>): number => config.decks ?? 1

/** The largest possible deal. `decks` has no default, so that no caller forgets it. */
export function maxDeal(playerCount: number, decks: number): number {
  return Math.floor((DECK_SIZE * decks) / playerCount)
}

/** The most cards of one value in this many decks. That is the largest set, and the most cards a trick takes from each player. */
export const maxSet = (decks: number): number => 4 * decks

/** The largest deal there can ever be: two players with the most decks. */
export const MAX_DEAL = maxDeal(2, MAX_DECKS)

/** Largest deal the rule allows for this many players, never below 1. */
export function dealCap(rule: DealRule, playerCount: number, decks: number): number {
  return Math.max(1, maxDeal(playerCount, decks) - rule.capBelowMax)
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n))
}

/** Suggested number of cards for the next round, from the previous round's result. */
export function nextDeal(rule: DealRule, playerCount: number, decks: number, winnerScore: number, loserScore: number): number {
  const cap = dealCap(rule, playerCount, decks)
  const raw =
    rule.mode === 'fixed' ? (rule.fixed ?? cap) : rule.mode === 'loserScore' ? loserScore : loserScore - winnerScore
  return clamp(raw, 1, cap)
}

/** Deal for the first round, limited by what the decks allow. */
export function firstDeal(startCards: number, playerCount: number, decks: number): number {
  return clamp(startCards, 1, maxDeal(playerCount, decks))
}

export type DealHint = 'oneCard' | 'twoCards'

/** Which reminder to show for the small deals that have special rules. The UI holds the wording. */
export function dealHint(cards: number): DealHint | null {
  if (cards === 1) return 'oneCard'
  if (cards === 2) return 'twoCards'
  return null
}
