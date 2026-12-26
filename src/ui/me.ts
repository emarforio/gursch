import type { User } from '../data/firebase'
import type { Settings } from '../data/repository'
import { newId } from '../data/store'
import type { Player } from '../domain/types'
import { MAX_NAME } from '../domain/game/lobby'

/** The name others know the user by: the one set in Settings, or else the first name of the Google account. */
export function displayName(user: User, settings: Settings): string {
  return settings.displayName ?? [...(user.name.trim().split(/[\s@]/)[0] ?? '')].slice(0, MAX_NAME).join('')
}

/** A new saved player for the user, linked to their account. */
export function newMe(user: User, settings: Settings): Player {
  return { id: newId(), name: displayName(user, settings) || '?', guest: false, createdAt: Date.now(), uid: user.uid }
}
