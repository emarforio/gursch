import { useEffect, useState } from 'react'
import { firebaseConfigured } from '../../data/config'
import { useT } from '../../i18n'

const REPO = 'https://github.com/emarforio/gursch'

const link = 'underline underline-offset-2'

/** A commit, linking to it on GitHub. A plus means it was built with changes that are not in the commit. */
function Commit({ id }: { id: string }) {
  if (!/^[0-9a-f]{7}\+?$/.test(id)) return id
  return (
    <a href={`${REPO}/commit/${id.replace('+', '')}`} target="_blank" rel="noreferrer" className={link}>
      {id}
    </a>
  )
}

/**
 * Which build this is, for finding out what is deployed, and where the source
 * is. The app and the server function are deployed separately, so each has its own.
 */
export function Version() {
  const t = useT()
  // Null until the server has answered.
  const [server, setServer] = useState<string | null>(null)
  useEffect(() => {
    if (!firebaseConfigured) return
    let cancelled = false
    import('../../data/online')
      .then((mod) => mod.serverVersion())
      // No connection, or a function from before it could tell.
      .catch(() => t.about.unknown)
      .then((v) => !cancelled && setServer(v))
    return () => {
      cancelled = true
    }
  }, [t])

  return (
    <footer className="mt-12 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      <span>
        {t.about.app} <Commit id={__COMMIT__} />
      </span>
      {firebaseConfigured && (
        <span>
          {t.about.server} {server === null ? '…' : <Commit id={server} />}
        </span>
      )}
      <a href={REPO} target="_blank" rel="noreferrer" className={link}>
        {t.about.source}
      </a>
    </footer>
  )
}
