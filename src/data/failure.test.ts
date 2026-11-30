import { describe, expect, it } from 'vitest'
import { failureOf } from './failure'

describe('failureOf', () => {
  it('tells when signing in without an account is turned off', () => {
    expect(failureOf({ code: 'auth/admin-restricted-operation' })).toBe('signInOff')
    expect(failureOf({ code: 'auth/operation-not-allowed' })).toBe('signInOff')
  })

  it('reports other sign-in errors as sign-in failures', () => {
    expect(failureOf({ code: 'auth/internal-error' })).toBe('signIn')
  })

  it('treats network trouble, server errors and anything else as a connection failure', () => {
    expect(failureOf({ code: 'auth/network-request-failed' })).toBe('connection')
    expect(failureOf({ code: 'functions/unavailable' })).toBe('connection')
    expect(failureOf(new Error('offline'))).toBe('connection')
    expect(failureOf(undefined)).toBe('connection')
  })
})
