import type { LobbyProblem } from './lobby'

/**
 * What the app and the server function agree on, besides the lobby itself.
 * Kept free of Firebase so both sides can import it.
 */

/** Where the server function runs. Close to the players, as every move goes through it. */
export const REGION = 'europe-west1'

/** Letters and digits that cannot be mistaken for each other (no i, l, o, 0, 1). */
export const CODE_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789'
export const CODE_LENGTH = 6

/** The answer to a request. A refusal carries the reason; `code` is set for a new lobby. */
export type LobbyResult = { ok: true; code?: string } | { ok: false; problem: LobbyProblem }
