import { useState } from 'react'
import type { FormEvent } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { firebaseConfigured } from '../../data/config'
import { signIn, useStore } from '../../data/store'
import { useT } from '../../i18n'
import { BottomBar } from '../components/BottomBar'
import { Button } from '../components/Button'
import { Icon } from '../components/Icon'
import { MAX_NAME } from '../components/SeatingEditor'
import { EmojiPicker } from '../online/EmojiPicker'
import { saveEmoji, savedEmoji, savedGame, saveName, savedName } from '../online/useLobby'

/** A one-line text field. In a row it shares the width; alone it is as wide as a short name needs. */
const field = 'h-11 min-w-0 rounded-lg bg-surface px-3 outline-none ring-1 ring-line focus:ring-2 focus:ring-accent'

/**
 * Online play starts with a choice: host a game or join one. Hosting asks a
 * signed-out player to sign in before anything else; joining only needs the
 * code, as the lobby asks for a name and avatar itself. The choice is kept in
 * the URL so that the back button returns to it.
 */
export function OnlinePage() {
  const t = useT()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const as = params.get('as')
  const mode = as === 'host' || as === 'join' ? as : null
  const user = useStore((s) => s.user)
  // Until sign-in has settled, the create button waits instead of asking a signed-in player to sign in.
  const loading = useStore((s) => s.loading)
  const guest = !loading && !user
  const settings = useStore((s) => s.settings)
  // Untouched, the name follows the account, which may only arrive after signing in on this page.
  const [typed, setName] = useState<string | null>(() => savedName() || null)
  const name = typed ?? (user?.name.split(' ')[0] ?? '').slice(0, MAX_NAME)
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

  function choose(next: 'host' | 'join') {
    setParams({ as: next })
  }

  const header = (
    <>
      <h1 className="flex items-center gap-2 text-2xl font-bold">
        {mode && <Icon name={mode} size={26} className="text-accent" />}
        {mode === 'host' ? t.online.host : mode === 'join' ? t.online.joinGame : t.online.title}
      </h1>
      {!mode && <p className="mt-2 text-muted">{t.online.intro}</p>}
    </>
  )

  if (!mode) {
    const game = savedGame()
    return (
      <section className="flex flex-1 flex-col">
        {header}
        <div className="mt-6 grid gap-3">
          {game && (
            <button
              type="button"
              onClick={() => navigate(`/lobby/${game}`)}
              className="flex items-center gap-4 rounded-xl bg-accent p-4 text-left text-accent-text hover:opacity-90 focus-visible:ring-2 focus-visible:ring-text focus-visible:outline-none"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-lg font-semibold">{t.online.returnToGame}</span>
                <span className="mt-0.5 block text-sm opacity-85">{t.lobby.title(game)}</span>
              </span>
              <Icon name="arrow" />
            </button>
          )}
          {(['host', 'join'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => choose(m)}
              className="flex items-center gap-4 rounded-xl bg-surface p-4 text-left ring-1 ring-line hover:bg-sunken focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
            >
              <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-accent text-accent-text">
                <Icon name={m} size={26} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-lg font-semibold">{m === 'host' ? t.online.host : t.online.joinGame}</span>
                <span className="mt-0.5 block text-sm text-muted">{m === 'host' ? t.online.hostNote : t.online.joinNote}</span>
              </span>
              <Icon name="forward" className="text-muted" />
            </button>
          ))}
        </div>
      </section>
    )
  }

  // Back through history when the choice was made here, so that the choice is not stacked twice.
  function goBack() {
    if (location.key === 'default') setParams({}, { replace: true })
    else navigate(-1)
  }

  const back = (
    <Button variant="quiet" size="sm" className="-ml-3 mb-2 flex items-center gap-1 self-start" onClick={goBack}>
      <Icon name="back" size={18} />
      {t.common.back}
    </Button>
  )

  if (mode === 'join') {
    return (
      <section className="flex flex-1 flex-col">
        {back}
        {header}
        <form onSubmit={join} className="mt-6">
          <label className="block font-semibold" htmlFor="online-code">
            {t.online.code}
          </label>
          <div className="mt-2 flex gap-2">
            <input
              id="online-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoFocus
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              className={`${field} flex-1 tracking-widest uppercase`}
            />
            <Button type="submit" variant="primary" className="flex items-center gap-2" disabled={!code.trim()}>
              {t.online.join}
              <Icon name="arrow" size={18} />
            </Button>
          </div>
        </form>
      </section>
    )
  }

  return (
    <section className="flex flex-1 flex-col">
      {back}
      {header}

      {guest ? (
        <>
          <p className="mt-4 text-muted">{t.online.signInToCreate}</p>
          <Button
            variant="primary"
            className="mt-4 flex h-13 w-full max-w-xs items-center justify-center gap-2 text-lg"
            disabled={working}
            onClick={signInToCreate}
          >
            <Icon name="signIn" />
            {t.account.signInGoogle}
          </Button>
        </>
      ) : (
        !loading && (
          <>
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

            {failed && (
              <p className="mt-4 text-bad" role="alert">
                {t.online.failed}
              </p>
            )}

            <BottomBar>
              <Button
                variant="primary"
                className="flex h-13 w-full items-center justify-center gap-2 text-lg"
                disabled={!trimmed || working}
                onClick={create}
              >
                {!working && <Icon name="plus" />}
                {working ? t.online.working : t.online.create}
              </Button>
            </BottomBar>
          </>
        )
      )}
    </section>
  )
}
