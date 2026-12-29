import { describe, expect, it } from 'vitest'
import { isWeakHand, sortCards, valueOf } from './cards'
import type { Card } from './cards'
import { apply, maxOpenTrade, newRound } from './engine'
import type { Action, GameState } from './engine'
import { cardsToPlay, checkPlay, legalPlays, selectable } from './trick'

function seeded(seed: number): () => number {
  let x = seed
  return () => {
    x = (x * 1664525 + 1013904223) % 4294967296
    return x / 4294967296
  }
}

const pick = <T>(list: T[], random: () => number): T => list[Math.floor(random() * list.length)]!

/** Some plays a player could try: the lowest cards, and sets of each value in the hand. */
function candidatePlays(hand: Card[], n: number): Card[][] {
  const sorted = sortCards(hand)
  const out: Card[][] = [sorted.slice(0, n), sorted.slice(-n), [...sorted.slice(0, n - 1), sorted.at(-1)!]]
  const byValue = new Map<number, Card[]>()
  for (const c of sorted) byValue.set(valueOf(c), [...(byValue.get(valueOf(c)) ?? []), c])
  for (const set of byValue.values()) for (let k = 1; k <= set.length; k++) out.push(set.slice(0, k))
  return out
}

/** A random action allowed for someone at this point, or null if they have nothing to do. */
function randomAction(s: GameState, id: string, random: () => number): Action | null {
  const hand = s.hands[id]!
  switch (s.phase) {
    case 'firstTrade':
      if (isWeakHand(hand) && random() < 0.3) return { type: 'throw' }
      return id === s.leaderId ? { type: 'chooseTrade', cards: hand.slice(0, Math.floor(random() * (s.cardsDealt + 1))) } : null
    case 'firstDiscard':
      return s.discarding[id] ? null : { type: 'discard', cards: hand.slice(0, s.tradeCount!) }
    case 'openTrade': {
      const max = maxOpenTrade({ ...s, cardsLeft: s.deck.length + s.discard.length })
      const counts = s.vetoedBy ? [] : Array.from({ length: max }, (_, i) => i + 1).filter((n) => !s.suggested.includes(n))
      if (counts.length > 0 && random() < 0.15) return { type: 'propose', count: pick(counts, random) }
      if (s.ready.includes(id)) {
        if (random() < 0.05) return { type: 'unready' }
        return !s.vetoedBy && random() < 0.05 ? { type: 'veto' } : null
      }
      return { type: 'ready' }
    }
    case 'openVote':
      return s.open!.accepted.includes(id) ? null : { type: 'vote', accept: random() < 0.7 }
    case 'openTake': {
      if (s.discarding[id]) return null
      const k = Math.floor(random() * (s.open!.count + 1))
      return { type: 'take', take: s.open!.offered[id]!.slice(0, k), discard: hand.slice(0, k) }
    }
    case 'play': {
      const trick = s.trick!
      if (trick.turnId !== id) return null
      const n = Math.max(1, cardsToPlay(trick, id))
      const legal = candidatePlays(hand, n).filter((cards) => checkPlay(trick, id, hand, cards) === null)
      // The lowest cards are always allowed, so a player can never be stuck.
      if (legal.length === 0) throw new Error(`${id} has no legal play`)
      // Every play found is also one the hand can select, so the UI never hides a legal card.
      // Listing every combination takes too long for the hands and sets of several decks, so there it is what the hand lets a player pick.
      if ((s.decks ?? 1) > 1) {
        const play = pick(legal, random)
        if (!play.every((c, i) => selectable(trick, id, hand, play.slice(0, i)).has(c))) throw new Error('selectable missed a play')
        return { type: 'play', cards: play }
      }
      const listed = legalPlays(trick, id, hand).map((p) => [...p].sort((a, b) => a - b).join())
      for (const p of legal) if (!listed.includes([...p].sort((a, b) => a - b).join())) throw new Error('legalPlays missed a play')
      return { type: 'play', cards: pick(legal, random) }
    }
    case 'over':
      return null
  }
}

function playRound(players: number, cards: number, seed: number, decks = 1): GameState {
  const random = seeded(seed)
  const seats = Array.from({ length: players }, (_, i) => `p${i}`)
  let s = newRound(seats, cards, random, decks)
  for (let steps = 0; s.phase !== 'over'; steps++) {
    if (steps >= 5000) throw new Error('the round does not end')
    const moves = seats.map((id) => [id, randomAction(s, id, random)] as const).filter(([, a]) => a !== null)
    if (moves.length === 0) throw new Error(`nobody can act in ${s.phase}`)
    const [id, action] = pick(moves, random)
    s = apply(s, id, action!, random)

    // Every card of the deck is somewhere exactly once, and everyone holds the same number of cards between tricks.
    const inTrick = s.trick ? Object.values(s.trick.plays).flat() : []
    const played = s.tricks.flatMap((t) => Object.values(t.plays).flat())
    const held = Object.values(s.hands).flat()
    // Face-up cards still on offer: a player who has picked has already made their trade.
    const offered = s.phase === 'openTake' ? seats.filter((p) => !s.discarding[p]).flatMap((p) => s.open!.offered[p]!) : []
    const all = [...held, ...s.deck, ...s.discard, ...played, ...inTrick, ...offered]
    // Plain checks inside the loop: expect() on every step makes this test several times slower.
    if (new Set(all).size !== 52 * decks || all.length !== 52 * decks) throw new Error(`cards lost or duplicated in ${s.phase}`)
    if (JSON.stringify(s.tricks.at(-1) ?? null) !== JSON.stringify(s.lastTrick)) throw new Error('lastTrick is not the last of tricks')
    // During a trade the hands differ while some players have traded and others have not.
    const trading = s.phase === 'firstDiscard' || s.phase === 'openTake'
    if (!trading && (s.phase !== 'play' || s.trick?.required === 0) && new Set(seats.map((p) => s.hands[p]!.length)).size !== 1) {
      throw new Error('hands of different sizes between tricks')
    }
    for (const p of seats) for (const c of s.fresh[p]!) if (!s.hands[p]!.includes(c)) throw new Error('a fresh card is not in the hand')
    // A player is only asked to play when they have a choice; forced plays are made by the engine.
    if (s.phase === 'play') {
      const turn = s.trick!.turnId!
      if (s.hands[turn]!.length <= cardsToPlay(s.trick!, turn)) throw new Error('asked to play without a choice')
    }
  }
  return s
}

describe('random rounds', () => {
  it('work with several decks mixed together', () => {
    let largest = 0
    for (const [players, cards, decks] of [[2, 6, 5], [2, 26, 5], [4, 26, 2], [7, 14, 2], [10, 6, 2], [10, 10, 2], [10, 26, 5], [3, 52, 3], [2, 130, 5]] as const) {
      for (let seed = 1; seed <= (cards > 26 ? 1 : 6); seed++) {
        const s = playRound(players, cards, seed * 31, decks)
        expect(Object.keys(s.result!.scores)).toHaveLength(players)
        expect(s.tricks.at(-1)!.required).toBe(s.result!.finish)
        largest = Math.max(largest, ...s.tricks.map((t) => t.required))
      }
    }
    // Sets larger than a foffel are played too.
    expect(largest).toBeGreaterThan(4)
  }, 60_000)

  it('always finish with a score for everyone', () => {
    let runs = 0
    for (let players = 2; players <= 7; players++) {
      for (const cards of [1, 2, 3, 6, Math.floor(52 / players)]) {
        for (let seed = 1; seed <= 12; seed++) {
          const s = playRound(players, cards, seed * 97 + players)
          const { scores, finish } = s.result!
          // Each finished trick was won by someone, and the last one sets the finish.
          expect(s.tricks).toHaveLength(Object.values(s.tricksWon).reduce((a, b) => a + b, 0))
          expect(s.tricks.at(-1)!.required).toBe(finish)
          expect(Object.keys(scores)).toHaveLength(players)
          for (const v of Object.values(scores)) {
            expect(v).toBeGreaterThanOrEqual(2 * finish)
            expect(v).toBeLessThanOrEqual(14 * finish)
          }
          runs++
        }
      }
    }
    expect(runs).toBeGreaterThan(300)
    // Several hundred rounds take a few seconds, more on a slow CI machine.
  }, 60_000)
})
