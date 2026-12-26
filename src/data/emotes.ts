/**
 * Emotes during an online game. Each player has one document that the next
 * emote overwrites, so there is never a history, and the server function
 * deletes them when the game ends. Imports the Firebase SDK, so like
 * firebase.ts it is only loaded with a dynamic import.
 */
import { collection, doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore'
import type { Emote } from '../domain/game/emotes'
import { db } from './firebase'

export async function sendEmote(code: string, uid: string, emoji: Emote): Promise<void> {
  await setDoc(doc(db, 'lobbies', code, 'emotes', uid), { emoji, at: serverTimestamp() })
}

/** Calls back with every emote sent from now on, but not with the ones already there. */
export function watchEmotes(code: string, cb: (uid: string, emoji: string) => void): () => void {
  let wasLive = false
  return onSnapshot(
    collection(db, 'lobbies', code, 'emotes'),
    { includeMetadataChanges: true },
    (snap) => {
      // The first answer, and what was missed while offline, is old news.
      const live = !snap.metadata.fromCache
      if (live && wasLive) {
        for (const change of snap.docChanges()) {
          // Your own comes twice: before and after the server has it. Only the second counts, as it may be refused.
          if (change.type !== 'removed' && !change.doc.metadata.hasPendingWrites) cb(change.doc.id, change.doc.get('emoji') as string)
        }
      }
      wasLive = live
    },
    // Nothing worth telling the player: the game goes on without emotes.
    () => {},
  )
}
