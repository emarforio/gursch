import { useT } from '../../i18n'

/** How close to the limit the characters left start to show. */
const NEAR = 5

/**
 * Goes below a text field with a `maxLength`, which stops taking letters
 * without a word. Counts down the last few characters, and says so when there
 * are none left. Takes no room before that.
 */
export function LengthHint({ value, max }: { value: string; max: number }) {
  const t = useT()
  const left = max - value.length
  return (
    // Always there, so that screen readers announce the text when it appears.
    <p role="status" className={`text-sm ${left <= 0 ? 'font-medium text-bad' : 'text-muted'}`}>
      {left <= 0 ? <span className="block pt-1">{t.common.lengthReached(max)}</span> : left <= NEAR && <span className="block pt-1">{t.common.lengthLeft(left)}</span>}
    </p>
  )
}
