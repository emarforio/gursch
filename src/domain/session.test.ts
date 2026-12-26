import { describe, expect, it } from 'vitest'
import { asSavedPlayers, matchesSearch } from './session'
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
