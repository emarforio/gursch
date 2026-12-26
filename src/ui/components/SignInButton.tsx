import { useState } from 'react'
import { signIn } from '../../data/store'
import { useT } from '../../i18n'
import { Button } from './Button'
import { Icon } from './Icon'

/** Signs in with Google. Someone who has played as a guest keeps their games and their seat. */
export function SignInButton({ className = '', primary = true }: { className?: string; primary?: boolean }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function run() {
    setBusy(true)
    setFailed(false)
    try {
      await signIn()
    } catch (e) {
      const code = (e as { code?: string }).code
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button variant={primary ? 'primary' : undefined} className={`flex items-center gap-2 ${className}`} disabled={busy} onClick={run}>
        <Icon name="signIn" size={18} />
        {t.account.signInGoogle}
      </Button>
      {failed && (
        <p className="mt-3 text-bad" role="alert">
          {t.account.failed}
        </p>
      )}
    </>
  )
}
