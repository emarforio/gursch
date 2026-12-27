import { describe, expect, it } from 'vitest'
import { asSavedPlayers, currentDeal, matchesSearch } from './session'
import { computeStats } from './stats'
import { DEFAULT_CONFIG } from './types'
import type { Player, Round, Session } from './types'

const player = (id: string, uid?: string): Player => ({ id, name: id, guest: false, createdAt: 0, ...(uid ? { uid } : {}) })

function session(id: string, winnerId: string, loserId: string, extra: Partial<Session> = {}): Session {
  const seats = [winnerId, loserId]
  const round: Round = {
    id: `${id}-1`,
    at: 0,
    seats,
    cardsDealt: 3,
    finish: 1,
    scores: { [winnerId]: 3, [loserId]: 9 },
    lastTrickLeaderId: winnerId,
    winnerId,
    loserId,
    formula: DEFAULT_CONFIG.formula,
    amount: 12,
  }
  return { id, name: id, createdAt: 0, shared: false, config: DEFAULT_CONFIG, players: seats.map((p) => ({ id: p, name: p })), seats, rounds: [round], ...extra }
}

describe('asSavedPlayers', () => {
  it('counts a linked player as one person at the table and online', () => {
    const sessions = [session('table', 'marf', 'bo'), session('online', 'account', 'anna', { lobby: 'abc123' })]
    const stats = computeStats(asSavedPlayers(sessions, [player('marf', 'account'), player('bo')]))
    const me = stats.players.find((p) => p.id === 'marf')!
    expect(me).toMatchObject({ sessions: 2, rounds: 2, wins: 2, net: 24 })
    expect(stats.players.map((p) => p.id).sort()).toEqual(['anna', 'bo', 'marf'])
  })

  it('leaves sessions without a linked player as they are', () => {
    const table = session('table', 'marf', 'bo')
    expect(asSavedPlayers([table], [player('marf', 'account'), player('bo')])[0]).toBe(table)
  })

  it('never merges two people at the same table', () => {
    const both = session('odd', 'marf', 'account')
    expect(asSavedPlayers([both], [player('marf', 'account')])[0]).toBe(both)
  })
})

describe('matchesSearch', () => {
  const texts = ['Weekend in Berlin', 'Åsa', 'Bo', '26 Dec 2026']
  it('finds every word in any of the texts, whatever the case', () => {
    expect(matchesSearch('berlin', texts)).toBe(true)
    expect(matchesSearch(' BO  weekend ', texts)).toBe(true)
    expect(matchesSearch('åsa dec', texts)).toBe(true)
    expect(matchesSearch('berlin anna', texts)).toBe(false)
    expect(matchesSearch('', texts)).toBe(true)
  })
})

describe('changing the number of decks between rounds', () => {
  const seats = ['a', 'b', 'c', 'd']
  const after = (config: Partial<Session['config']>, more: Partial<Session> = {}): Session => ({
    id: 's',
    name: '',
    createdAt: 1,
    shared: false,
    config: { ...DEFAULT_CONFIG, ...config },
    players: seats.map((id) => ({ id, name: id })),
    seats,
    // Ended on a 10-offel, which takes several decks.
    rounds: [{ id: 'r', at: 1, seats, cardsDealt: 40, finish: 10, scores: { a: 20, b: 135, c: 90, d: 100 }, winnerId: 'a', loserId: 'b', formula: '', amount: 1 }],
    ...more,
  })

  it('caps the next deal at what the decks allow, whatever the rule', () => {
    const rules = [{ mode: 'loserScore' }, { mode: 'difference' }, { mode: 'fixed', fixed: 60 }] as const
    for (const rule of rules) {
      expect(currentDeal(after({ decks: 5, dealRule: { ...rule, capBelowMax: 0 } }))).toBe(rule.mode === 'fixed' ? 60 : 65)
      expect(currentDeal(after({ decks: 2, dealRule: { ...rule, capBelowMax: 0 } }))).toBe(26)
      expect(currentDeal(after({ decks: 1, dealRule: { ...rule, capBelowMax: 0 } }))).toBe(13)
      expect(currentDeal(after({ decks: 1, dealRule: { ...rule, capBelowMax: 1 } }))).toBe(12)
    }
  })

  it('caps a deal that was set by hand too', () => {
    expect(currentDeal(after({ decks: 5 }, { dealOverride: 50 }))).toBe(50)
    expect(currentDeal(after({ decks: 1 }, { dealOverride: 50 }))).toBe(13)
  })
})
