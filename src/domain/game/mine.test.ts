import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../types'
import type { Session } from '../types'
import { EMOJIS, newLobby } from './lobby'
import { hiddenAfter, isIn, ongoingCodes } from './mine'

const session = (id: string, createdAt: number, more: Partial<Session> = {}): Session => ({
  id,
  name: '',
  createdAt,
  shared: false,
  config: DEFAULT_CONFIG,
  players: [],
  seats: [],
  rounds: [],
  participants: ['me', 'bo'],
  lobby: id,
  ...more,
})

describe('ongoingCodes', () => {
  it('lists the games of this device first and then the others, newest first, each once', () => {
    expect(ongoingCodes(['c', 'waiting'], [session('a', 1), session('b', 2), session('c', 3)], 'me')).toEqual(['c', 'waiting', 'b', 'a'])
  })

  it('leaves out table games, games that are over and games of others', () => {
    const sessions = [session('a', 1, { lobby: undefined }), session('b', 2, { endedAt: 3 }), session('c', 3, { participants: ['bo'] })]
    expect(ongoingCodes([], sessions, 'me')).toEqual([])
    expect(ongoingCodes([], [session('a', 1)], null)).toEqual([])
  })
})

describe('isIn', () => {
  it('is true for members until the lobby is closed', () => {
    const lobby = newLobby('abc', 'me', { name: 'Me', emoji: EMOJIS[0] }, DEFAULT_CONFIG, 1)
    expect(isIn(lobby, 'me')).toBe(true)
    expect(isIn(lobby, 'bo')).toBe(false)
    expect(isIn({ ...lobby, status: 'closed' }, 'me')).toBe(false)
  })
})

describe('hiddenAfter', () => {
  it('hides and shows a game, and forgets the ones that are over', () => {
    expect(hiddenAfter(['a', 'over'], 'b', true, ['a', 'b'])).toEqual(['a', 'b'])
    expect(hiddenAfter(['a', 'b'], 'a', false, ['a', 'b'])).toEqual(['b'])
  })
})
