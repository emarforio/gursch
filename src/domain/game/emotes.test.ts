import { expect, it } from 'vitest'
import rules from '../../../firestore.rules?raw'
import { EMOTES } from './emotes'

it('has the same emotes in the security rules', () => {
  const list = rules.match(/emoji in \[([^\]]*)\]/)?.[1] ?? ''
  expect([...list.matchAll(/'([^']+)'/g)].map((m) => m[1])).toEqual([...EMOTES])
})
