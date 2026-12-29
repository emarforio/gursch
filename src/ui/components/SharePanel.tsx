import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { firebaseConfigured } from '../../data/config'
import { useStore } from '../../data/store'
import type { Session } from '../../domain/types'
import { useT } from '../../i18n'
import { titleOf } from '../format'
import { Button } from './Button'
import { Icon } from './Icon'

/** The link to the live view of a shared session, and what can be done with it. Without `onStop` it cannot be taken back. */
export function ShareLink({ session, onStop }: { session: Session; onStop?: () => void }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  const url = `${window.location.origin}/s/${session.id}`

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard is unavailable. The link is shown and can be selected by hand.
    }
  }

  async function send() {
    try {
      await navigator.share({ title: `Gursch: ${titleOf(session)}`, url })
    } catch {
      // The share sheet was dismissed.
    }
  }

  return (
    <>
      <p className="mt-1 text-muted">{t.share.anyoneCan}</p>
      <p className="mt-3 select-all break-all rounded-lg bg-bg px-3 py-2 text-sm">{url}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="primary" className="flex items-center gap-1.5" onClick={copy}>
          <Icon name={copied ? 'check' : 'copy'} size={16} />
          {copied ? t.share.copied : t.share.copyLink}
        </Button>
        {typeof navigator.share === 'function' && (
          <Button size="sm" className="flex items-center gap-1.5" onClick={send}>
            <Icon name="share" size={16} />
            {t.share.send}
          </Button>
        )}
        {/* A new tab, so the scores being kept stay open. */}
        <a
          href={`/s/${session.id}`}
          target="_blank"
          rel="noopener"
          className="flex h-9 items-center gap-1.5 rounded-lg bg-sunken px-3 text-sm font-medium"
        >
          <Icon name="watch" size={16} />
          {t.share.open}
        </a>
        {onStop && (
          <Button size="sm" className="flex items-center gap-1.5" onClick={onStop}>
            <Icon name="close" size={16} />
            {t.share.stop}
          </Button>
        )}
      </div>
    </>
  )
}

/**
 * Turns live sharing of a session on and off and shows the link to send.
 * `bare` leaves out the panel's own box, for use inside the share dialog.
 */
export function SharePanel({ session, bare = false }: { session: Session; bare?: boolean }) {
  const user = useStore((s) => s.user)
  const repo = useStore((s) => s.repo)
  const t = useT()
  if (!firebaseConfigured) return null

  return (
    <div className={bare ? '' : 'mt-6 rounded-xl bg-surface p-3'}>
      {!bare && <h2 className="font-semibold">{t.share.title}</h2>}
      {!user ? (
        <p className="mt-1 text-muted">
          <Link to="/settings" className="text-accent underline">
            {t.share.signIn}
          </Link>{' '}
          {t.share.signInRest}
        </p>
      ) : session.ownerUid !== user.uid ? (
        <p className="mt-1 text-muted">{t.share.deviceOnly}</p>
      ) : !session.shared ? (
        <>
          <p className="mt-1 text-muted">{t.share.anyoneCan}</p>
          <Button className="mt-3 flex items-center gap-2" onClick={() => repo.patchSession(session, { shared: true })}>
            <Icon name="share" size={18} />
            {t.share.create}
          </Button>
        </>
      ) : (
        <ShareLink session={session} onStop={() => repo.patchSession(session, { shared: false })} />
      )}
    </div>
  )
}

/** Sharing in a dialog, so the link can be had from the game without leaving it. */
export function ShareDialog({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const t = useT()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current?.showModal(), [])
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current.close()}
      aria-labelledby="share-title"
      className="m-auto max-h-[80vh] w-[min(28rem,calc(100%-2rem))] rounded-2xl bg-surface p-0 text-text backdrop:bg-black/50"
    >
      <div className="p-4">
        <h2 id="share-title" className="text-lg font-bold">
          {t.share.title}
        </h2>
        {children}
        <form method="dialog" className="mt-4">
          <button className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-sunken font-medium">
            <Icon name="close" size={18} />
            {t.play.close}
          </button>
        </form>
      </div>
    </dialog>
  )
}
