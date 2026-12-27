import { describe, expect, it } from 'vitest'
import { apply, newRound, publicView } from './engine'
import type { PublicGame } from './engine'
import { framesBetween, setPlayed } from './playback'
import { applyPlay, legalPlays, startTrick } from './trick'

function seeded(seed: number): () => number {
  let x = seed
  return () => {
    x = (x * 1664525 + 1013904223) % 4294967296
    return x / 4294967296
  }
}

const onTable = (g: PublicGame) => [...g.tricks, ...(g.trick ? [g.trick] : [])].flatMap((t) => Object.values(t.plays).flat()).length

/** Every update of a round where the players play at random. */
function updates(players: number, cards: number, seed: number): PublicGame[] {
  const random = seeded(seed)
  let s = newRound(Array.from({ length: players }, (_, i) => `p${i}`), cards, random)
  const out = [publicView(s)]
  const act = (id: string, action: Parameters<typeof apply>[2]) => {
    s = apply(s, id, action, random)
    // As it arrives from the database: a copy, never the same object.
    out.push(JSON.parse(JSON.stringify(publicView(s))) as PublicGame)
  }
  if (s.phase === 'firstTrade') act(s.leaderId, { type: 'chooseTrade', cards: [] })
  for (const id of s.seats) act(id, { type: 'ready' })
  while (s.phase === 'play') {
    const id = s.trick!.turnId!
    const plays = legalPlays(s.trick!, id, s.hands[id]!)
    // Large sets are picked more often than by chance, as they are what makes the order hard to tell.
    const sets = plays.filter((p) => p.length > 1)
    const from = sets.length > 0 && random() < 0.5 ? sets : plays
    act(id, { type: 'play', cards: from[Math.floor(random() * from.length)]! })
  }
  return out
}

describe('framesBetween', () => {
  it('shows every play of any round, one at a time and in turn', () => {
    let bursts = 0
    for (let players = 2; players <= 7; players++) {
      for (const cards of [1, 2, 4, 7]) {
        for (let seed = 1; seed <= 15; seed++) {
          const games = updates(players, cards, seed * 131 + players)
          for (let i = 1; i < games.length; i++) {
            const before = games[i - 1]!
            const after = games[i]!
            const placed = framesBetween(before, after).filter((f) => f.placed)
            let count = onTable(before)
            for (const { game, placed: play } of placed) {
              count += play!.cards.length
              if (onTable(game) !== count) throw new Error('a frame does not add exactly the cards placed')
              if (game.trick!.turnId !== play!.playerId) throw new Error('the turn moved before the cards had landed')
              const held = Object.values(game.handSizes).reduce((a, b) => a + b, 0)
              if (held + count !== players * cards) throw new Error('cards on the table and in the hands do not add up')
              if (game.result !== null) throw new Error('the result is shown too early')
            }
            if (count !== onTable(after)) throw new Error(`plays missing: ${count} of ${onTable(after)}`)
            if (placed.length > 1) bursts++
          }
        }
      }
    }
    // The last trick of nearly every round plays itself.
    expect(bursts).toBeGreaterThan(200)
  }, 60_000)

  it('shows nothing extra when no cards were played', () => {
    const [first, second] = updates(3, 4, 5)
    expect(framesBetween(first!, second!)).toEqual([])
    expect(framesBetween(second!, second!)).toEqual([])
  })

  it('goes straight to the end when updates were missed', () => {
    const games = updates(3, 7, 9)
    const start = games.find((g) => g.phase === 'play')!
    expect(framesBetween(start, games.at(-1)!)).toEqual([])
  })
})

describe('setPlayed', () => {
  const seats = ['a', 'b']
  const game = updates(2, 4, 1).find((g) => g.phase === 'play')!
  // A card is suit * 13 + (value - 2).
  const card = (value: number, suit: number) => suit * 13 + value - 2
  const after = (...plays: [string, number[]][]) => {
    let trick = startTrick(seats, 'a')
    for (const [id, cards] of plays) trick = applyPlay(trick, seats, id, cards)
    const [playerId, cards] = plays.at(-1)!
    return setPlayed({ ...game, trick }, { playerId, cards })
  }

  it('tells a doffel, a troffel and a foffel', () => {
    expect(after(['a', [card(8, 0)]])).toBeNull()
    expect(after(['a', [card(8, 0), card(8, 1)]])).toBe(2)
    expect(after(['a', [card(8, 0)]], ['b', [card(9, 0), card(9, 1), card(9, 2)]])).toBe(3)
    expect(after(['a', [0, 13, 26, 39]])).toBe(4)
    expect(setPlayed(game, null)).toBeNull()
  })

  it('does not count cards that do not take the lead', () => {
    const jacks: [string, number[]] = ['a', [card(11, 0), card(11, 1)]]
    expect(after(jacks, ['b', [card(3, 0), card(3, 1)]])).toBeNull()
    expect(after(jacks, ['b', [card(12, 0), card(13, 1)]])).toBeNull()
    expect(after(jacks, ['b', [card(11, 2), card(11, 3)]])).toBe(2)
  })
})
