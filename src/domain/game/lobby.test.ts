import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../types'
import { sortCards } from './cards'
import type { Action, GameState } from './engine'
import { applyOp, EMOJIS, LobbyError, newLobby, parseOp } from './lobby'
import type { HandDoc, Lobby, LobbyOp } from './lobby'
import { cardsToPlay } from './trick'

function seeded(seed: number): () => number {
  let x = seed
  return () => {
    x = (x * 1664525 + 1013904223) % 4294967296
    return x / 4294967296
  }
}

/** A stand-in for the server: the lobby, the secret game and the hand documents. */
function table() {
  let ids = 0
  const random = seeded(7)
  const db = {
    lobby: newLobby('abc', 'host', { name: 'Hanna', emoji: EMOJIS[0] }, DEFAULT_CONFIG, 1),
    state: null as GameState | null,
    hands: {} as Record<string, HandDoc>,
  }
  function run(uid: string, op: LobbyOp) {
    const change = applyOp(db.lobby, db.state, op, { uid, now: 2, random, newId: () => `id${++ids}` })
    if (!change.changed) return change
    db.lobby = change.lobby
    db.state = change.state
    Object.assign(db.hands, change.hands)
    // Every write is plain data, as Firestore stores it.
    expect(JSON.parse(JSON.stringify(change.lobby))).toEqual(change.lobby)
    return change
  }
  const problem = (uid: string, op: LobbyOp) => {
    try {
      run(uid, op)
    } catch (e) {
      if (e instanceof LobbyError) return e.problem
      throw e
    }
    return null
  }
  return { db, run, problem }
}

describe('a lobby', () => {
  it('lets players join, and only the host arrange it', () => {
    const { db, run, problem } = table()
    run('bo', { op: 'join', name: 'Bo', emoji: EMOJIS[1] })
    run('cy', { op: 'join', name: 'Cy', emoji: EMOJIS[2] })
    expect(db.lobby.seats).toEqual(['host', 'bo', 'cy'])
    expect(problem('bo', { op: 'seats', seats: ['bo', 'host', 'cy'] })).toBe('notHost')
    expect(problem('host', { op: 'seats', seats: ['bo', 'host'] })).toBe('badRequest')
    run('host', { op: 'seats', seats: ['cy', 'host', 'bo'] })
    expect(db.lobby.seats).toEqual(['cy', 'host', 'bo'])

    // Joining again changes the name and the avatar.
    run('bo', { op: 'join', name: 'Bosse', emoji: EMOJIS[3] })
    expect(db.lobby.members.bo).toMatchObject({ name: 'Bosse', emoji: EMOJIS[3] })
    expect(db.lobby.seats).toHaveLength(3)

    expect(problem('bo', { op: 'leave', uid: 'cy' })).toBe('notHost')
    expect(problem('host', { op: 'leave', uid: 'host' })).toBe('badRequest')
    run('host', { op: 'leave', uid: 'cy' })
    run('bo', { op: 'leave', uid: 'bo' })
    expect(db.lobby.seats).toEqual(['host'])
    expect(Object.keys(db.lobby.members)).toEqual(['host'])
    expect(problem('host', { op: 'start', sessionName: 'Today' })).toBe('needTwo')
  })

  it('deals on the server, plays a round through and records it', () => {
    const { db, run, problem } = table()
    run('bo', { op: 'join', name: 'Bo', emoji: EMOJIS[1] })
    expect(problem('bo', { op: 'start', sessionName: 'Today' })).toBe('notHost')
    run('host', { op: 'start', sessionName: 'Today' })

    expect(db.lobby.status).toBe('playing')
    expect(db.lobby.round).toBe(1)
    expect(db.hands.host!.cards).toHaveLength(6)
    expect(db.hands.bo!.cards).toHaveLength(6)
    expect(JSON.stringify(db.lobby)).not.toContain('"hands"')
    expect(JSON.stringify(db.lobby)).not.toContain('"deck"')
    expect(problem('cy', { op: 'join', name: 'Cy', emoji: EMOJIS[2] })).toBe('started')
    expect(problem('bo', { op: 'act', action: { type: 'play', cards: [db.hands.bo!.cards[0]!] } })).toBe('wrongPhase')

    const game = () => db.lobby.game!
    const act = (uid: string, action: Action) => run(uid, { op: 'act', action })
    act(game().leaderId, { type: 'chooseTrade', cards: [] })
    act('host', { type: 'ready' })
    // Only the hands that changed are written.
    expect(act('bo', { type: 'ready' }).hands).toEqual({})
    for (let i = 0; game().phase === 'play'; i++) {
      expect(i).toBeLessThan(50)
      const turn = game().trick!.turnId!
      const n = Math.max(1, cardsToPlay(game().trick!, turn))
      act(turn, { type: 'play', cards: sortCards(db.hands[turn]!.cards).slice(0, n) })
    }

    expect(game().phase).toBe('over')
    const session = db.lobby.session!
    expect(session.rounds).toHaveLength(1)
    expect(session.players.map((p) => p.name)).toEqual(['Hanna', 'Bo'])
    const round = session.rounds[0]!
    expect(round.amount).toBe((round.scores[round.loserId]! - round.scores[round.winnerId]!) * 2)

    // A late move does not record the round twice.
    expect(problem('bo', { op: 'act', action: { type: 'ready' } })).toBe('wrongPhase')
    expect(db.lobby.session!.rounds).toHaveLength(1)

    // Anyone at the table can deal the next round, but two presses deal it once.
    run('bo', { op: 'next', round: 1 })
    expect(run('host', { op: 'next', round: 1 }).changed).toBe(false)
    expect(db.lobby.round).toBe(2)
    expect(game().phase).not.toBe('over')

    expect(problem('bo', { op: 'end' })).toBe('notHost')
    run('host', { op: 'end' })
    expect(db.lobby.status).toBe('closed')
    expect(db.lobby.session!.endedAt).toBe(2)
    expect(problem('host', { op: 'end' })).toBe('closed')
  })

  it('refuses a full table', () => {
    const { run, problem } = table()
    for (let i = 1; i < 10; i++) run(`p${i}`, { op: 'join', name: `P${i}`, emoji: EMOJIS[i]! })
    expect(problem('late', { op: 'join', name: 'Late', emoji: EMOJIS[0] })).toBe('full')
  })
})

describe('requests from devices', () => {
  it('accepts only well-formed operations', () => {
    expect(parseOp({ op: 'join', name: ' Bo ', emoji: EMOJIS[0] })).toEqual({ op: 'join', name: 'Bo', emoji: EMOJIS[0] })
    expect(parseOp({ op: 'join', name: '', emoji: EMOJIS[0] })).toBeNull()
    expect(parseOp({ op: 'join', name: 'A name far too long', emoji: EMOJIS[0] })).toBeNull()
    expect(parseOp({ op: 'join', name: 'Bo', emoji: 'x' })).toBeNull()
    expect(parseOp({ op: 'act', action: { type: 'play', cards: [3, 60] } })).toBeNull()
    expect(parseOp({ op: 'act', action: { type: 'play', cards: [3, 4] } })).not.toBeNull()
    expect(parseOp({ op: 'act', action: { type: 'cheat' } })).toBeNull()
    expect(parseOp({ op: 'act', action: { type: 'veto' } })).toEqual({ op: 'act', action: { type: 'veto' } })
    expect(parseOp({ op: 'config', config: { ...DEFAULT_CONFIG, formula: 'max_score +' } })).toBeNull()
    expect(parseOp({ op: 'config', config: DEFAULT_CONFIG })).not.toBeNull()
    expect(parseOp({ op: 'seats', seats: [1] })).toBeNull()
    expect(parseOp('end')).toBeNull()
  })

  it('never puts the deck or the hands in the lobby', () => {
    const lobby: Lobby = newLobby('abc', 'host', { name: 'H', emoji: EMOJIS[0] }, DEFAULT_CONFIG, 0)
    const withBo = applyOp(lobby, null, { op: 'join', name: 'Bo', emoji: EMOJIS[1] }, { uid: 'bo', now: 0, random: seeded(1), newId: () => 'x' })
    const started = applyOp(withBo.lobby, null, { op: 'start', sessionName: 'S' }, { uid: 'host', now: 0, random: seeded(1), newId: () => 'y' })
    const text = JSON.stringify(started.lobby)
    expect(started.hands.bo!.cards).toHaveLength(6)
    expect(started.lobby.game).not.toHaveProperty('hands')
    expect(text).not.toContain('"fresh"')
    expect(text).not.toContain('"discard"')
  })
})
