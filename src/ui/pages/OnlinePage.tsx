import { useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { firebaseConfigured } from '../../data/config'
import { signIn, useStore } from '../../data/store'
import { useT } from '../../i18n'
import { BottomBar } from '../components/BottomBar'
import { Button } from '../components/Button'
import { MAX_NAME } from '../components/SeatingEditor'
import { EmojiPicker } from '../online/EmojiPicker'
import { saveEmoji, savedEmoji, saveName, savedName } from '../online/useLobby'

/** A one-line text field. In a row it shares the width; alone it is as wide as a short name needs. */
const field = 'h-11 min-w-0 rounded-lg bg-surface px-3 outline-none ring-1 ring-line focus:ring-2 focus:ring-accent'

/** Start a lobby for an online game, or join one with a code. */
export function OnlinePage() {
  const t = useT()
  const navigate = useNavigate()
  const user = useStore((s) => s.user)
  // Until sign-in has settled, the create button waits instead of asking a signed-in player to sign in.
  const loading = useStore((s) => s.loading)
  const guest = !loading && !user
  const settings = useStore((s) => s.settings)
  const [name, setName] = useState(() => savedName() || (user?.name.split(' ')[0] ?? '').slice(0, MAX_NAME))
  const [emoji, setEmoji] = useState(savedEmoji)
  const [code, setCode] = useState('')
  const [working, setWorking] = useState(false)
  const [failed, setFailed] = useState(false)
  const trimmed = name.trim()

  if (!firebaseConfigured) {
    return (
      <section>
        <h1 className="text-2xl font-bold">{t.online.title}</h1>
        <p className="mt-2 text-muted">{t.online.notConfigured}</p>
      </section>
    )
  }

  async function create() {
    if (!trimmed) return
    setWorking(true)
    setFailed(false)
    saveName(trimmed)
    saveEmoji(emoji)
    try {
      const online = await import('../../data/online')
      const result = await online.createLobby(trimmed, emoji, settings.defaultConfig)
      if (!result.ok || !result.code) throw new Error(result.ok ? 'No code' : result.problem)
      navigate(`/lobby/${result.code}`)
    } catch {
      setFailed(true)
      setWorking(false)
    }
  }

  async function signInToCreate() {
    setWorking(true)
    try {
      await signIn()
    } catch {
      // The sign-in popup was closed.
    }
    setWorking(false)
  }

  function join(e: FormEvent) {
    e.preventDefault()
    const c = code.trim().toLowerCase()
    if (c) navigate(`/lobby/${c}`)
  }

  return (
    <section className="flex flex-1 flex-col">
      <h1 className="text-2xl font-bold">{t.online.title}</h1>
      <p className="mt-2 text-muted">{t.online.intro}</p>

      <label className="mt-6 block font-semibold" htmlFor="online-name">
        {t.online.yourName}
      </label>
      <input
        id="online-name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={MAX_NAME}
        autoComplete="nickname"
        className={`${field} mt-2 block w-full max-w-xs`}
      />

      <p className="mt-6 mb-2 font-semibold">{t.online.avatar}</p>
      <EmojiPicker value={emoji} onChange={setEmoji} />

      <form onSubmit={join} className="mt-8">
        <label className="block font-semibold" htmlFor="online-code">
          {t.online.haveCode}
        </label>
        <div className="mt-2 flex gap-2">
          <input
            id="online-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={t.online.code}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            className={`${field} flex-1`}
          />
          <Button type="submit" disabled={!code.trim()}>
            {t.online.join}
          </Button>
        </div>
      </form>

      {failed && (
        <p className="mt-4 text-bad" role="alert">
          {t.online.failed}
        </p>
      )}

      <BottomBar>
        {guest ? (
          <>
            <p className="mb-2 text-sm text-muted">{t.online.signInToCreate}</p>
            <Button variant="primary" className="h-13 w-full text-lg" disabled={working} onClick={signInToCreate}>
              {t.account.signInGoogle}
            </Button>
          </>
        ) : (
          <Button variant="primary" className="h-13 w-full text-lg" disabled={!trimmed || working || loading} onClick={create}>
            {working ? t.online.working : t.online.create}
          </Button>
        )}
      </BottomBar>
    </section>
  )
}
