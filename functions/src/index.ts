/**
 * The dealer for online games. Every change of a lobby goes through here, in a
 * Firestore transaction, so the deck and the other players' hands never reach
 * anyone's device. The rules themselves are the pure code in src/domain/game/,
 * bundled into this function by esbuild.
 */
import { randomBytes, randomInt, randomUUID } from 'node:crypto'
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { setGlobalOptions } from 'firebase-functions/options'
import { HttpsError, onCall } from 'firebase-functions/https'
import { applyOp, cleanName, isConfig, isEmoji, LobbyError, newLobby, parseOp } from '../../src/domain/game/lobby'
import type { HandDoc, Lobby, LobbyProblem, Secret } from '../../src/domain/game/lobby'
import { CODE_CHARS, CODE_LENGTH, REGION } from '../../src/domain/game/online'
import type { LobbyResult } from '../../src/domain/game/online'

setGlobalOptions({ region: REGION, maxInstances: 10 })
initializeApp()
const db = getFirestore()
db.settings({ ignoreUndefinedProperties: true })

/** A number in [0, 1) from the cryptographic generator, for shuffling. */
const random = () => randomInt(0, 2 ** 47) / 2 ** 47

function newCode(): string {
  return [...randomBytes(CODE_LENGTH)].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('')
}

const lobbyRef = (code: string) => db.doc(`lobbies/${code}`)
const secretRef = (code: string) => db.doc(`lobbies/${code}/secret/game`)
const handRef = (code: string, uid: string) => db.doc(`lobbies/${code}/hands/${uid}`)

const refuse = (problem: LobbyProblem): LobbyResult => ({ ok: false, problem })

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

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newCode()
    const created = await db.runTransaction(async (tx) => {
      if ((await tx.get(lobbyRef(code))).exists) return false
      tx.set(lobbyRef(code), newLobby(code, auth.uid, { name, emoji }, config, Date.now()))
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
      tx.set(lobbyRef(code), change.lobby)
      tx.set(secretRef(code), { state: change.state } satisfies Secret)
      for (const [uid, hand] of Object.entries(change.hands)) tx.set(handRef(code, uid), hand satisfies HandDoc)
      return { ok: true }
    })
  } catch (e) {
    if (e instanceof LobbyError) return refuse(e.problem)
    throw e
  }
})
