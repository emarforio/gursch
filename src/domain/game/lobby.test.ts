import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../types'
import { sortCards } from './cards'
import type { Action, GameState } from './engine'
import { applyOp, EMOJIS, historyRecord, historyUpdate, LobbyError, MAX_NAME, newLobby, parseOp } from './lobby'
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

/** Plays the round being played to its end, without any trades. */
function playRound(db: ReturnType<typeof table>['db'], run: ReturnType<typeof table>['run']) {
  const game = () => db.lobby.game!
  if (game().phase === 'firstTrade') run(game().leaderId, { op: 'act', action: { type: 'chooseTrade', cards: [] } })
  for (const uid of game().seats) run(uid, { op: 'act', action: { type: 'ready' } })
  for (let i = 0; game().phase === 'play'; i++) {
    expect(i).toBeLessThan(50)
    const turn = game().trick!.turnId!
    const n = Math.max(1, cardsToPlay(game().trick!, turn))
    run(turn, { op: 'act', action: { type: 'play', cards: sortCards(db.hands[turn]!.cards).slice(0, n) } })
  }
  expect(game().phase).toBe('over')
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
    expect(problem('host', { op: 'start' })).toBe('needTwo')
  })

  it('lets the host close it before the game starts', () => {
    const { db, run, problem } = table()
    run('bo', { op: 'join', name: 'Bo', emoji: EMOJIS[1] })
    expect(problem('bo', { op: 'end' })).toBe('notHost')
    run('host', { op: 'end' })
    expect(db.lobby.status).toBe('closed')
    expect(db.lobby.session).toBeNull()
  })

  it('deals on the server, plays a round through and records it', () => {
    const { db, run, problem } = table()
    run('bo', { op: 'join', name: 'Bo', emoji: EMOJIS[1] })
    expect(problem('bo', { op: 'start' })).toBe('notHost')
    run('host', { op: 'start' })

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

  it('lets the host change the settings for the rounds to come', () => {
    const { db, run, problem } = table()
    const square = { ...DEFAULT_CONFIG, formula: 'max_score^2' }
    const fixed = { ...square, startCards: 9, dealRule: { mode: 'fixed' as const, fixed: 3, capBelowMax: 1 } }
    run('bo', { op: 'join', name: 'Bo', emoji: EMOJIS[1] })
    run('host', { op: 'start' })
    expect(problem('bo', { op: 'config', config: square })).toBe('notHost')

    // Changed while a round is being played: that round is settled with the settings it started with.
    run('host', { op: 'config', config: square })
    expect(db.lobby.session!.config.formula).toBe(DEFAULT_CONFIG.formula)
    playRound(db, run)
    expect(db.lobby.session!.rounds[0]!.formula).toBe(DEFAULT_CONFIG.formula)

    // Changed between rounds: it counts straight away, but the start cards stay as they were.
    run('host', { op: 'config', config: fixed })
    expect(db.lobby.session!.config).toEqual({ ...fixed, startCards: DEFAULT_CONFIG.startCards })
    run('bo', { op: 'next', round: 1 })
    expect(db.lobby.game!.cardsDealt).toBe(3)

    // A change made during the round is picked up by the next one.
    run('host', { op: 'config', config: DEFAULT_CONFIG })
    playRound(db, run)
    expect(db.lobby.session!.rounds[1]!.formula).toBe('max_score^2')
    run('bo', { op: 'next', round: 2 })
    expect(db.lobby.session!.config.formula).toBe(DEFAULT_CONFIG.formula)
  })

  it('is played with as many decks as the host chooses, from the next round', () => {
    const { db, run } = table()
    const cards = () => db.lobby.game!.cardsLeft + Object.values(db.lobby.game!.handSizes).reduce((a, b) => a + b, 0)
    run('bo', { op: 'join', name: 'Bo', emoji: EMOJIS[1] })
    run('host', { op: 'config', config: { ...DEFAULT_CONFIG, decks: 3 } })
    run('host', { op: 'start' })
    expect(cards()).toBe(156)
    run('host', { op: 'config', config: DEFAULT_CONFIG })
    expect(db.lobby.session!.config.decks).toBe(3)
    playRound(db, run)
    run('bo', { op: 'next', round: 1 })
    expect(cards()).toBe(52)
  })

  it('deals no more than the decks allow when their number goes down after a high finish', () => {
    const { db, run } = table()
    const many = { ...DEFAULT_CONFIG, decks: 5, dealRule: { mode: 'loserScore' as const, capBelowMax: 0 } }
    run('bo', { op: 'join', name: 'Bo', emoji: EMOJIS[1] })
    run('host', { op: 'config', config: many })
    run('host', { op: 'start' })
    playRound(db, run)
    // As if the round had ended on a 10-offel.
    const session = db.lobby.session!
    const last = session.rounds[0]!
    db.lobby = { ...db.lobby, session: { ...session, rounds: [{ ...last, finish: 10, scores: { ...last.scores, [last.winnerId]: 20, [last.loserId]: 135 } }] } }
    run('host', { op: 'config', config: { ...many, decks: 1 } })
    run('bo', { op: 'next', round: 1 })
    expect(db.lobby.game!.cardsDealt).toBe(26)
    expect(db.lobby.game!.cardsLeft).toBe(0)
  })

  it('takes one to five decks, and settings from before there was a choice', () => {
    const { decks: _decks, ...old } = DEFAULT_CONFIG
    const config = (decks: unknown) => parseOp({ op: 'config', config: { ...old, decks } })
    expect(parseOp({ op: 'config', config: old })).not.toBeNull()
    expect(config(5)).not.toBeNull()
    for (const bad of [0, 6, 1.5, '2', null]) expect(config(bad)).toBeNull()
    // Two players with five decks can get 130 cards each.
    expect(parseOp({ op: 'config', config: { ...DEFAULT_CONFIG, decks: 5, startCards: 130 } })).not.toBeNull()
    expect(parseOp({ op: 'config', config: { ...DEFAULT_CONFIG, decks: 5, startCards: 131 } })).toBeNull()
  })

  it('can be named by the host until it starts, and passes the name on', () => {
    const { db, run, problem } = table()
    run('bo', { op: 'join', name: 'Bo', emoji: EMOJIS[1] })
    expect(problem('bo', { op: 'rename', name: 'Mine' })).toBe('notHost')
    run('host', { op: 'rename', name: 'Weekend in Berlin' })
    run('host', { op: 'start' })
    expect(db.lobby.session!.name).toBe('Weekend in Berlin')
    expect(problem('host', { op: 'rename', name: 'Too late' })).toBe('started')
    // The host may rename it in the history meanwhile, so an update leaves the name alone.
    expect(historyUpdate(db.lobby.session!)).not.toHaveProperty('name')
  })

  it('keeps the game in the history of everyone who was seated', () => {
    const { db, run } = table()
    run('bo', { op: 'join', name: 'Bo', emoji: EMOJIS[1] })
    run('cy', { op: 'join', name: 'Cy', emoji: EMOJIS[2] })
    run('cy', { op: 'leave', uid: 'cy' })
    run('host', { op: 'start' })
    expect(historyRecord(db.lobby, db.lobby.session!)).toMatchObject({ ownerUid: 'host', participants: ['host', 'bo'], lobby: 'abc', shared: false })

    playRound(db, run)
    expect(historyUpdate(db.lobby.session!).rounds).toHaveLength(1)
    // Sharing is the host's choice, so an update never touches it.
    expect(historyUpdate(db.lobby.session!)).not.toHaveProperty('shared')
    expect(historyUpdate(db.lobby.session!)).not.toHaveProperty('endedAt')
    run('host', { op: 'end' })
    expect(historyUpdate(db.lobby.session!).endedAt).toBe(2)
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
    expect(parseOp({ op: 'join', name: 'x'.repeat(MAX_NAME + 1), emoji: EMOJIS[0] })).toBeNull()
    expect(parseOp({ op: 'join', name: 'Quiztopher Columbus', emoji: EMOJIS[0] })).not.toBeNull()
    expect(parseOp({ op: 'join', name: 'Bo', emoji: 'x' })).toBeNull()
    expect(parseOp({ op: 'act', action: { type: 'play', cards: [3, 260] } })).toBeNull()
    expect(parseOp({ op: 'act', action: { type: 'play', cards: [3, 4] } })).not.toBeNull()
    expect(parseOp({ op: 'act', action: { type: 'cheat' } })).toBeNull()
    expect(parseOp({ op: 'act', action: { type: 'unready' } })).toEqual({ op: 'act', action: { type: 'unready' } })
    expect(parseOp({ op: 'act', action: { type: 'veto' } })).toEqual({ op: 'act', action: { type: 'veto' } })
    expect(parseOp({ op: 'config', config: { ...DEFAULT_CONFIG, formula: 'max_score +' } })).toBeNull()
    expect(parseOp({ op: 'config', config: DEFAULT_CONFIG })).not.toBeNull()
    expect(parseOp({ op: 'seats', seats: [1] })).toBeNull()
    expect(parseOp({ op: 'rename', name: ' Berlin ' })).toEqual({ op: 'rename', name: 'Berlin' })
    expect(parseOp({ op: 'rename', name: '' })).toEqual({ op: 'rename', name: '' })
    expect(parseOp({ op: 'rename', name: 'x'.repeat(41) })).toBeNull()
    expect(parseOp('end')).toBeNull()
  })

  it('never puts the deck or the hands in the lobby', () => {
    const lobby: Lobby = newLobby('abc', 'host', { name: 'H', emoji: EMOJIS[0] }, DEFAULT_CONFIG, 0)
    const withBo = applyOp(lobby, null, { op: 'join', name: 'Bo', emoji: EMOJIS[1] }, { uid: 'bo', now: 0, random: seeded(1), newId: () => 'x' })
    const started = applyOp(withBo.lobby, null, { op: 'start' }, { uid: 'host', now: 0, random: seeded(1), newId: () => 'y' })
    const text = JSON.stringify(started.lobby)
    expect(started.hands.bo!.cards).toHaveLength(6)
    expect(started.lobby.game).not.toHaveProperty('hands')
    expect(text).not.toContain('"fresh"')
    expect(text).not.toContain('"discard"')
  })
})
