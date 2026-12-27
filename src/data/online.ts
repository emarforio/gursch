/**
 * Lobbies for playing online. Imports the Firebase SDK, so like firebase.ts it
 * is only loaded with a dynamic import.
 *
 * The server function in functions/ deals the cards and carries out every
 * change, so no device ever holds the deck or another player's hand. A device
 * reads the public lobby and its own hand, and sends requests to the function.
 * See src/domain/game/lobby.ts for the documents and the operations.
 */
import { doc, onSnapshot } from 'firebase/firestore'
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions'
import type { HandDoc, Lobby, LobbyOp } from '../domain/game/lobby'
import { REGION } from '../domain/game/online'
import type { LobbyResult } from '../domain/game/online'
import type { SessionConfig } from '../domain/types'
import { app, db, playerUid } from './firebase'

const functions = getFunctions(app, REGION)
if (import.meta.env.VITE_USE_EMULATORS === 'true') connectFunctionsEmulator(functions, '127.0.0.1', 5001)

const createCall = httpsCallable<{ name: string; emoji: string; config: SessionConfig; gameName: string }, LobbyResult>(functions, 'createLobby')
const lobbyCall = httpsCallable<{ code: string; op: LobbyOp }, LobbyResult>(functions, 'lobby')

const claimCall = httpsCallable<{ accountToken: string }, { moved: number }>(functions, 'claimGuest')

const versionCall = httpsCallable<void, string>(functions, 'version')

export { playerUid }

/** The commit the server function was built from. */
export async function serverVersion(): Promise<string> {
  return (await versionCall()).data
}

/** Moves the games of the guest who is signed in to the account the token belongs to. */
export async function claimGuest(accountToken: string): Promise<void> {
  await claimCall({ accountToken })
}

/** Creates a lobby with this player as host. Resolves to the result, which carries the code. */
export async function createLobby(name: string, emoji: string, config: SessionConfig, gameName: string): Promise<LobbyResult> {
  await playerUid()
  return (await createCall({ name, emoji, config, gameName })).data
}

/** Sends one operation to the server. Signs in anonymously first when nobody is signed in. */
export async function send(code: string, op: LobbyOp): Promise<LobbyResult> {
  await playerUid()
  return (await lobbyCall({ code, op })).data
}

export function watchLobby(id: string, cb: (lobby: Lobby | null) => void, onError: (e: Error) => void): () => void {
  return onSnapshot(doc(db, 'lobbies', id), (snap) => cb(snap.exists() ? (snap.data() as Lobby) : null), onError)
}

export function watchHand(id: string, uid: string, cb: (hand: HandDoc | null) => void, onError: (e: Error) => void): () => void {
  return onSnapshot(doc(db, 'lobbies', id, 'hands', uid), (snap) => cb(snap.exists() ? (snap.data() as HandDoc) : null), onError)
}
