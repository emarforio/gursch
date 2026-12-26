import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../types'
import { renamed } from './claim'
import { applyOp, EMOJIS, newLobby } from './lobby'
import type { LobbyOp } from './lobby'

describe('renamed', () => {
  it('replaces an id as a value and as a key, and nothing else', () => {
    const before = { seats: ['guest', 'bo'], scores: { guest: 3, bo: 9 }, name: 'guest of honour', open: null, rounds: [{ winnerId: 'guest' }] }
    expect(renamed(before, 'guest', 'account')).toEqual({
      seats: ['account', 'bo'],
      scores: { account: 3, bo: 9 },
      name: 'guest of honour',
      open: null,
      rounds: [{ winnerId: 'account' }],
    })
    expect(before.seats[0]).toBe('guest')
  })

  it('lets the account play on in the middle of a game', () => {
    let lobby = newLobby('abc', 'host', { name: 'Host', emoji: EMOJIS[0] }, { ...DEFAULT_CONFIG, startCards: 1 }, 1)
    let state: ReturnType<typeof applyOp>['state'] = null
    const run = (uid: string, op: LobbyOp) => {
      const change = applyOp(lobby, state, op, { uid, now: 2, random: () => 0.4, newId: () => 'id' })
      lobby = change.lobby
      state = change.state
    }
    run('guest', { op: 'join', name: 'Tax Fraud', emoji: EMOJIS[1] })
    run('host', { op: 'start', sessionName: 'Today' })
    run('guest', { op: 'act', action: { type: 'ready' } })

    lobby = renamed(lobby, 'guest', 'account')
    state = renamed(state, 'guest', 'account')
    expect(JSON.stringify({ lobby, state })).not.toContain('"guest"')
    expect(() => run('guest', { op: 'act', action: { type: 'ready' } })).toThrow()

    // The guest was ready already, so the host is the last one.
    run('host', { op: 'act', action: { type: 'ready' } })
    expect(lobby.game!.phase).toBe('over')
    expect(Object.keys(lobby.session!.rounds[0]!.scores).sort()).toEqual(['account', 'host'])
  })
})
