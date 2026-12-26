/**
 * Emotes during an online game. They pass through the database only to reach
 * the others. Each player has one document, which the next emote overwrites and
 * the sender deletes once it has been shown. What is left behind when the app
 * is closed before that is deleted when the player is back at the table, when
 * the game ends, or by the database itself within a day or so (the `ttl` in
 * firestore.indexes.json). Imports the Firebase SDK, so like firebase.ts it is
 * only loaded with a dynamic import.
 */
import { collection, deleteDoc, doc, onSnapshot, runTransaction, serverTimestamp } from 'firebase/firestore'
import type { Emote } from '../domain/game/emotes'
import { db } from './firebase'

/** How long an emote stays above a player. */
export const SHOWN_MS = 3000

const emoteDoc = (code: string, uid: string) => doc(db, 'lobbies', code, 'emotes', uid)

/** Deletes this player's last emote, once it has been shown. A new one starts the wait again. */
let clearing: ReturnType<typeof setTimeout> | undefined

export async function sendEmote(code: string, uid: string, emoji: Emote): Promise<void> {
  // An emote is only for right now. A transaction fails without a connection, where a plain write would arrive late.
  if (!navigator.onLine) return
  clearTimeout(clearing)
  await runTransaction(db, async (tx) => void tx.set(emoteDoc(code, uid), { emoji, at: serverTimestamp() }), { maxAttempts: 1 })
  clearTimeout(clearing)
  clearing = setTimeout(() => void clear(code, uid), SHOWN_MS)
}

/** A delete is kept until there is a connection, unlike an emote. Refused when a newer one was just sent, which is as it should be. */
const clear = (code: string, uid: string) => deleteDoc(emoteDoc(code, uid)).catch(() => {})

/**
 * Calls back with every emote sent from now on, but not with the ones already
 * there. `me` is this player, whose own leftover from last time is deleted.
 */
export function watchEmotes(code: string, me: string | null, cb: (uid: string, emoji: string) => void): () => void {
  let wasLive = false
  let opened = false
  return onSnapshot(
    collection(db, 'lobbies', code, 'emotes'),
    { includeMetadataChanges: true },
    (snap) => {
      // The first answer, and what was missed while offline, is old news.
      const live = !snap.metadata.fromCache
      if (live && wasLive) {
        for (const change of snap.docChanges()) if (change.type !== 'removed') cb(change.doc.id, change.doc.get('emoji') as string)
      }
      if (live && !opened) {
        opened = true
        if (me && snap.docs.some((d) => d.id === me)) void clear(code, me)
      }
      wasLive = live
    },
    // Nothing worth telling the player: the game goes on without emotes.
    () => {},
  )
}
