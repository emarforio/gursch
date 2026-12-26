import type { Settings } from '../data/repository'
import { newId } from '../data/store'
import type { Player } from '../domain/types'

/** A new saved player for the user, linked to their account, with what they have entered in Settings. */
export function newMe(uid: string, name: string, settings: Settings): Player {
  return { id: newId(), name, guest: false, createdAt: Date.now(), uid, ...(settings.avatar ? { avatar: settings.avatar } : {}) }
}
