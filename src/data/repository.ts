import type { Player, Session, SessionConfig } from '../domain/types'

export type Settings = {
  defaultConfig: SessionConfig
  currentSessionId?: string
  /** What others know the user by. Never used as a lobby name, which is picked anew for each game. */
  displayName?: string
  /** The user's picture, a data URL like a player's. */
  avatar?: string
}

export type Data = {
  players: Player[]
  sessions: Session[]
  settings: Settings
}

/** Storage backend. One is active at a time: localStorage, or Firestore when signed in. */
export interface Repository {
  /** Calls back with the current data immediately and again on every change. */
  subscribe(cb: (data: Data) => void): () => void
  savePlayer(player: Player): void
  deletePlayer(id: string): void
  saveSession(session: Session): void
  /** Turns the live link on or off. Separate from saveSession, as the server may be adding rounds at the same time. */
  setShared(session: Session, shared: boolean): void
  deleteSession(id: string): void
  saveSettings(settings: Settings): void
}
