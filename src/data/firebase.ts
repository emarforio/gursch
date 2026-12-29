/**
 * Everything that imports the Firebase SDK lives here and is loaded with a
 * dynamic import, so the SDK is only downloaded when a project is configured.
 */
import { deleteApp, initializeApp } from 'firebase/app'
import type { FirebaseError } from 'firebase/app'
import {
  connectAuthEmulator,
  deleteUser,
  getAuth,
  GoogleAuthProvider,
  inMemoryPersistence,
  initializeAuth,
  linkWithPopup,
  onIdTokenChanged,
  reauthenticateWithPopup,
  signInAnonymously,
  signInWithCredential,
  signInWithPopup,
  signOut as fbSignOut,
} from 'firebase/auth'
import type { AuthCredential } from 'firebase/auth'
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDocsFromServer,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore'
import { DEFAULT_CONFIG } from '../domain/types'
import type { Player, Session } from '../domain/types'
import { firebaseOptions } from './config'
import type { Data, Repository, Settings } from './repository'

export const app = initializeApp(firebaseOptions)
export const auth = getAuth(app)
export const db = initializeFirestore(app, {
  // Keeps a copy on the device so the app works offline and syncs later.
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  ignoreUndefinedProperties: true,
})

// Local development against the Firebase emulators (`npm run emulators`), see .env.emulator.
if (import.meta.env.VITE_USE_EMULATORS === 'true') {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  connectFirestoreEmulator(db, '127.0.0.1', 8180)
}

/**
 * All the app knows about who is signed in. Signing in only proves who someone
 * is: the name, email and picture of the account used for it are never read, so
 * they cannot end up anywhere. What others see is entered in Settings.
 * `anonymous` is a sign-in made only to play online, without an account.
 */
export type User = { uid: string; anonymous: boolean }

export function watchUser(cb: (user: User | null) => void): () => void {
  // Not onAuthStateChanged: it says nothing when a guest becomes an account, as the uid stays the same.
  return onIdTokenChanged(auth, (u) => cb(u && { uid: u.uid, anonymous: u.isAnonymous }))
}

/**
 * Signs in with Google. A guest who has played online becomes the account and
 * keeps the uid, and with it their games and their seat in a game being played.
 * That is not possible when the Google account has been used here before. Then
 * the server moves the guest's games to that account before switching to it.
 */
export async function signIn(): Promise<void> {
  await auth.authStateReady()
  const guest = auth.currentUser?.isAnonymous ? auth.currentUser : null
  if (!guest) {
    await signInWithPopup(auth, new GoogleAuthProvider())
    return
  }
  try {
    await linkWithPopup(guest, new GoogleAuthProvider())
  } catch (e) {
    const known = (e as { code?: string }).code === 'auth/credential-already-in-use'
    const credential = known ? GoogleAuthProvider.credentialFromError(e as FirebaseError) : null
    if (!credential) throw e
    const { claimGuest } = await import('./online')
    // Should this fail, the user is still the guest and can try again.
    await claimGuest(await accountToken(credential))
    await signInWithCredential(auth, credential)
  }
}

/** Proof of being an account, got on the side so that the guest stays signed in meanwhile. */
async function accountToken(credential: AuthCredential): Promise<string> {
  const side = initializeApp(firebaseOptions, 'account')
  try {
    const sideAuth = initializeAuth(side, { persistence: inMemoryPersistence })
    if (import.meta.env.VITE_USE_EMULATORS === 'true') connectAuthEmulator(sideAuth, 'http://127.0.0.1:9099', { disableWarnings: true })
    return await (await signInWithCredential(sideAuth, credential)).user.getIdToken()
  } finally {
    await deleteApp(side)
  }
}

/**
 * The current user id, signing in anonymously first when nobody is signed in.
 * Used to play online; an anonymous sign-in never becomes the app's account.
 */
export async function playerUid(): Promise<string> {
  await auth.authStateReady()
  return auth.currentUser?.uid ?? (await signInAnonymously(auth)).user.uid
}

export async function signOut(): Promise<void> {
  await fbSignOut(auth)
}

/**
 * Asks the signed-in user to sign in with Google again. Firebase only deletes
 * an account after a fresh sign-in, and it doubles as the user's confirmation.
 * Throws when the popup is closed or another Google account is chosen.
 * Returns what `deleteAccount` needs to withdraw the app's access at Google.
 */
export async function confirmIdentity(): Promise<{ googleToken?: string }> {
  if (!auth.currentUser) throw new Error('Not signed in')
  const result = await reauthenticateWithPopup(auth.currentUser, new GoogleAuthProvider())
  const googleToken = GoogleAuthProvider.credentialFromResult(result)?.accessToken
  return googleToken ? { googleToken } : {}
}

/**
 * Deletes everything saved for the signed-in user and then the account
 * itself. Call `confirmIdentity` first. The data is read from the server, so
 * this fails without a connection instead of deleting only part of it.
 */
export async function deleteAccount(confirmed: { googleToken?: string }): Promise<void> {
  const user = auth.currentUser
  if (!user) throw new Error('Not signed in')
  const [players, sessions] = await Promise.all([
    getDocsFromServer(collection(db, 'users', user.uid, 'players')),
    getDocsFromServer(query(collection(db, 'sessions'), where('participants', 'array-contains', user.uid))),
  ])
  // Games someone else hosted are not this user's to delete.
  const own = sessions.docs.filter((d) => (d.data() as Session).ownerUid === user.uid)
  await Promise.all([...players.docs, ...own].map((d) => deleteDoc(d.ref)))
  await deleteDoc(doc(db, 'users', user.uid))
  await deleteUser(user)
  if (confirmed.googleToken) {
    // Also remove the app from the user's Google account. Best effort: the account is already gone.
    await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `token=${encodeURIComponent(confirmed.googleToken)}`,
    }).catch(() => {})
  }
}

/**
 * Follows one session live, for the read-only shared view. Works without
 * signing in when the session is shared. Calls back with null when the session
 * does not exist or is not shared.
 */
export function watchSession(id: string, cb: (session: Session | null) => void, onError: () => void): () => void {
  return onSnapshot(
    doc(db, 'sessions', id),
    (snap) => cb(snap.exists() ? (snap.data() as Session) : null),
    (e) => (e.code === 'permission-denied' ? cb(null) : onError()),
  )
}

/**
 * Turns the live view of an online game on or off. Any of its players can turn
 * it on, also a guest, which is why this does not go through the repository.
 */
export async function shareGame(id: string, shared: boolean): Promise<void> {
  await updateDoc(doc(db, 'sessions', id), { shared })
}

export type CloudRepository = Repository & { close(): void }

/**
 * Firestore layout:
 *   users/{uid}                  settings
 *   users/{uid}/players/{id}     saved players
 *   sessions/{id}                sessions, with ownerUid and participants
 */
export function createFirestoreRepo(uid: string, onError: (message: string) => void): CloudRepository {
  let players: Player[] | null = null
  let sessions: Session[] | null = null
  let settings: Settings | null = null
  const listeners = new Set<(d: Data) => void>()

  const emit = () => {
    if (!players || !sessions || !settings) return
    const data = { players, sessions, settings }
    listeners.forEach((cb) => cb(data))
  }
  const fail = (e: Error) => onError(e.message)
  const write = (p: Promise<unknown>) => void p.catch(fail)

  const userDoc = doc(db, 'users', uid)
  const playersCol = collection(db, 'users', uid, 'players')
  const sessionsCol = collection(db, 'sessions')

  const unsubscribe = [
    onSnapshot(
      userDoc,
      (snap) => {
        settings = { defaultConfig: DEFAULT_CONFIG, ...(snap.data() as Partial<Settings> | undefined) }
        emit()
      },
      fail,
    ),
    onSnapshot(
      playersCol,
      (snap) => {
        players = snap.docs.map((d) => d.data() as Player).sort((a, b) => a.createdAt - b.createdAt)
        emit()
      },
      fail,
    ),
    onSnapshot(
      query(sessionsCol, where('participants', 'array-contains', uid)),
      (snap) => {
        sessions = snap.docs.map((d) => d.data() as Session).sort((a, b) => a.createdAt - b.createdAt)
        emit()
      },
      fail,
    ),
  ]

  return {
    subscribe(cb) {
      listeners.add(cb)
      if (players && sessions && settings) cb({ players, sessions, settings })
      return () => listeners.delete(cb)
    },
    // setDoc without merge replaces the document, so removed optional fields really disappear.
    savePlayer: (p) => write(setDoc(doc(playersCol, p.id), p)),
    deletePlayer: (id) => write(deleteDoc(doc(playersCol, id))),
    saveSession: (s) => write(setDoc(doc(sessionsCol, s.id), { ...s, ownerUid: uid, participants: s.participants ?? [uid] })),
    patchSession: (s, patch) => write(updateDoc(doc(sessionsCol, s.id), patch)),
    deleteSession: (id) => write(deleteDoc(doc(sessionsCol, id))),
    saveSettings: (s) => write(setDoc(userDoc, s)),
    close() {
      unsubscribe.forEach((off) => off())
      listeners.clear()
    },
  }
}
