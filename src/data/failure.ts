/**
 * Sorts out why a request to the online game failed, so the player is told
 * something they can act on. Kept free of Firebase imports: it only reads the
 * `code` that Firebase errors carry.
 */
export type Failure =
  /** The network or the server could not be reached. */
  | 'connection'
  /** The Firebase project does not allow signing in without an account. */
  | 'signInOff'
  /** Signing in failed for another reason. */
  | 'signIn'

export function failureOf(error: unknown): Failure {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : ''
  // Anonymous sign-in turned off, or new accounts not allowed, in the Firebase console.
  if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') return 'signInOff'
  if (code.startsWith('auth/') && code !== 'auth/network-request-failed') return 'signIn'
  return 'connection'
}
