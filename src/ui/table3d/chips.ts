/** The values printed on the chips, largest first. */
export const CHIP_VALUES = [5000, 1000, 500, 100, 25, 5, 1] as const

/** Most chips in a stack. Only reached by the largest value, which has no larger one to change into. */
const TALLEST = 12

/** An amount in as few chips as possible, a stack for each value, the most valuable first. Fractions are rounded. */
export function chipStacks(amount: number): { value: number; count: number }[] {
  let left = Math.round(amount)
  if (!Number.isFinite(left)) return []
  const stacks: { value: number; count: number }[] = []
  for (const value of CHIP_VALUES) {
    const count = Math.floor(left / value)
    left -= count * value
    if (count > 0) stacks.push({ value, count: Math.min(count, TALLEST) })
  }
  return stacks
}
