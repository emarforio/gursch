import { decksOf, firstDeal, maxDeal, nextDeal } from './deal'
import { balances } from './ledger'
import type { Player, Session } from './types'

/** Longest name of a game. */
export const MAX_GAME_NAME = 40

/** Whether every word of the query is somewhere in the texts, whatever the case. An empty query matches everything. */
export function matchesSearch(query: string, texts: string[]): boolean {
  const all = texts.join('\n').toLocaleLowerCase()
  return query.toLocaleLowerCase().split(/\s+/).every((word) => all.includes(word))
}

/** Number of cards the deal rule suggests for the next round. */
export function suggestedDeal(session: Session): number {
  const n = session.seats.length
  const decks = decksOf(session.config)
  const last = session.rounds.at(-1)
  if (!last) return firstDeal(session.config.startCards, n, decks)
  return nextDeal(session.config.dealRule, n, decks, last.scores[last.winnerId]!, last.scores[last.loserId]!)
}

/** The suggested deal, or the manual override when one is set. */
export function currentDeal(session: Session): number {
  const cards = session.dealOverride ?? suggestedDeal(session)
  return Math.min(Math.max(cards, 1), maxDeal(session.seats.length, decksOf(session.config)))
}

/** Whether this is the user's own session. One without an owner is saved on the device only. */
export function isOwn(session: Session, uid: string | null): boolean {
  return session.ownerUid === undefined || session.ownerUid === uid
}

/** Whether the user can change the rounds, players and settings: their own session, and not one the server keeps the score of. */
export function isEditable(session: Session, uid: string | null): boolean {
  return isOwn(session, uid) && session.lobby === undefined
}

/** A copy tied to no account or lobby, for a backup or for moving between the device and an account. */
export function detached(session: Session): Session {
  const { ownerUid: _owner, participants: _participants, lobby: _lobby, ...rest } = session
  return { ...rest, shared: false }
}

/**
 * The sessions with everyone who is a saved player under that player's id. In
 * online games players go by their account, so a saved player linked to an
 * account would otherwise count as two people in stats across sessions.
 */
export function asSavedPlayers(sessions: Session[], players: Player[]): Session[] {
  const byAccount = new Map<string, string>()
  const ids = new Map<string, string>()
  for (const p of players) {
    if (p.uid === undefined) continue
    // Should two saved players be the same account, the first one stands for both.
    if (!byAccount.has(p.uid)) byAccount.set(p.uid, p.id)
    ids.set(p.uid, byAccount.get(p.uid)!)
    ids.set(p.id, byAccount.get(p.uid)!)
  }
  const to = (id: string) => ids.get(id) ?? id
  return sessions.map((s) => {
    // Never merge two people who sat at the same table.
    const present = new Set([...s.seats, ...s.players.map((p) => p.id)])
    if (![...present].some((id) => to(id) !== id) || new Set([...present].map(to)).size < present.size) return s
    return {
      ...s,
      seats: s.seats.map(to),
      players: s.players.map((p) => ({ ...p, id: to(p.id) })),
      rounds: s.rounds.map((r) => ({
        ...r,
        seats: r.seats.map(to),
        scores: Object.fromEntries(Object.entries(r.scores).map(([id, score]) => [to(id), score])),
        winnerId: to(r.winnerId),
        loserId: to(r.loserId),
        ...(r.lastTrickLeaderId === undefined ? {} : { lastTrickLeaderId: to(r.lastTrickLeaderId) }),
      })),
    }
  })
}

export type PlayerTotals = {
  rounds: number
  wins: number
  losses: number
  /** Average final card over single-card rounds, or null when there are none. */
  average: number | null
  balance: number
}

export function sessionTotals(session: Session): Record<string, PlayerTotals> {
  const bal = balances(session.rounds, session.players.map((p) => p.id))
  const out: Record<string, PlayerTotals> = {}
  for (const id of Object.keys(bal)) {
    const played = session.rounds.filter((r) => r.seats.includes(id))
    const singles = played.filter((r) => r.finish === 1)
    out[id] = {
      rounds: played.length,
      wins: played.filter((r) => r.winnerId === id).length,
      losses: played.filter((r) => r.loserId === id).length,
      average: singles.length ? singles.reduce((s, r) => s + r.scores[id]!, 0) / singles.length : null,
      balance: bal[id]!,
    }
  }
  return out
}
