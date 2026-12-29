import { DECK_SIZE, decksOf, MAX_DEAL, MAX_DECKS, maxDeal } from '../deal'
import { validateFormula } from '../formula'
import { roundAmount } from '../ledger'
import { needsLastTrickLeader, resolveRound } from '../scoring'
import { currentDeal, MAX_GAME_NAME } from '../session'
import type { Round, Session, SessionConfig } from '../types'
import type { Card } from './cards'
import { apply, GameError, newRound, publicView } from './engine'
import type { Action, GameProblem, GameState, PublicGame } from './engine'

/**
 * A lobby for an online game, and everything that can be done in one. The
 * server function runs these operations; they are pure so they can be tested
 * without Firebase. Nobody's device holds the deck or the other hands.
 *
 * Firestore layout (written only by the server function):
 *   lobbies/{code}               Lobby: the public table, readable by anyone with the code
 *   lobbies/{code}/hands/{uid}   HandDoc: one player's cards, readable only by that player
 *   lobbies/{code}/secret/game   Secret: the full game with the deck, never read by a device
 */

export type LobbyStatus = 'open' | 'playing' | 'closed'

export type Member = {
  name: string
  /** The player's avatar, one of EMOJIS. */
  emoji: string
  joinedAt: number
}

export type Lobby = {
  id: string
  /** What the host calls the game, or empty. The session gets it when the game starts. */
  name: string
  hostUid: string
  status: LobbyStatus
  createdAt: number
  /** The deal and money settings the host has chosen. Changed during the game, they apply from the next round. */
  config: SessionConfig
  /** Everyone who has joined, by uid. */
  members: Record<string, Member>
  /** Member ids clockwise. Arranged by the host before the game starts. */
  seats: string[]
  /** The scores so far. Set when the game starts. */
  session: Session | null
  /** Number of the round being played, from 1. */
  round: number
  game: PublicGame | null
}

export type HandDoc = {
  cards: Card[]
  /** The cards got in the latest trade, marked in the hand. */
  fresh: Card[]
}

export type Secret = { state: GameState | null }

/** Most players at one table. Ten players still get five cards each. */
export const MAX_ONLINE = 10
/** Most characters in a player's name, online and at a table. Seats, tables and lists wrap a long name over two lines. */
export const MAX_NAME = 24
const MAX_FORMULA = 200

/** The avatars to choose from. A fixed list, so the server can check what it is sent. */
export const EMOJIS = [
  '🦊', '🐻', '🐼', '🐸', '🐙', '🦉', '🐢', '🦄',
  '🐳', '🦁', '🐷', '🐔', '🦆', '🐝', '🦀', '🐌',
  '🍄', '🌵', '🌻', '🍋', '🍒', '🥨', '🍺', '🎩',
  '👻', '🤖', '👽', '🎃', '⚓', '🚀', '🎸', '🎲',
] as const

export type LobbyOp =
  | { op: 'join'; name: string; emoji: string }
  | { op: 'leave'; uid: string }
  | { op: 'seats'; seats: string[] }
  | { op: 'config'; config: SessionConfig }
  | { op: 'rename'; name: string }
  | { op: 'start' }
  | { op: 'act'; action: Action }
  | { op: 'next'; round: number }
  | { op: 'end' }

export type LobbyProblem = GameProblem | 'missing' | 'notHost' | 'notMember' | 'full' | 'started' | 'closed' | 'needTwo' | 'badRequest'

export class LobbyError extends Error {
  constructor(readonly problem: LobbyProblem) {
    super(problem)
  }
}

export type Context = {
  /** Who is asking. */
  uid: string
  now: number
  random: () => number
  newId: () => string
}

/** A lobby after an operation, and the hands that changed. `changed` is false when there is nothing to write. */
export type Change = { lobby: Lobby; state: GameState | null; hands: Record<string, HandDoc>; changed: boolean }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isInt = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max
const isCards = (v: unknown): v is Card[] => Array.isArray(v) && v.length <= MAX_DEAL && v.every((c) => isInt(c, 0, DECK_SIZE * MAX_DECKS - 1))

export function cleanName(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const name = v.trim()
  return name.length > 0 && [...name].length <= MAX_NAME ? name : null
}

/** The optional name of a game: trimmed text, possibly empty, or null when it cannot be used. */
export function cleanGameName(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const name = v.trim()
  return name.length <= MAX_GAME_NAME ? name : null
}

export const isEmoji = (v: unknown): v is string => (EMOJIS as readonly unknown[]).includes(v)

export function isConfig(v: unknown): v is SessionConfig {
  if (!isObject(v) || !isObject(v.dealRule)) return false
  const rule = v.dealRule
  return (
    // Left out by an app from before there could be several.
    (v.decks === undefined || isInt(v.decks, 1, MAX_DECKS)) &&
    isInt(v.startCards, 1, MAX_DEAL) &&
    (rule.mode === 'fixed' || rule.mode === 'loserScore' || rule.mode === 'difference') &&
    (rule.fixed === undefined || isInt(rule.fixed, 1, MAX_DEAL)) &&
    isInt(rule.capBelowMax, 0, 1) &&
    typeof v.formula === 'string' &&
    v.formula.length <= MAX_FORMULA &&
    validateFormula(v.formula) === null
  )
}

export function isAction(v: unknown): v is Action {
  if (!isObject(v)) return false
  switch (v.type) {
    case 'throw':
    case 'ready':
    case 'unready':
    case 'veto':
      return true
    case 'propose':
      return isInt(v.count, 0, MAX_DEAL)
    case 'chooseTrade':
    case 'discard':
    case 'play':
      return isCards(v.cards)
    case 'vote':
      return typeof v.accept === 'boolean'
    case 'take':
      return isCards(v.take) && isCards(v.discard)
    default:
      return false
  }
}

/** The operation in a request from a device, or null when it is not a well-formed one. */
export function parseOp(v: unknown): LobbyOp | null {
  if (!isObject(v)) return null
  switch (v.op) {
    case 'join':
      return cleanName(v.name) && isEmoji(v.emoji) ? { op: 'join', name: cleanName(v.name)!, emoji: v.emoji } : null
    case 'leave':
      return typeof v.uid === 'string' ? { op: 'leave', uid: v.uid } : null
    case 'seats':
      return Array.isArray(v.seats) && v.seats.every((s) => typeof s === 'string') ? { op: 'seats', seats: v.seats as string[] } : null
    case 'config':
      return isConfig(v.config) ? { op: 'config', config: v.config } : null
    case 'start':
      return { op: 'start' }
    case 'rename': {
      const name = cleanGameName(v.name)
      return name === null ? null : { op: 'rename', name }
    }
    case 'act':
      return isAction(v.action) ? { op: 'act', action: v.action } : null
    case 'next':
      return isInt(v.round, 1, 100_000) ? { op: 'next', round: v.round } : null
    case 'end':
      return { op: 'end' }
    default:
      return null
  }
}

export function newLobby(id: string, hostUid: string, host: Pick<Member, 'name' | 'emoji'>, config: SessionConfig, now: number, name = ''): Lobby {
  return {
    id,
    name,
    hostUid,
    status: 'open',
    createdAt: now,
    config,
    members: { [hostUid]: { ...host, joinedAt: now } },
    seats: [hostUid],
    session: null,
    round: 0,
    game: null,
  }
}

/** Whether the settings that can change during a game are the same. The start cards only matter for the first deal. */
export function sameRules(a: SessionConfig, b: SessionConfig): boolean {
  return (
    decksOf(a) === decksOf(b) &&
    a.formula === b.formula &&
    a.dealRule.mode === b.dealRule.mode &&
    a.dealRule.fixed === b.dealRule.fixed &&
    a.dealRule.capBelowMax === b.dealRule.capBelowMax
  )
}

/** The session with the lobby's current settings, for the rounds to come. */
function withRules(session: Session, config: SessionConfig): Session {
  return sameRules(session.config, config) ? session : { ...session, config: { ...config, startCards: session.config.startCards } }
}

/** The game as it is saved in the history of everyone at the table when it starts. */
export function historyRecord(lobby: Lobby, session: Session): Session {
  return { ...session, ownerUid: lobby.hostUid, participants: [...session.seats], lobby: lobby.id }
}

/** What changes in the history during the game. The rest, such as its name and whether it is shared, belongs to the host. */
export function historyUpdate(session: Session): Partial<Session> {
  return { rounds: session.rounds, config: session.config, ...(session.endedAt === undefined ? {} : { endedAt: session.endedAt }) }
}

/** The hands whose cards or new cards differ between two states of the game. */
function changedHands(before: GameState | null, after: GameState | null): Record<string, HandDoc> {
  const out: Record<string, HandDoc> = {}
  if (!after) return out
  for (const uid of after.seats) {
    const hand: HandDoc = { cards: after.hands[uid] ?? [], fresh: after.fresh[uid] ?? [] }
    const was = before && before.seats.includes(uid) ? { cards: before.hands[uid] ?? [], fresh: before.fresh[uid] ?? [] } : null
    if (JSON.stringify(hand) !== JSON.stringify(was)) out[uid] = hand
  }
  return out
}

/** The round just finished, as a scorekeeper round. */
function recordRound(session: Session, state: GameState, ctx: Context): Round {
  const { scores, finish, lastTrickLeaderId } = state.result!
  const seats = state.seats
  const outcome = resolveRound(seats, scores, lastTrickLeaderId)!
  let amount = 0
  try {
    amount = roundAmount(session.config.formula, seats, scores, outcome.winnerId, outcome.loserId)
  } catch {
    // A formula that fails for these scores counts as nothing owed.
  }
  return {
    id: ctx.newId(),
    at: ctx.now,
    seats,
    cardsDealt: state.cardsDealt,
    finish,
    scores,
    ...(needsLastTrickLeader(seats, scores) ? { lastTrickLeaderId } : {}),
    ...outcome,
    formula: session.config.formula,
    amount: Number.isFinite(amount) ? amount : 0,
  }
}

/**
 * Carries out one operation. Throws LobbyError when it is not allowed.
 * Never changes the lobby or state it is given.
 */
export function applyOp(lobby: Lobby, state: GameState | null, op: LobbyOp, ctx: Context): Change {
  const { uid } = ctx
  const isHost = uid === lobby.hostUid
  const fail = (problem: LobbyProblem): never => {
    throw new LobbyError(problem)
  }
  const needHost = () => (isHost ? undefined : fail('notHost'))
  const needOpen = () => (lobby.status === 'open' ? undefined : fail('started'))
  const done = (next: Lobby, nextState: GameState | null = state): Change => ({
    lobby: next,
    state: nextState,
    hands: changedHands(state, nextState),
    changed: true,
  })
  const unchanged: Change = { lobby, state, hands: {}, changed: false }

  if (lobby.status === 'closed') fail('closed')

  switch (op.op) {
    case 'join': {
      const member = lobby.members[uid]
      if (member) return done({ ...lobby, members: { ...lobby.members, [uid]: { ...member, name: op.name, emoji: op.emoji } } })
      needOpen()
      if (lobby.seats.length >= MAX_ONLINE) fail('full')
      return done({
        ...lobby,
        members: { ...lobby.members, [uid]: { name: op.name, emoji: op.emoji, joinedAt: ctx.now } },
        seats: [...lobby.seats, uid],
      })
    }

    case 'leave': {
      // Players leave themselves; the host can remove others but not leave their own lobby.
      if (op.uid === uid ? isHost : !isHost) fail(isHost ? 'badRequest' : 'notHost')
      needOpen()
      if (!lobby.members[op.uid]) return unchanged
      const { [op.uid]: _gone, ...members } = lobby.members
      return done({ ...lobby, members, seats: lobby.seats.filter((id) => id !== op.uid) })
    }

    case 'seats': {
      needHost()
      needOpen()
      const same = op.seats.length === lobby.seats.length && new Set(op.seats).size === op.seats.length && op.seats.every((id) => lobby.seats.includes(id))
      if (!same) fail('badRequest')
      return done({ ...lobby, seats: [...op.seats] })
    }

    case 'config': {
      needHost()
      // A round being played keeps the settings it started with. Once it is over they count for the next one.
      const session = lobby.session && state?.phase === 'over' ? withRules(lobby.session, op.config) : lobby.session
      return done({ ...lobby, config: op.config, session })
    }

    case 'rename': {
      // Once the game has started its name is that of the session, which the host changes in the history.
      needHost()
      needOpen()
      return done({ ...lobby, name: op.name })
    }

    case 'start': {
      needHost()
      needOpen()
      const seats = lobby.seats.filter((id) => lobby.members[id])
      if (seats.length < 2) fail('needTwo')
      const session: Session = {
        id: ctx.newId(),
        name: lobby.name ?? '',
        createdAt: ctx.now,
        shared: false,
        config: { ...lobby.config, startCards: Math.min(lobby.config.startCards, maxDeal(seats.length, decksOf(lobby.config))) },
        players: seats.map((id) => ({ id, name: lobby.members[id]!.name })),
        seats,
        rounds: [],
      }
      const next = newRound(seats, currentDeal(session), ctx.random, decksOf(session.config))
      return done({ ...lobby, status: 'playing', seats, session, round: 1, game: publicView(next) }, next)
    }

    case 'act': {
      if (lobby.status !== 'playing' || !state || !lobby.session) fail('wrongPhase')
      let next: GameState
      try {
        next = apply(state!, uid, op.action, ctx.random)
      } catch (e) {
        if (e instanceof GameError) fail(e.problem)
        throw e
      }
      let session = lobby.session!
      if (next!.result && session.rounds.length < lobby.round) {
        session = { ...session, rounds: [...session.rounds, recordRound(session, next!, ctx)] }
      }
      return done({ ...lobby, session, game: publicView(next!) }, next!)
    }

    case 'next': {
      if (!lobby.seats.includes(uid)) fail('notMember')
      // Several players may press it at once: only the first deals.
      if (lobby.status !== 'playing' || op.round !== lobby.round || state?.phase !== 'over' || !lobby.session) return unchanged
      const session = withRules(lobby.session, lobby.config)
      const next = newRound(session.seats, currentDeal(session), ctx.random, decksOf(session.config))
      return done({ ...lobby, session, round: lobby.round + 1, game: publicView(next) }, next)
    }

    case 'end': {
      needHost()
      const session = lobby.session && { ...lobby.session, endedAt: ctx.now }
      return { lobby: { ...lobby, status: 'closed', session, game: null }, state: null, hands: {}, changed: true }
    }
  }
}
