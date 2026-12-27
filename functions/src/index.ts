/**
 * The dealer for online games. Every change of a lobby goes through here, in a
 * Firestore transaction, so the deck and the other players' hands never reach
 * anyone's device. The rules themselves are the pure code in src/domain/game/,
 * bundled into this function by esbuild.
 */
import { randomInt, randomUUID } from 'node:crypto'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { FieldPath, getFirestore } from 'firebase-admin/firestore'
import { setGlobalOptions } from 'firebase-functions/options'
import { HttpsError, onCall } from 'firebase-functions/https'
import { renamed } from '../../src/domain/game/claim'
import { applyOp, cleanGameName, cleanName, historyRecord, historyUpdate, isConfig, isEmoji, LobbyError, newLobby, parseOp } from '../../src/domain/game/lobby'
import type { HandDoc, Lobby, LobbyProblem, Secret } from '../../src/domain/game/lobby'
import { CODE_CHARS, CODE_LENGTH, REGION } from '../../src/domain/game/online'
import type { LobbyResult } from '../../src/domain/game/online'
import type { Session } from '../../src/domain/types'

/** The commit this was built from, filled in by build.mjs. */
declare const __COMMIT__: string

setGlobalOptions({ region: REGION, maxInstances: 10 })
initializeApp()
const db = getFirestore()
db.settings({ ignoreUndefinedProperties: true })

/**
 * A number in [0, 1) from the operating system's cryptographic generator. It is
 * all the randomness the game uses: every shuffle of the deck, and of the
 * discard pile into a new deck, is a Fisher–Yates shuffle driven by it (see
 * `shuffle` in cards.ts). 47 bits is the most `randomInt` gives in one call, so
 * picking one of n cards is off from exactly 1/n by less than n / 2^47, about
 * 4e-13 for a whole deck: far below anything that could be noticed or used.
 */
const random = () => randomInt(0, 2 ** 47) / 2 ** 47

/** Each character drawn uniformly, without the bias of taking a random byte modulo the alphabet size. */
function newCode(): string {
  return Array.from({ length: CODE_LENGTH }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('')
}

const lobbyRef = (code: string) => db.doc(`lobbies/${code}`)
const secretRef = (code: string) => db.doc(`lobbies/${code}/secret/game`)
const handRef = (code: string, uid: string) => db.doc(`lobbies/${code}/hands/${uid}`)

const emoteRef = (code: string, uid: string) => db.doc(`lobbies/${code}/emotes/${uid}`)
const sessionRef = (id: string) => db.doc(`sessions/${id}`)

const refuse = (problem: LobbyProblem): LobbyResult => ({ ok: false, problem })

/** Which build is deployed, shown on the app's Settings page. No sign-in needed: the source is public. */
export const version = onCall((): string => __COMMIT__)

/** Creates a lobby with the caller as host. Only players signed in with an account can host. */
export const createLobby = onCall(async (request): Promise<LobbyResult> => {
  const auth = request.auth
  if (!auth) throw new HttpsError('unauthenticated', 'Sign in first')
  if (auth.token.firebase.sign_in_provider === 'anonymous') return refuse('notHost')
  const data = request.data as Record<string, unknown> | null
  const name = cleanName(data?.name)
  if (!name || !isEmoji(data?.emoji) || !isConfig(data?.config)) return refuse('badRequest')
  const emoji = data.emoji
  const config = data.config
  // Left out by an app from before games had names.
  const gameName = cleanGameName(data.gameName ?? '')
  if (gameName === null) return refuse('badRequest')

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newCode()
    const created = await db.runTransaction(async (tx) => {
      if ((await tx.get(lobbyRef(code))).exists) return false
      tx.set(lobbyRef(code), newLobby(code, auth.uid, { name, emoji }, config, Date.now(), gameName))
      tx.set(secretRef(code), { state: null } satisfies Secret)
      return true
    })
    if (created) return { ok: true, code }
  }
  throw new HttpsError('resource-exhausted', 'No free lobby code')
})

/** Any other operation on a lobby: joining, arranging, starting, playing. */
export const lobby = onCall(async (request): Promise<LobbyResult> => {
  const auth = request.auth
  if (!auth) throw new HttpsError('unauthenticated', 'Sign in first')
  const data = request.data as Record<string, unknown> | null
  const code = data?.code
  const op = parseOp(data?.op)
  if (typeof code !== 'string' || !/^[a-z0-9]{6}$/.test(code) || !op) return refuse('badRequest')

  try {
    return await db.runTransaction(async (tx) => {
      const [lobbySnap, secretSnap] = await Promise.all([tx.get(lobbyRef(code)), tx.get(secretRef(code))])
      if (!lobbySnap.exists) return refuse('missing')
      const current = lobbySnap.data() as Lobby
      const secret = (secretSnap.data() as Secret | undefined) ?? { state: null }
      const change = applyOp(current, secret.state, op, { uid: auth.uid, now: Date.now(), random, newId: randomUUID })
      if (!change.changed) return { ok: true }

      // The game is kept in the history of everyone at the table. A host may delete it
      // while it is being played: then it stays deleted and the game goes on.
      const session = change.lobby.session
      const record = session && session !== current.session ? session : null
      const inHistory = record && current.session ? (await tx.get(sessionRef(record.id))).exists : false

      if (record && !current.session) tx.set(sessionRef(record.id), historyRecord(change.lobby, record))
      else if (record && inHistory) tx.update(sessionRef(record.id), historyUpdate(record))
      tx.set(lobbyRef(code), change.lobby)
      tx.set(secretRef(code), { state: change.state } satisfies Secret)
      for (const [uid, hand] of Object.entries(change.hands)) tx.set(handRef(code, uid), hand satisfies HandDoc)
      // Emotes are only for the moment, so nothing is left of them after the game.
      if (change.lobby.status === 'closed') for (const uid of change.lobby.seats) tx.delete(emoteRef(code, uid))
      return { ok: true }
    })
  } catch (e) {
    if (e instanceof LobbyError) return refuse(e.problem)
    throw e
  }
})

/**
 * Moves a guest's games to an account that already exists: their history, and
 * their place in every lobby, also in the middle of a game. The guest makes the
 * request and sends a token of the account, so whoever asks holds both. A table
 * where the account sits too is left alone, as one player cannot have two seats.
 */
export const claimGuest = onCall(async (request): Promise<{ moved: number }> => {
  const auth = request.auth
  if (!auth) throw new HttpsError('unauthenticated', 'Sign in first')
  if (auth.token.firebase.sign_in_provider !== 'anonymous') throw new HttpsError('failed-precondition', 'Not a guest')
  const token = (request.data as Record<string, unknown> | null)?.accountToken
  if (typeof token !== 'string') throw new HttpsError('invalid-argument', 'No account')
  const account = await getAuth()
    .verifyIdToken(token)
    .catch(() => {
      throw new HttpsError('permission-denied', 'Not a valid account')
    })
  if (account.firebase.sign_in_provider === 'anonymous') throw new HttpsError('permission-denied', 'Not an account')
  const from = auth.uid
  const to = account.uid
  let moved = 0

  // A lobby and its cards change together, as moves may be made at the same time. The history
  // comes last, so that asking again finishes the job if this is cut short.
  const lobbies = await db.collection('lobbies').where(new FieldPath('members', from, 'joinedAt'), '>', 0).get()
  for (const { id: code } of lobbies.docs) {
    await db.runTransaction(async (tx) => {
      const [lobbySnap, secretSnap, handSnap] = await Promise.all([tx.get(lobbyRef(code)), tx.get(secretRef(code)), tx.get(handRef(code, from))])
      const current = lobbySnap.data() as Lobby | undefined
      if (!current?.members[from] || current.members[to]) return
      tx.set(lobbyRef(code), renamed(current, from, to))
      if (secretSnap.exists) tx.set(secretRef(code), renamed(secretSnap.data() as Secret, from, to))
      if (handSnap.exists) {
        tx.set(handRef(code, to), handSnap.data() as HandDoc)
        tx.delete(handRef(code, from))
      }
      tx.delete(emoteRef(code, from))
    })
  }

  const sessions = await db.collection('sessions').where('participants', 'array-contains', from).get()
  for (const { ref } of sessions.docs) {
    await db.runTransaction(async (tx) => {
      const session = (await tx.get(ref)).data() as Session | undefined
      if (!session?.participants?.includes(from) || session.participants.includes(to)) return
      tx.set(ref, renamed(session, from, to))
      moved++
    })
  }
  return { moved }
})
