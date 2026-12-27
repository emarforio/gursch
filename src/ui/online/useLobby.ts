import { useEffect, useState } from 'react'
import type { Action } from '../../domain/game/engine'
import { EMOJIS, MAX_ONLINE } from '../../domain/game/lobby'
import type { HandDoc, Lobby, LobbyOp, LobbyProblem } from '../../domain/game/lobby'
import { failureOf } from '../../data/failure'
import type { Failure } from '../../data/failure'
import { useStore } from '../../data/store'
import type { Dictionary } from '../../i18n'

type Online = typeof import('../../data/online')

export type LobbyLoad = { status: 'loading' } | { status: 'missing' } | { status: 'error' } | { status: 'ok'; lobby: Lobby }

export { MAX_ONLINE }

const NAME_KEY = 'gursch.v1.onlineName'
const EMOJI_KEY = 'gursch.v1.onlineEmoji'
const GAMES_KEY = 'gursch.v1.onlineGames'
/** Held the one game that was remembered before there could be several. */
const OLD_GAME_KEY = 'gursch.v1.onlineGame'

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Not essential: it is asked for again next time.
  }
}

function forget(key: string) {
  try {
    localStorage.removeItem(key)
  } catch {
    // Nothing was saved, so there is nothing to forget.
  }
}

/** The lobbies this device is in, last opened first, so a player who closed one can find the way back. */
export function savedGames(): string[] {
  let codes: string[] = []
  try {
    const saved: unknown = JSON.parse(read(GAMES_KEY) ?? '[]')
    if (Array.isArray(saved)) codes = saved.filter((c) => typeof c === 'string')
  } catch {
    // Not a list, so nothing to go back to.
  }
  const old = read(OLD_GAME_KEY)
  return old && !codes.includes(old) ? [...codes, old] : codes
}

function saveGames(codes: string[]) {
  write(GAMES_KEY, JSON.stringify(codes))
  forget(OLD_GAME_KEY)
}

function rememberGame(code: string) {
  const codes = savedGames()
  if (codes[0] !== code) saveGames([code, ...codes.filter((c) => c !== code)])
}

export function forgetGame(code: string) {
  const codes = savedGames()
  if (codes.includes(code)) saveGames(codes.filter((c) => c !== code))
}

export const savedName = (): string => read(NAME_KEY) ?? ''
export const saveName = (name: string) => write(NAME_KEY, name)

/** The avatar chosen last time, or a random one the first time. */
export function savedEmoji(): string {
  const saved = read(EMOJI_KEY)
  if (saved && (EMOJIS as readonly string[]).includes(saved)) return saved
  return EMOJIS[Math.floor(Math.random() * EMOJIS.length)]!
}
export const saveEmoji = (emoji: string) => write(EMOJI_KEY, emoji)

/** What to tell the player when a request could not be carried out. */
export function failureText(t: Dictionary, failure: Failure): string {
  if (failure === 'signInOff') return t.online.signInOff
  if (failure === 'signIn') return t.online.signInFailed
  return t.online.failed
}

/**
 * Follows a lobby live: the public table and this player's own hand. Every
 * change is a request to the server function, which answers with a problem
 * code when the rules do not allow it.
 */
export function useLobby(code: string) {
  const uid = useStore((s) => s.playerUid)
  const [online, setOnline] = useState<Online | null>(null)
  const [load, setLoad] = useState<LobbyLoad>({ status: 'loading' })
  const [hand, setHand] = useState<HandDoc | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<LobbyProblem | null>(null)
  const [failed, setFailed] = useState<Failure | null>(null)

  const lobby = load.status === 'ok' ? load.lobby : null
  const isHost = Boolean(lobby && uid && lobby.hostUid === uid)

  useEffect(() => {
    let cancelled = false
    let stop: (() => void) | undefined
    setLoad({ status: 'loading' })
    import('../../data/online')
      .then((mod) => {
        if (cancelled) return
        setOnline(mod)
        stop = mod.watchLobby(code, (l) => setLoad(l ? { status: 'ok', lobby: l } : { status: 'missing' }), () => setLoad({ status: 'error' }))
      })
      .catch(() => setLoad({ status: 'error' }))
    return () => {
      cancelled = true
      stop?.()
    }
  }, [code])

  // Remember the lobby while this player is in it, and forget it once the game is over or they are out of it.
  useEffect(() => {
    if (load.status === 'missing' || (lobby && (lobby.status === 'closed' || (uid && !lobby.members[uid])))) {
      forgetGame(code)
    } else if (lobby && uid && lobby.members[uid]) {
      rememberGame(code)
    }
  }, [load.status, lobby, uid, code])

  const seated = Boolean(uid && lobby?.seats.includes(uid) && lobby.status === 'playing')
  useEffect(() => {
    if (!online || !uid || !seated) return setHand(null)
    return online.watchHand(code, uid, setHand, () => setFailed('connection'))
  }, [online, code, uid, seated])

  /** Sends an operation. Resolves to true when the server carried it out. */
  async function request(op: LobbyOp): Promise<boolean> {
    if (busy) return false
    setProblem(null)
    setFailed(null)
    setBusy(true)
    try {
      const mod = online ?? (await import('../../data/online'))
      const result = await mod.send(code, op)
      if (!result.ok) setProblem(result.problem)
      return result.ok
    } catch (e) {
      setFailed(failureOf(e))
      return false
    } finally {
      setBusy(false)
    }
  }

  /** Sends an operation in the background, without blocking other requests, such as settings being edited. */
  async function quietly(op: LobbyOp): Promise<boolean> {
    try {
      const mod = online ?? (await import('../../data/online'))
      return (await mod.send(code, op)).ok
    } catch (e) {
      setFailed(failureOf(e))
      return false
    }
  }

  return {
    load,
    lobby,
    hand,
    uid,
    isHost,
    /** True while waiting for the server to answer this player's request. */
    busy,
    problem,
    /** Why the last request failed when it never reached the rules, such as no connection. */
    failed,
    request,
    quietly,
    submit: (action: Action) => request({ op: 'act', action }),
  }
}
