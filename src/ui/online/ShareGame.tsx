import { useEffect, useState } from 'react'
import type { Session } from '../../domain/types'
import { useT } from '../../i18n'
import { Button } from '../components/Button'
import { Icon } from '../components/Icon'
import { ShareDialog, ShareLink } from '../components/SharePanel'

type Props = { sessionId: string; isHost: boolean; onClose: () => void }

/**
 * The live view of an online game, which any of its players can share, with or
 * without an account. Whether it is shared is only known to the session itself,
 * not to the lobby, so it is read while the dialog is open.
 */
export function ShareGame({ sessionId, isHost, onClose }: Props) {
  const t = useT()
  // Undefined until it is known, and null when the host has deleted the game.
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    let stop = () => {}
    import('../../data/firebase')
      .then((fb) => {
        if (!cancelled) stop = fb.watchSession(sessionId, setSession, () => setFailed(true))
      })
      .catch(() => setFailed(true))
    return () => {
      cancelled = true
      stop()
    }
  }, [sessionId])

  function share(shared: boolean) {
    setFailed(false)
    import('../../data/firebase').then((fb) => fb.shareGame(sessionId, shared)).catch(() => setFailed(true))
  }

  return (
    <ShareDialog onClose={onClose}>
      {session === undefined && !failed && (
        <p className="mt-1 text-muted" role="status">
          {t.shared.loading}
        </p>
      )}
      {session === null && <p className="mt-1 text-muted">{t.share.gone}</p>}
      {session?.shared && <ShareLink session={session} onStop={isHost ? () => share(false) : undefined} />}
      {session && !session.shared && (
        <>
          <p className="mt-1 text-muted">{t.share.anyoneCan}</p>
          <Button className="mt-3 flex items-center gap-2" onClick={() => share(true)}>
            <Icon name="share" size={18} />
            {t.share.create}
          </Button>
        </>
      )}
      {failed && (
        <p className="mt-3 text-sm text-bad" role="alert">
          {t.online.failed}
        </p>
      )}
    </ShareDialog>
  )
}
