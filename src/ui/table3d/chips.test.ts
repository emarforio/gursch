import { describe, expect, it } from 'vitest'
import { chipStacks } from './chips'

const worth = (amount: number) => chipStacks(amount).reduce((sum, s) => sum + s.value * s.count, 0)

describe('chipStacks', () => {
  it('is worth the amount', () => {
    for (let n = 0; n < 7000; n += 13) expect(worth(n)).toBe(n)
  })
  it('uses the largest chips first', () => {
    expect(chipStacks(42)).toEqual([{ value: 25, count: 1 }, { value: 5, count: 3 }, { value: 1, count: 2 }])
  })
  it('has nothing for zero and rounds fractions', () => {
    expect(chipStacks(0)).toEqual([])
    expect(worth(3.6)).toBe(4)
  })
  it('keeps a huge amount to a stack that fits the table', () => {
    expect(chipStacks(10_000_000)).toEqual([{ value: 5000, count: 12 }])
    expect(chipStacks(Infinity)).toEqual([])
  })
})
