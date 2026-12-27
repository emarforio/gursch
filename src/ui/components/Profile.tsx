import { useRef, useState } from 'react'
import { toAvatar } from '../../data/image'
import type { Settings } from '../../data/repository'
import { useStore } from '../../data/store'
import { MAX_NAME } from '../../domain/game/lobby'
import type { Player } from '../../domain/types'
import { useT } from '../../i18n'
import { Avatar } from './Avatar'
import { Button } from './Button'
import { LengthHint } from './LengthHint'

/**
 * The user's display name and picture. They are only ever what is entered
 * here: nothing is taken from the account used to sign in.
 */
export function Profile({ uid }: { uid: string }) {
  const t = useT()
  const settings = useStore((s) => s.settings)
  const players = useStore((s) => s.players)
  const repo = useStore((s) => s.repo)
  const [draft, setDraft] = useState(settings.displayName ?? '')
  const [error, setError] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const clean = draft.trim()

  /** Saves the profile. The user's own player follows, unless it has been given a name or picture of its own. */
  function save(next: Settings) {
    repo.saveSettings(next)
    for (const p of players) {
      if (p.uid !== uid) continue
      const { avatar: _old, ...rest } = p
      const name = p.name === settings.displayName ? (next.displayName ?? p.name) : p.name
      const avatar = p.avatar === settings.avatar ? next.avatar : p.avatar
      const player: Player = { ...rest, name, ...(avatar ? { avatar } : {}) }
      if (player.name !== p.name || player.avatar !== p.avatar) repo.savePlayer(player)
    }
  }

  function saveName(e: React.FormEvent) {
    e.preventDefault()
    if (!clean || clean === settings.displayName) return
    save({ ...settings, displayName: clean })
    setDraft(clean)
  }

  async function pickPicture(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      save({ ...settings, avatar: await toAvatar(file) })
      setError(false)
    } catch {
      setError(true)
    }
  }

  function removePicture() {
    const { avatar: _removed, ...rest } = settings
    save(rest)
  }

  return (
    <div className="mt-2 rounded-xl bg-surface p-3">
      <div className="flex items-center gap-3">
        <Avatar name={settings.displayName ?? ''} avatar={settings.avatar} size={56} />
        <input ref={fileRef} type="file" accept="image/*" className="hidden" tabIndex={-1} aria-hidden onChange={pickPicture} />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => fileRef.current?.click()}>
            {settings.avatar ? t.players.changePicture : t.players.addPicture}
          </Button>
          {settings.avatar && (
            <Button size="sm" onClick={removePicture}>
              {t.players.removePicture}
            </Button>
          )}
        </div>
      </div>
      {error && (
        <p className="mt-2 text-sm text-bad" role="alert">
          {t.players.pictureError}
        </p>
      )}
      <form onSubmit={saveName} className="mt-4">
        <label htmlFor="display-name" className="font-semibold">
          {t.account.displayName}
        </label>
        <div className="mt-2 flex gap-2">
          <input
            id="display-name"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={MAX_NAME}
            autoComplete="off"
            className="h-11 min-w-0 flex-1 rounded-lg bg-bg px-3 outline-none ring-1 ring-line focus:ring-2 focus:ring-accent"
          />
          <Button type="submit" disabled={!clean || clean === settings.displayName}>
            {t.account.saveName}
          </Button>
        </div>
        <LengthHint value={draft} max={MAX_NAME} />
        <p className="mt-1 text-sm text-muted">{t.account.displayNameNote}</p>
      </form>
      <p className="mt-3 text-sm text-muted">{t.account.privacyNote}</p>
    </div>
  )
}
