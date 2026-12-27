import type { Session } from '../types'
import type { Lobby } from './lobby'

/** Finding the way back to every game a player is in, when they play several at once. */

/**
 * The codes of the lobbies this player may still be in: the ones this device
 * has been in, last opened first, and then the games in their history that
 * have not ended, newest first, which may have been played on another device.
 */
export function ongoingCodes(saved: string[], sessions: Session[], uid: string | null): string[] {
  const played = sessions
    .filter((s) => s.lobby !== undefined && s.endedAt === undefined && uid !== null && s.participants?.includes(uid))
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((s) => s.lobby!)
  return [...new Set([...saved, ...played])]
}

/** Whether a player is in a lobby that is waiting or being played. */
export const isIn = (lobby: Lobby, uid: string): boolean => lobby.status !== 'closed' && lobby.members[uid] !== undefined

/** The codes of hidden games after hiding or showing one. Those of games that are over are dropped, so the list does not grow. */
export function hiddenAfter(hidden: string[], code: string, hide: boolean, ongoing: string[]): string[] {
  const rest = hidden.filter((c) => c !== code && ongoing.includes(c))
  return hide ? [...rest, code] : rest
}
