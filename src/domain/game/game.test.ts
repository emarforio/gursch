import { describe, expect, it } from 'vitest'
import { deckOf, isWeakHand, shuffle, sortCards, suitOf, valueOf } from './cards'
import type { Card } from './cards'
import { apply, awaiting, discardPile, fromSeat, GameError, maxOpenTrade, newRound, publicView } from './engine'
import type { Action, GameState } from './engine'
import { applyPlay, checkPlay, legalPlays, selectable, startTrick } from './trick'
import type { Trick } from './trick'

const DECK = deckOf(1)

/** A card of the given value; `n` picks the suit so several cards of one value can be made. From 4 it is from the next deck. */
const c = (value: number, n = 0): Card => n * 13 + value - 2

/** A seeded random number generator, so shuffles are repeatable. */
function seeded(seed: number): () => number {
  let x = seed
  return () => {
    x = (x * 1664525 + 1013904223) % 4294967296
    return x / 4294967296
  }
}

const seats = ['A', 'B', 'C']

/** Plays a sequence of [player, cards] into a trick, checking each play first. */
function playAll(hands: Record<string, Card[]>, moves: [string, Card[]][], trick: Trick = startTrick(seats, moves[0]![0])): Trick {
  for (const [id, cards] of moves) {
    expect(checkPlay(trick, id, hands[id]!, cards), `${id} plays ${cards.map(valueOf)}`).toBeNull()
    trick = applyPlay(trick, seats, id, cards)
    hands[id] = hands[id]!.filter((x) => !cards.includes(x))
  }
  return trick
}

describe('discardPile', () => {
  /** Plays a round to its end with the first play allowed each time, and gives the public game at every step. */
  function steps(): ReturnType<typeof publicView>[] {
    const random = seeded(3)
    let s = newRound(seats, 5, random)
    s = apply(s, s.leaderId, { type: 'chooseTrade', cards: [] }, random)
    for (const id of seats) s = apply(s, id, { type: 'ready' }, random)
    const seen = [publicView(s)]
    while (s.phase === 'play') {
      const id = s.trick!.turnId!
      s = apply(s, id, { type: 'play', cards: legalPlays(s.trick!, id, s.hands[id]!)[0]! }, random)
      seen.push(publicView(s))
    }
    return seen
  }
  const played = (g: ReturnType<typeof publicView>) => g.tricks.map((t) => Object.values(t.plays).flat().length)

  it('gets the last trick once the next one is started, and not before', () => {
    let between = 0
    for (const g of steps()) {
      const sizes = played(g)
      const all = sizes.reduce((a, b) => a + b, 0)
      const waiting = g.phase === 'over' || g.trick?.required === 0
      if (waiting && sizes.length > 0) between++
      expect(discardPile(g)).toBe(g.discardSize! + all - (waiting ? (sizes.at(-1) ?? 0) : 0))
    }
    expect(between).toBeGreaterThan(1)
  })

  it('leaves the cards that can be drawn alone', () => {
    const g = steps().at(-1)!
    expect(g.discardSize).toBe(0)
    expect(discardPile(g)).toBeGreaterThan(0)
  })
})

describe('cards', () => {
  it('has 52 distinct cards with values 2 to 14', () => {
    expect(new Set(DECK).size).toBe(52)
    expect(Math.min(...DECK.map(valueOf))).toBe(2)
    expect(Math.max(...DECK.map(valueOf))).toBe(14)
    expect(DECK.filter((x) => valueOf(x) === 14)).toHaveLength(4)
  })

  it('has every value and suit once per deck when several are mixed, each its own card', () => {
    const three = deckOf(3)
    expect(new Set(three).size).toBe(156)
    expect(three.filter((x) => valueOf(x) === 14 && suitOf(x) === 1)).toHaveLength(3)
    expect(Math.max(...three.map(suitOf))).toBe(3)
  })

  it('shuffles without losing cards', () => {
    expect(shuffle(DECK, seeded(1)).sort((a, b) => a - b)).toEqual([...DECK])
  })

  it('knows a weak hand', () => {
    expect(isWeakHand([c(2), c(10), c(7)])).toBe(true)
    expect(isWeakHand([c(2), c(11)])).toBe(false)
  })

  it('sorts by value', () => {
    expect(sortCards([c(14), c(3, 2), c(3), c(9)]).map(valueOf)).toEqual([3, 3, 9, 14])
  })
})

describe('selectable', () => {
  it('finds the same cards as trying every combination', () => {
    const random = seeded(11)
    const deck = deckOf(2)
    for (let n = 0; n < 300; n++) {
      const dealt = shuffle(deck, random)
      const first = dealt[0]!
      const set = deck.filter((x) => valueOf(x) === valueOf(first)).slice(0, 1 + (n % 6))
      // Few values, so that large sets are common.
      const hand = dealt.filter((x) => !set.includes(x) && valueOf(x) % 3 === 0).slice(0, 9)
      const t = applyPlay(startTrick(seats, 'A', 2), seats, 'A', set)
      const plays = legalPlays(t, 'B', hand)
      const some = plays[Math.floor(random() * plays.length)]!
      for (const picked of [[], some.slice(0, 1), some.slice(0, 2), some.slice(0, 4)]) {
        const expected = new Set(plays.filter((p) => picked.every((x) => p.includes(x))).flat().filter((x) => !picked.includes(x)))
        expect(selectable(t, 'B', hand, picked)).toEqual(expected)
      }
    }
  })

  it('is quick with the largest hand there can be', () => {
    const hand = shuffle(deckOf(5), seeded(5)).slice(0, 130)
    const twos = Array.from({ length: 20 }, (_, n) => c(2, n))
    const t = applyPlay(startTrick(seats, 'A', 5), seats, 'A', twos)
    const start = Date.now()
    expect(selectable(t, 'B', hand, []).size).toBe(130)
    expect(Date.now() - start).toBeLessThan(200)
  })
})

describe('several decks', () => {
  it('allow sets of up to four cards per deck', () => {
    const sevens = Array.from({ length: 12 }, (_, n) => c(7, n))
    const one = startTrick(seats, 'A')
    expect(checkPlay(one, 'A', sevens, sevens.slice(0, 4))).toBeNull()
    expect(checkPlay(one, 'A', sevens, sevens.slice(0, 5))).toBe('overFoffel')
    const two = startTrick(seats, 'A', 2)
    expect(checkPlay(two, 'A', sevens, sevens.slice(0, 5))).toBeNull()
    expect(checkPlay(two, 'A', sevens, sevens.slice(0, 8))).toBeNull()
    expect(checkPlay(two, 'A', sevens, sevens.slice(0, 9))).toBe('overFoffel')
  })

  it('raise with a 5-offel, which everyone then has to follow with five cards', () => {
    const nines = [0, 1, 2, 3, 4].map((n) => c(9, n))
    const hands = { A: [c(8), c(2), c(3), c(4), c(5)], B: nines, C: [c(9, 5), c(9, 6), c(10), c(11), c(12)] }
    const t = playAll(hands, [['A', [c(8)]], ['B', nines]], startTrick(seats, 'A', 2))
    expect(t).toMatchObject({ required: 5, bar: 9, holderId: 'B', turnId: 'C' })
    expect(checkPlay(t, 'C', hands.C, hands.C.slice(0, 4))).toBe('tooFew')
    expect(checkPlay(t, 'C', hands.C, hands.C)).toBeNull()
  })

  it('end the round on a 5-offel when it uses up everyone\'s cards', () => {
    const sixes = [0, 1, 2, 3, 4].map((n) => c(6, n))
    let s = newRound(['A', 'B'], 5, seeded(3), 2)
    s = { ...s, phase: 'openTrade', leaderId: 'A', hands: { A: sixes, B: [c(2), c(3), c(4), c(5), c(14)] } }
    s = apply(s, 'A', { type: 'ready' }, seeded(1))
    s = apply(s, 'B', { type: 'ready' }, seeded(1))
    s = apply(s, 'A', { type: 'play', cards: sixes }, seeded(1))
    expect(s.result).toEqual({ scores: { A: 30, B: 28 }, finish: 5, lastTrickLeaderId: 'A' })
  })

  it('let two cards that look the same be played as a doffel', () => {
    const twins = [c(7), c(7, 4)]
    expect(suitOf(twins[0]!)).toBe(suitOf(twins[1]!))
    expect(checkPlay(startTrick(seats, 'A'), 'A', [...twins, c(9)], twins)).toBeNull()
  })
})

describe('following a single card', () => {
  it('allows the same or higher value, or the lowest card, and nothing in between', () => {
    const t = playAll({ A: [c(8)] }, [['A', [c(8)]]])
    const hand = [c(3), c(6), c(8, 1), c(12)]
    expect(checkPlay(t, 'B', hand, [c(12)])).toBeNull()
    expect(checkPlay(t, 'B', hand, [c(8, 1)])).toBeNull()
    expect(checkPlay(t, 'B', hand, [c(3)])).toBeNull()
    expect(checkPlay(t, 'B', hand, [c(6)])).toBe('between')
    expect(checkPlay(t, 'C', hand, [c(12)])).toBe('notYourTurn')
  })

  it('gives the trick to the last player of the highest value', () => {
    const t = playAll({ A: [c(9)], B: [c(9, 1)], C: [c(4)] }, [
      ['A', [c(9)]],
      ['B', [c(9, 1)]],
      ['C', [c(4)]],
    ])
    expect(t.turnId).toBeNull()
    expect(t.holderId).toBe('B')
    expect(t.out).toEqual(['C'])
  })

  it('only lets an ace beat an ace', () => {
    const t = playAll({ A: [c(14)] }, [['A', [c(14)]]])
    expect(checkPlay(t, 'B', [c(13), c(5)], [c(13)])).toBe('between')
    expect(checkPlay(t, 'B', [c(13), c(5)], [c(5)])).toBeNull()
  })
})

describe('playing several cards', () => {
  it('requires a set to start with several cards', () => {
    const t = startTrick(seats, 'A')
    expect(checkPlay(t, 'A', [c(6), c(6, 1), c(7)], [c(6), c(6, 1)])).toBeNull()
    expect(checkPlay(t, 'A', [c(6), c(6, 1), c(7)], [c(6), c(7)])).toBe('notASet')
  })

  it('judges each card on its own against a doffel', () => {
    const t = playAll({ A: [c(6), c(6, 1)] }, [['A', [c(6), c(6, 1)]]])
    const hand = [c(4), c(5), c(11), c(13)]
    expect(checkPlay(t, 'B', hand, [c(11), c(4)])).toBeNull()
    expect(checkPlay(t, 'B', hand, [c(4), c(5)])).toBeNull()
    expect(checkPlay(t, 'B', hand, [c(11), c(5)])).toBe('between')
    expect(checkPlay(t, 'B', hand, [c(11)])).toBe('tooFew')
  })

  it('does not raise the bar with two different cards', () => {
    const t = playAll({ A: [c(6), c(6, 1)], B: [c(11), c(4), c(9)] }, [
      ['A', [c(6), c(6, 1)]],
      ['B', [c(11), c(4)]],
    ])
    expect(t.bar).toBe(6)
    expect(t.out).toEqual(['B'])
    expect(t.holderId).toBe('A')
  })

  it('keeps the lead with the set when different cards beat it', () => {
    // A single 7, then a doffel of 7s takes the lead. An 8 and a 10 stay in the trick but do not lead it.
    const hands = { A: [c(7), c(9), c(3)], B: [c(7, 1), c(7, 2), c(4)], C: [c(8), c(10), c(2)] }
    const t = playAll(hands, [
      ['A', [c(7)]],
      ['B', [c(7, 1), c(7, 2)]],
      ['C', [c(8), c(10)]],
    ])
    expect(t.bar).toBe(7)
    expect(t.out).toEqual([])
    expect(t.holderId).toBe('B')
    expect(t.turnId).toBe('A')
  })

  it('example 1: a late top-up that matches the bar wins', () => {
    const hands = { A: [c(8), c(10, 2), c(2)], B: [c(10), c(10, 1), c(5)], C: [c(11), c(3), c(12)] }
    const t = playAll(hands, [
      ['A', [c(8)]],
      ['B', [c(10), c(10, 1)]],
      ['C', [c(11), c(3)]],
      ['A', [c(10, 2)]],
    ])
    expect(t.required).toBe(2)
    expect(t.out).toEqual(['C'])
    expect(t.turnId).toBeNull()
    expect(t.holderId).toBe('A')
  })

  it('example 2: sets raise the bar and the turn goes round again', () => {
    const hands = { A: [c(8), c(10), c(13)], B: [c(3), c(4), c(12)], C: [c(9), c(9, 1), c(14)] }
    let t = playAll(hands, [
      ['A', [c(8)]],
      ['B', [c(3)]],
      ['C', [c(9), c(9, 1)]],
    ])
    expect(t.turnId).toBe('A')
    t = playAll(hands, [['A', [c(10)]]], t)
    expect(t.bar).toBe(10)
    expect(t.turnId).toBe('B')
    // B cannot win any more, but still follows the rule.
    expect(checkPlay(t, 'B', hands.B, [c(12)])).toBeNull()
    t = playAll(hands, [['B', [c(4)]]], t)
    expect(t.turnId).toBeNull()
    expect(t.holderId).toBe('A')
  })

  it('lets a set on a single card raise the count only when it matches the bar', () => {
    const t = playAll({ A: [c(9)] }, [['A', [c(9)]]])
    expect(checkPlay(t, 'B', [c(5), c(5, 1), c(12)], [c(5), c(5, 1)])).toBe('setTooLow')
    expect(checkPlay(t, 'B', [c(9, 1), c(9, 2), c(12)], [c(9, 1), c(9, 2)])).toBeNull()
  })

  it('lets a player still in the trick raise with a set on a top-up', () => {
    // A plays an 8, B follows with an 8, C raises with two 10s. A then raises again with two queens.
    const hands = {
      A: [c(8), c(12), c(12, 1), c(2)],
      B: [c(8, 1), c(13), c(14), c(3)],
      C: [c(10), c(10, 1), c(14, 1), c(4)],
    }
    let t = playAll(hands, [
      ['A', [c(8)]],
      ['B', [c(8, 1)]],
      ['C', [c(10), c(10, 1)]],
    ])
    expect(t.turnId).toBe('A')
    t = playAll(hands, [['A', [c(12), c(12, 1)]]], t)
    expect(t.required).toBe(3)
    expect(t.bar).toBe(12)
    expect(t.holderId).toBe('A')
    // B now needs two more cards against the queens, and C one more.
    expect(t.turnId).toBe('B')
    expect(checkPlay(t, 'B', hands.B, [c(13)])).toBe('tooFew')
    t = playAll(hands, [['B', [c(13), c(14)]]], t)
    expect(t.holderId).toBe('B')
    expect(t.turnId).toBe('C')
    expect(checkPlay(t, 'C', hands.C, [c(14, 1)])).toBeNull()
    // No trick can need more than four cards each.
    expect(checkPlay(t, 'C', [c(14, 1), c(14, 2), c(14, 3), c(4)], [c(14, 1), c(14, 2), c(14, 3)])).toBe('overFoffel')
  })

  it('does not let a player who is out raise on a top-up', () => {
    // A plays an 8, B plays the lowest card, C plays two 10s, A beats a 10 with a jack.
    const hands = { A: [c(8), c(11), c(2)], B: [c(4), c(13), c(13, 1), c(5)], C: [c(10), c(10, 1), c(3)] }
    let t = playAll(hands, [
      ['A', [c(8)]],
      ['B', [c(4)]],
      ['C', [c(10), c(10, 1)]],
      ['A', [c(11)]],
    ])
    expect(t.turnId).toBe('B')
    expect(checkPlay(t, 'B', hands.B, [c(13), c(13, 1)])).toBe('outCannotRaise')
    expect(legalPlays(t, 'B', hands.B).every((p) => p.length === 1)).toBe(true)
    // B plays a king but has given up the trick by not beating the first card.
    t = playAll(hands, [['B', [c(13)]]], t)
    expect(t.turnId).toBeNull()
    expect(t.holderId).toBe('A')
  })

  it('needs exactly the missing cards on a top-up', () => {
    const hands = { A: [c(8), c(10), c(13)], B: [c(9), c(9, 1), c(2)], C: [c(11), c(11, 1), c(3)] }
    const t = playAll(hands, [
      ['A', [c(8)]],
      ['B', [c(9), c(9, 1)]],
      ['C', [c(11), c(11, 1)]],
    ], startTrick(seats, 'A'))
    expect(checkPlay(t, 'A', hands.A, [c(10), c(13)])).toBe('notASet')
    expect(checkPlay(t, 'A', hands.A, [c(13)])).toBeNull()
  })
})

describe('legal plays', () => {
  it('lists only what the rules allow when following a single card', () => {
    const t = playAll({ A: [c(8)] }, [['A', [c(8)]]])
    const hand = [c(3), c(6), c(8, 1), c(12), c(12, 1)]
    const plays = legalPlays(t, 'B', hand).map((p) => p.map(valueOf).sort((a, b) => a - b))
    expect(plays).toEqual(expect.arrayContaining([[3], [8], [12], [12, 12]]))
    expect(plays).not.toContainEqual([6])
    expect(plays).toHaveLength(5)
    expect(legalPlays(t, 'C', hand)).toEqual([])
  })

  it('offers the cards that can still complete a play', () => {
    const t = playAll({ A: [c(6), c(6, 1)] }, [['A', [c(6), c(6, 1)]]])
    const hand = [c(4), c(5), c(11), c(13)]
    expect([...selectable(t, 'B', hand, [])].map(valueOf).sort((a, b) => a - b)).toEqual([4, 5, 11, 13])
    // With the jack chosen, the other card must be the 4 (the lowest) or the king.
    expect([...selectable(t, 'B', hand, [c(11)])].map(valueOf).sort((a, b) => a - b)).toEqual([4, 13])
    // With the 5 chosen, only the 4 makes it the two lowest.
    expect([...selectable(t, 'B', hand, [c(5)])].map(valueOf)).toEqual([4])
  })

  it('lets a trick start with any card or set', () => {
    const t = startTrick(seats, 'A')
    const hand = [c(6), c(6, 1), c(7)]
    expect([...selectable(t, 'A', hand, [c(6)])]).toEqual([c(6, 1)])
    expect(legalPlays(t, 'A', hand)).toHaveLength(4)
  })
})

/** Puts chosen hands into a state and skips to play, for testing whole rounds. */
function rigged(hands: Record<string, Card[]>, leaderId = 'A'): GameState {
  const s = newRound(seats, hands.A!.length, seeded(1))
  s.hands = structuredClone(hands)
  s.faceUp = {}
  s.leaderId = leaderId
  s.phase = 'play'
  s.trick = startTrick(seats, leaderId)
  return s
}

function run(s: GameState, moves: [string, Action][]): GameState {
  for (const [id, action] of moves) s = apply(s, id, action, seeded(2))
  return s
}

describe('a round', () => {
  it('deals the cards with the last one face up and picks the leader', () => {
    const s = newRound(['A', 'B', 'C', 'D'], 6, seeded(7))
    const all = Object.values(s.hands).flat()
    expect(all).toHaveLength(24)
    expect(new Set([...all, ...s.deck, ...s.discard]).size).toBe(52)
    for (const id of s.seats) expect(s.faceUp[id]).toBe(s.hands[id]!.at(-1))
    const top = Math.max(...s.seats.map((id) => valueOf(s.faceUp[id]!)))
    const tied = s.seats.filter((id) => valueOf(s.faceUp[id]!) === top)
    expect(tied).toContain(s.leaderId)
    if (tied.length > 1) expect(s.leaderDraws.length).toBeGreaterThan(0)
    expect(s.phase).toBe('firstTrade')
  })

  it('always breaks a tie for leader with extra cards', () => {
    for (let seed = 1; seed < 60; seed++) {
      const s = newRound(['A', 'B', 'C', 'D', 'E'], 4, seeded(seed))
      if (s.leaderDraws.length === 0) continue
      const last = s.leaderDraws.at(-1)!
      const top = Math.max(...Object.values(last).map(valueOf))
      expect(Object.keys(last).filter((id) => valueOf(last[id]!) === top)).toEqual([s.leaderId])
    }
  })

  it('deals one card face down and picks the leader with extra cards', () => {
    const s = newRound(seats, 1, seeded(3))
    expect(s.leaderDraws.length).toBeGreaterThan(0)
    expect(s.faceUp).toEqual({})
    expect(s.phase).toBe('openTrade')
  })

  it('shows all the cards of a one card round once everyone is ready', () => {
    let s = newRound(seats, 1, seeded(3))
    const r = seeded(9)
    const dealt = Object.fromEntries(seats.map((id) => [id, s.hands[id]!]))
    expect(maxOpenTrade({ ...s, cardsLeft: s.deck.length + s.discard.length })).toBe(0)
    expect(() => apply(s, 'A', { type: 'propose', count: 1 }, r)).toThrow(GameError)
    s = apply(s, 'A', { type: 'ready' }, r)
    s = apply(s, 'B', { type: 'ready' }, r)
    expect(s.phase).toBe('openTrade')
    s = apply(s, 'C', { type: 'ready' }, r)
    expect(s.phase).toBe('over')
    expect(s.tricks).toHaveLength(1)
    expect(s.tricks[0]!.plays).toEqual(dealt)
    expect(s.tricks[0]!.starterId).toBe(s.leaderId)
  })

  it('plays the last card of each hand by itself', () => {
    // After the first trick everyone has one card left and nobody has a choice.
    let s = rigged({ A: [c(5), c(9)], B: [c(6), c(10)], C: [c(7), c(11)] })
    s = run(s, [
      ['A', { type: 'play', cards: [c(5)] }],
      ['B', { type: 'play', cards: [c(6)] }],
    ])
    expect(s.phase).toBe('play')
    s = run(s, [['C', { type: 'play', cards: [c(7)] }]])
    expect(s.phase).toBe('over')
    expect(s.tricks.map((t) => t.plays)).toEqual([
      { A: [c(5)], B: [c(6)], C: [c(7)] },
      { A: [c(9)], B: [c(10)], C: [c(11)] },
    ])
  })

  it('skips the first trade with two cards each', () => {
    expect(newRound(seats, 2, seeded(3)).phase).toBe('openTrade')
  })

  it('runs the first trade', () => {
    let s = newRound(seats, 5, seeded(4))
    const leader = s.leaderId
    const other = seats.find((id) => id !== leader)!
    expect(() => apply(s, other, { type: 'chooseTrade', cards: s.hands[other]!.slice(0, 2) }, seeded(1))).toThrow(GameError)
    expect(() => apply(s, leader, { type: 'chooseTrade', cards: s.hands[other]!.slice(0, 2) }, seeded(1))).toThrow('notInHand')
    const before = structuredClone(s.hands)
    // The starter picks their two cards, which sets the count for everyone.
    s = run(s, [[leader, { type: 'chooseTrade', cards: before[leader]!.slice(0, 2) }]])
    expect(s.phase).toBe('firstDiscard')
    expect(s.tradeCount).toBe(2)
    expect(publicView(s).chosen).toEqual([leader])
    expect(() => apply(s, leader, { type: 'discard', cards: before[leader]!.slice(0, 2) }, seeded(1))).toThrow('alreadyDone')
    for (const id of seats) if (id !== leader) s = run(s, [[id, { type: 'discard', cards: before[id]!.slice(0, 2) }]])
    expect(s.phase).toBe('openTrade')
    for (const id of seats) {
      expect(s.hands[id]).toHaveLength(5)
      expect(s.hands[id]).not.toContain(before[id]![0])
      expect(s.hands[id]!.slice(0, 3)).toEqual(before[id]!.slice(2))
    }
    expect(s.discard).toHaveLength(6 + s.leaderDraws.reduce((n, d) => n + Object.keys(d).length, 0))
  })

  it('marks the new cards of a trade and forgets them once the player plays', () => {
    let s = newRound(seats, 5, seeded(4))
    expect(Object.keys(s.faceUp)).toHaveLength(3)
    const before = structuredClone(s.hands)
    s = run(s, [[s.leaderId, { type: 'chooseTrade', cards: before[s.leaderId]!.slice(0, 2) }]])
    // The face-up cards of the deal are not shown once the first trade is chosen.
    expect(s.faceUp).toEqual({})
    for (const id of seats) if (id !== s.leaderId) s = run(s, [[id, { type: 'discard', cards: before[id]!.slice(0, 2) }]])
    for (const id of seats) {
      expect(s.fresh[id]).toHaveLength(2)
      expect(s.hands[id]!.slice(3)).toEqual(s.fresh[id])
    }
    expect((publicView(s) as Record<string, unknown>).fresh).toBeUndefined()
    // The marks go at the next step: here, play starting.
    s = run(s, seats.map((id) => [id, { type: 'ready' }] as [string, Action]))
    for (const id of seats) expect(s.fresh[id]).toEqual([])
  })

  it('shows the face-up cards of a two card deal until play starts', () => {
    let s = newRound(seats, 2, seeded(3))
    expect(Object.keys(s.faceUp)).toHaveLength(3)
    s = run(s, seats.map((id) => [id, { type: 'ready' }] as [string, Action]))
    expect(s.faceUp).toEqual({})
  })

  it('lets a weak hand be thrown only before the leader chooses', () => {
    let s = newRound(seats, 3, seeded(5))
    s.hands.B = [c(2), c(5), c(10)]
    s = run(s, [['B', { type: 'throw' }]])
    expect(s.thrown).toEqual([{ playerId: 'B', cards: [c(2), c(5), c(10)] }])
    expect(s.hands.B).toHaveLength(3)
    expect(s.faceUp.B).toBeUndefined()
    expect(s.fresh.B).toEqual(s.hands.B)
    s.hands.C = [c(2), c(5, 1), c(13)]
    expect(() => apply(s, 'C', { type: 'throw' }, seeded(1))).toThrow('notWeak')
    s = run(s, [[s.leaderId, { type: 'chooseTrade', cards: [] }]])
    expect(() => apply(s, 'B', { type: 'throw' }, seeded(1))).toThrow('wrongPhase')
  })

  it('runs an open trade that everyone agrees to', () => {
    let s = newRound(seats, 4, seeded(6))
    s = run(s, [[s.leaderId, { type: 'chooseTrade', cards: [] }], ['A', { type: 'propose', count: 2 }]])
    expect(s.phase).toBe('openVote')
    s = run(s, [['B', { type: 'vote', accept: true }], ['C', { type: 'vote', accept: true }]])
    expect(s.phase).toBe('openTake')
    const offered = s.open!.offered
    for (const id of seats) expect(offered[id]).toHaveLength(2)
    const handA = [...s.hands.A!]
    s = run(s, [
      ['A', { type: 'take', take: [offered.A![0]!], discard: [handA[0]!] }],
      ['B', { type: 'take', take: [], discard: [] }],
    ])
    expect(publicView(s).chosen).toEqual(['A', 'B'])
    s = run(s, [['C', { type: 'take', take: offered.C!, discard: s.hands.C!.slice(0, 2) }]])
    expect(s.phase).toBe('openTrade')
    expect(s.hands.A).toContain(offered.A![0])
    expect(s.hands.A).not.toContain(handA[0])
    expect(s.fresh.A).toEqual([offered.A![0]])
    expect(s.fresh.B).toEqual([])
    expect(s.fresh.C).toEqual(offered.C)
    expect(s.hands.C).toHaveLength(4)
    // Everyone saw what was taken, so it stays public until the next step.
    expect(publicView(s).lastOpen).toEqual({ offered, taken: { A: [offered.A![0]], B: [], C: offered.C } })
    s = run(s, [['B', { type: 'propose', count: 1 }]])
    expect(s.lastOpen).toBeNull()
  })

  it('lets each number of cards be suggested once until a trade is made', () => {
    let s = newRound(seats, 4, seeded(6))
    s = run(s, [[s.leaderId, { type: 'chooseTrade', cards: [] }], ['A', { type: 'propose', count: 2 }], ['B', { type: 'vote', accept: false }]])
    expect(() => apply(s, 'C', { type: 'propose', count: 2 }, seeded(1))).toThrow('alreadySuggested')
    s = run(s, [['C', { type: 'propose', count: 1 }], ['A', { type: 'vote', accept: true }], ['B', { type: 'vote', accept: true }]])
    s = run(s, seats.map((id) => [id, { type: 'take', take: [], discard: [] }] as [string, Action]))
    expect(s.suggested).toEqual([])
    s = run(s, [['B', { type: 'propose', count: 2 }]])
    expect(s.phase).toBe('openVote')
  })

  it('keeps players ready when an open trade is refused, but not after one is made', () => {
    let s = newRound(seats, 2, seeded(6))
    s = run(s, [['A', { type: 'ready' }], ['B', { type: 'propose', count: 1 }], ['C', { type: 'vote', accept: false }]])
    expect(s.ready).toEqual(['A'])
    s = run(s, [['B', { type: 'propose', count: 2 }], ['A', { type: 'vote', accept: true }], ['C', { type: 'vote', accept: true }]])
    s = run(s, seats.map((id) => [id, { type: 'take', take: [], discard: [] }] as [string, Action]))
    expect(s.ready).toEqual([])
  })

  it('makes each open trade as soon as the player has picked', () => {
    let s = newRound(seats, 4, seeded(6))
    s = run(s, [[s.leaderId, { type: 'chooseTrade', cards: [] }], ['A', { type: 'propose', count: 2 }], ['B', { type: 'vote', accept: true }], ['C', { type: 'vote', accept: true }]])
    const offered = s.open!.offered
    const gone = s.hands.A![0]!
    const discards = s.discard.length
    s = run(s, [['A', { type: 'take', take: [offered.A![1]!], discard: [gone] }]])
    expect(s.phase).toBe('openTake')
    expect(s.hands.A).toContain(offered.A![1])
    expect(s.hands.A).not.toContain(gone)
    expect(s.discard).toHaveLength(discards + 2)
    expect(publicView(s).open!.taken).toEqual({ A: [offered.A![1]] })
  })

  it('throws first-trade cards at once and deals in seat order from the starter', () => {
    let s = newRound(seats, 4, seeded(6))
    const [first, second, third] = fromSeat(seats, s.leaderId) as [string, string, string]
    s = run(s, [[first, { type: 'chooseTrade', cards: s.hands[first]!.slice(0, 2) }]])
    expect(s.dealt).toEqual([first])
    expect(s.hands[first]).toHaveLength(4)
    // The player after next throws first: their cards go at once, but they wait for the one before them.
    s = run(s, [[third, { type: 'discard', cards: s.hands[third]!.slice(0, 2) }]])
    expect(s.hands[third]).toHaveLength(2)
    expect(publicView(s).discardSize).toBe(s.discard.length)
    expect(s.dealt).toEqual([first])
    s = run(s, [[second, { type: 'discard', cards: s.hands[second]!.slice(0, 2) }]])
    expect(s.phase).toBe('openTrade')
    for (const id of seats) expect(s.hands[id]).toHaveLength(4)
  })

  it('starts play at once when a player vetoes open trades', () => {
    let s = newRound(['A', 'B', 'C'], 5, seeded(3))
    s = run(s, [[s.leaderId, { type: 'chooseTrade', cards: [] }], ['A', { type: 'ready' }], ['A', { type: 'veto' }]])
    expect(s.vetoedBy).toBe('A')
    expect(s.phase).toBe('play')
    expect(s.trick!.turnId).toBe(s.leaderId)
    expect(() => apply(s, 'B', { type: 'propose', count: 1 }, seeded(1))).toThrow('wrongPhase')
  })

  it('finishes a game stored when a veto still waited for everyone', () => {
    let s = newRound(['A', 'B', 'C'], 5, seeded(3))
    s = run(s, [[s.leaderId, { type: 'chooseTrade', cards: [] }]])
    s = { ...s, vetoedBy: 'A', ready: ['A'] }
    expect(() => apply(s, 'B', { type: 'propose', count: 1 }, seeded(1))).toThrow('vetoed')
    s = run(s, [['B', { type: 'ready' }], ['C', { type: 'ready' }]])
    expect(s.phase).toBe('play')
  })

  it('shuffles the discard pile into a new deck when the deck runs out', () => {
    let s = newRound(seats, 4, seeded(6))
    const leader = s.leaderId
    // Everything left goes on the discard pile, so the first trade has to draw from it.
    s.discard.push(...s.deck)
    s.deck = []
    const pile = [...s.discard, ...s.hands[leader]!.slice(0, 2)]
    s = run(s, [[leader, { type: 'chooseTrade', cards: s.hands[leader]!.slice(0, 2) }]])
    expect(s.discard).toEqual([])
    expect(s.deck).toHaveLength(pile.length - 2)
    expect([...s.deck, ...s.fresh[leader]!].sort((a, b) => a - b)).toEqual([...pile].sort((a, b) => a - b))
    // Not simply the pile in the order the cards were thrown.
    expect(s.deck).not.toEqual(pile.slice(0, -2))
  })

  it('forgets the open trade when play starts', () => {
    let s = newRound(seats, 2, seeded(6))
    s = run(s, [['A', { type: 'propose', count: 1 }], ['B', { type: 'vote', accept: true }], ['C', { type: 'vote', accept: true }]])
    s = run(s, seats.map((id) => [id, { type: 'take', take: [], discard: [] }] as [string, Action]))
    expect(s.lastOpen?.taken).toEqual({ A: [], B: [], C: [] })
    s = run(s, seats.map((id) => [id, { type: 'ready' }] as [string, Action]))
    expect(s.lastOpen).toBeNull()
  })

  it('knows whom it is waiting for', () => {
    let s = newRound(seats, 4, seeded(6))
    const leader = s.leaderId
    expect(awaiting(publicView(s))).toEqual([leader])
    s = run(s, [[leader, { type: 'chooseTrade', cards: [s.hands[leader]![0]!] }]])
    expect(awaiting(publicView(s))).toEqual(seats.filter((id) => id !== leader))
    s = run(s, seats.filter((id) => id !== leader).map((id) => [id, { type: 'discard', cards: [s.hands[id]![0]!] }] as [string, Action]))
    expect(awaiting(publicView(s))).toEqual(seats)
    s = run(s, [['A', { type: 'ready' }], ['B', { type: 'propose', count: 1 }]])
    expect(awaiting(publicView(s))).toEqual(['A', 'C'])
    s = run(s, [['A', { type: 'vote', accept: true }], ['C', { type: 'vote', accept: true }], ['C', { type: 'take', take: [], discard: [] }]])
    expect(awaiting(publicView(s))).toEqual(['A', 'B'])
    s = rigged({ A: [c(13), c(4)], B: [c(9), c(3)], C: [c(12), c(7)] })
    expect(awaiting(publicView(s))).toEqual(['A'])
  })

  it('drops an open trade when someone refuses, and starts play when all are ready', () => {
    let s = newRound(seats, 2, seeded(6))
    s = run(s, [['B', { type: 'propose', count: 1 }], ['C', { type: 'vote', accept: false }]])
    expect(s.phase).toBe('openTrade')
    expect(s.refusedBy).toBe('C')
    s = run(s, [['A', { type: 'ready' }], ['B', { type: 'ready' }], ['C', { type: 'ready' }]])
    expect(s.phase).toBe('play')
    expect(s.trick!.turnId).toBe(s.leaderId)
  })

  it('limits an open trade to what the cards allow', () => {
    expect(maxOpenTrade({ seats, cardsDealt: 5, cardsLeft: 30 })).toBe(5)
    expect(maxOpenTrade({ seats, cardsDealt: 5, cardsLeft: 7 })).toBe(2)
  })

  it('scores the last trick and hands the lead to the trick winner', () => {
    let s = rigged({ A: [c(13), c(4)], B: [c(9), c(3)], C: [c(12), c(7)] })
    s = run(s, [
      ['A', { type: 'play', cards: [c(13)] }],
      ['B', { type: 'play', cards: [c(3)] }],
      ['C', { type: 'play', cards: [c(7)] }],
    ])
    // Everyone has one card left, so the last trick plays by itself.
    expect(s.phase).toBe('over')
    expect(s.tricks[0]!.holderId).toBe('A')
    expect(s.tricks[1]!.starterId).toBe('A')
    expect(s.tricks[1]!.plays).toEqual({ A: [c(4)], B: [c(9)], C: [c(12)] })
    expect(s.result).toEqual({ scores: { A: 4, B: 9, C: 12 }, finish: 1, lastTrickLeaderId: 'A' })
  })

  it('ends on a doffel when a set uses up the last cards', () => {
    let s = rigged({ A: [c(5), c(8)], B: [c(6), c(6, 1)], C: [c(2), c(14)] })
    s = run(s, [
      ['A', { type: 'play', cards: [c(5)] }],
      ['B', { type: 'play', cards: [c(6), c(6, 1)] }],
    ])
    // C must play both cards and A their last one, so the engine plays them.
    expect(s.phase).toBe('over')
    expect(s.tricks[0]!.plays).toEqual({ A: [c(5), c(8)], B: [c(6), c(6, 1)], C: [c(2), c(14)] })
    expect(s.result).toEqual({ scores: { A: 13, B: 12, C: 16 }, finish: 2, lastTrickLeaderId: 'A' })
    expect(s.tricksWon.A).toBe(1)
  })

  it('keeps hands and choices out of the public view', () => {
    const s = newRound(seats, 4, seeded(8))
    const view = publicView(s) as Record<string, unknown>
    expect(view.hands).toBeUndefined()
    expect(view.deck).toBeUndefined()
    expect(view.discarding).toBeUndefined()
    expect(view.handSizes).toEqual({ A: 4, B: 4, C: 4 })
    expect(view.cardsLeft).toBe(40)
  })
})
