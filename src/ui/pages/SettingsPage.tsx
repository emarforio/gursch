import { useRef, useState } from 'react'
import { backupFileName, exportBackup, parseBackup } from '../../data/backup'
import { firebaseConfigured } from '../../data/config'
import { importLocal, markImport, pendingImport } from '../../data/migrate'
import { deleteAccount, localRepo, signOut, snapshotOf, SYNC_UNREACHABLE, useStore } from '../../data/store'
import { isOwn } from '../../domain/session'
import { setLanguageChoice, useLanguage, useT } from '../../i18n'
import type { LanguageChoice } from '../../i18n'
import { Avatar } from '../components/Avatar'
import { Button } from '../components/Button'
import { Segmented } from '../components/Controls'
import { SignInButton } from '../components/SignInButton'
import { Flag } from '../components/Flag'
import { Icon } from '../components/Icon'
import type { IconName } from '../components/Icon'
import { MAX_NAME } from '../../domain/game/lobby'
import { displayName } from '../me'
import { setThemeChoice, useTheme } from '../theme'
import type { ThemeChoice } from '../theme'
import { setKeepAwake, useKeepAwake, wakeLockSupported } from '../wakeLock'

/** A section heading with an icon, so the sections can be told apart when skimming. */
function Heading({ icon, children, first = false }: { icon: IconName; children: React.ReactNode; first?: boolean }) {
  return (
    <h2 className={`${first ? 'mt-5' : 'mt-8 mb-2'} flex items-center gap-2 font-semibold`}>
      <Icon name={icon} className="text-muted" />
      {children}
    </h2>
  )
}

/** Room for an icon before a button's label. */
const withIcon = 'flex items-center gap-2'

export function useImport() {
  const user = useStore((s) => s.user)
  const loading = useStore((s) => s.loading)
  const repo = useStore((s) => s.repo)
  const players = useStore((s) => s.players)
  const sessions = useStore((s) => s.sessions)
  const settings = useStore((s) => s.settings)
  const local = snapshotOf(localRepo)
  if (!user || loading || !local) return null
  const account = { players, sessions, settings }
  const pending = pendingImport(local, account)
  return {
    uid: user.uid,
    players: pending.players.length,
    sessions: pending.sessions.length,
    run: () => {
      const done = importLocal(local, account, repo)
      markImport(user.uid, 'done')
      return done
    },
  }
}

/** Everything that is about the app rather than a game: the account, language, screen, backup and deleting data. */
export function SettingsPage() {
  const user = useStore((s) => s.user)
  const syncError = useStore((s) => s.syncError)
  const pending = useImport()
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [copied, setCopied] = useState<{ players: number; sessions: number } | null>(null)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setFailed(false)
    try {
      await action()
    } catch (e) {
      const code = (e as { code?: string }).code
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  const syncMessage = syncError === SYNC_UNREACHABLE ? t.account.unreachable : syncError

  return (
    <section>
      <h1 className="text-2xl font-bold">{t.nav.settings}</h1>

      <Heading icon="signIn" first>
        {t.account.title}
      </Heading>

      {!firebaseConfigured ? (
        <p className="mt-2 text-muted">{t.account.notConfigured}</p>
      ) : user ? (
        <>
          <div className="mt-2 flex items-center gap-3 rounded-xl bg-surface p-3">
            <Avatar name={user.name || t.account.signedIn} avatar={user.photo} size={44} />
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{user.name || t.account.signedIn}</div>
              <div className="truncate text-sm text-muted">{user.email}</div>
            </div>
          </div>
          <DisplayName />
          <p className="mt-3 text-muted">{t.account.synced}</p>
          {syncMessage && (
            <p className="mt-3 text-bad" role="alert">
              {t.account.syncProblem(syncMessage)}
            </p>
          )}

          {pending && pending.players + pending.sessions > 0 && (
            <div className="mt-5 rounded-xl bg-surface p-3">
              <p>{t.account.notInAccount(pending.players, pending.sessions)}</p>
              <Button className={`mt-3 ${withIcon}`} onClick={() => setCopied(pending.run())}>
                <Icon name="copy" size={18} />
                {t.account.copy}
              </Button>
            </div>
          )}
          {copied && (
            <p className="mt-3 text-good" role="status">
              {t.account.copied(copied.players, copied.sessions)}
            </p>
          )}

          <Button className={`mt-6 ${withIcon}`} disabled={busy} onClick={() => run(signOut)}>
            <Icon name="leave" size={18} />
            {t.account.signOut}
          </Button>
          <p className="mt-2 text-sm text-muted">{t.account.afterSignOut}</p>
        </>
      ) : (
        <>
          <p className="mt-2 text-muted">{t.account.noAccountNeeded}</p>
          <SignInButton className="mt-3" />
          {syncMessage && (
            <p className="mt-3 text-bad" role="alert">
              {syncMessage}
            </p>
          )}
        </>
      )}
      {failed && (
        <p className="mt-3 text-bad" role="alert">
          {t.account.failed}
        </p>
      )}

      <LanguagePicker />
      <ThemePicker />
      {wakeLockSupported && <ScreenSetting />}
      <Backup />
      {firebaseConfigured && <DeleteAccount />}
      {!user && <ClearDevice />}
    </section>
  )
}

function LanguagePicker() {
  const t = useT()
  const choice = useLanguage((s) => s.choice)
  return (
    <>
      <Heading icon="globe">{t.language.title}</Heading>
      <Segmented<LanguageChoice>
        label={t.language.title}
        value={choice}
        onChange={setLanguageChoice}
        options={[
          { value: 'auto', label: t.language.automatic, icon: <Icon name="globe" size={16} /> },
          // Each language is named in itself, so it can be found from the other one.
          { value: 'en', label: 'English', icon: <Flag country="gb" /> },
          { value: 'sv', label: 'Svenska', icon: <Flag country="se" /> },
        ]}
      />
      <p className="mt-2 text-sm text-muted">{t.language.note}</p>
    </>
  )
}

function ThemePicker() {
  const t = useT()
  const choice = useTheme((s) => s.choice)
  return (
    <>
      <Heading icon="auto">{t.theme.title}</Heading>
      <Segmented<ThemeChoice>
        label={t.theme.title}
        value={choice}
        onChange={setThemeChoice}
        options={[
          { value: 'auto', label: t.language.automatic, icon: <Icon name="auto" size={16} /> },
          { value: 'light', label: t.theme.light, icon: <Icon name="sun" size={16} /> },
          { value: 'dark', label: t.theme.dark, icon: <Icon name="moon" size={16} /> },
        ]}
      />
      <p className="mt-2 text-sm text-muted">{t.theme.note}</p>
    </>
  )
}

function ScreenSetting() {
  const t = useT()
  const on = useKeepAwake((s) => s.on)
  return (
    <>
      <Heading icon="screen">{t.screen.title}</Heading>
      <label className="flex items-center gap-3">
        <input type="checkbox" className="h-5 w-5 accent-(--accent)" checked={on} onChange={(e) => setKeepAwake(e.target.checked)} />
        <span>
          {t.screen.keepAwake}
          <span className="block text-sm text-muted">{t.screen.note}</span>
        </span>
      </label>
    </>
  )
}

/** Deletes the account and its data, optionally keeping a copy on this device. Shows the outcome after sign-out too. */
function DeleteAccount() {
  const t = useT()
  const user = useStore((s) => s.user)
  const [keepCopy, setKeepCopy] = useState(true)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<BackupResult | null>(null)

  async function run() {
    setAsking(false)
    setBusy(true)
    setResult(null)
    try {
      const kept = await deleteAccount(keepCopy)
      const text = kept.players + kept.sessions > 0 ? t.account.deletedKept(kept.players, kept.sessions) : t.account.deleted
      setResult({ tone: 'good', text })
    } catch (e) {
      const code = (e as { code?: string }).code
      if (code === 'auth/user-mismatch') setResult({ tone: 'bad', text: t.account.deleteWrongAccount })
      else if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setResult({ tone: 'bad', text: t.account.deleteFailed })
      }
    } finally {
      setBusy(false)
    }
  }

  const outcome = result && (
    <p className={`mt-3 ${result.tone === 'good' ? 'text-good' : 'text-bad'}`} role={result.tone === 'good' ? 'status' : 'alert'}>
      {result.text}
    </p>
  )
  if (!user) return outcome

  return (
    <>
      <Heading icon="trash">{t.account.deleteTitle}</Heading>
      <p className="text-muted">{t.account.deleteNote}</p>
      <label className="mt-3 flex items-center gap-3">
        <input type="checkbox" className="h-5 w-5 accent-(--accent)" checked={keepCopy} onChange={(e) => setKeepCopy(e.target.checked)} />
        <span>{t.account.keepCopy}</span>
      </label>
      {asking ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="destructive" className={withIcon} onClick={run}>
            <Icon name="trash" size={18} />
            {t.account.deleteConfirm}
          </Button>
          <Button onClick={() => setAsking(false)}>{t.common.cancel}</Button>
        </div>
      ) : (
        <Button variant="destructive" className={`mt-3 ${withIcon}`} disabled={busy} onClick={() => setAsking(true)}>
          <Icon name="trash" size={18} />
          {t.account.delete}
        </Button>
      )}
      {outcome}
    </>
  )
}

/** The name others know the user by, and the one used when they add themselves to a game. */
function DisplayName() {
  const t = useT()
  const user = useStore((s) => s.user)!
  const settings = useStore((s) => s.settings)
  const players = useStore((s) => s.players)
  const repo = useStore((s) => s.repo)
  const current = displayName(user, settings)
  const [draft, setDraft] = useState(current)
  const clean = draft.trim()

  function save(e: React.FormEvent) {
    e.preventDefault()
    if (!clean || clean === current) return
    repo.saveSettings({ ...settings, displayName: clean })
    // The user's own player follows, unless they have given it a name of its own.
    for (const p of players) if (p.uid === user.uid && p.name === current) repo.savePlayer({ ...p, name: clean })
    setDraft(clean)
  }

  return (
    <form onSubmit={save} className="mt-4">
      <label htmlFor="display-name" className="font-semibold">
        {t.account.displayName}
      </label>
      <div className="mt-2 flex gap-2">
        <input
          id="display-name"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={MAX_NAME}
          autoComplete="nickname"
          className="h-11 min-w-0 flex-1 rounded-lg bg-surface px-3 outline-none ring-1 ring-line focus:ring-2 focus:ring-accent"
        />
        <Button type="submit" disabled={!clean || clean === current}>
          {t.account.saveName}
        </Button>
      </div>
      <p className="mt-1 text-sm text-muted">{t.account.displayNameNote}</p>
    </form>
  )
}

/** Signed out: deletes the players and sessions saved on this device. Language and screen choices stay. */
function ClearDevice() {
  const t = useT()
  const players = useStore((s) => s.players.length)
  const sessions = useStore((s) => s.sessions.length)
  const [asking, setAsking] = useState(false)
  const [cleared, setCleared] = useState(false)

  if (players + sessions === 0) {
    return cleared ? (
      <p className="mt-8 text-good" role="status">
        {t.account.cleared}
      </p>
    ) : null
  }

  return (
    <>
      <Heading icon="trash">{t.account.clearTitle}</Heading>
      <p className="text-muted">{t.account.clearNote(players, sessions)}</p>
      {asking ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant="destructive"
            className={withIcon}
            onClick={() => {
              localRepo.clear()
              setAsking(false)
              setCleared(true)
            }}
          >
            <Icon name="trash" size={18} />
            {t.account.clearConfirm}
          </Button>
          <Button onClick={() => setAsking(false)}>{t.common.cancel}</Button>
        </div>
      ) : (
        <Button variant="destructive" className={`mt-3 ${withIcon}`} onClick={() => setAsking(true)}>
          <Icon name="trash" size={18} />
          {t.account.clear}
        </Button>
      )}
    </>
  )
}

type BackupResult = { tone: 'good' | 'bad'; text: string }

/** Saves the active data to a JSON file and adds the records of such a file back. */
function Backup() {
  const t = useT()
  const user = useStore((s) => s.user)
  const repo = useStore((s) => s.repo)
  const players = useStore((s) => s.players)
  const sessions = useStore((s) => s.sessions)
  const settings = useStore((s) => s.settings)
  const fileRef = useRef<HTMLInputElement>(null)
  const [result, setResult] = useState<BackupResult | null>(null)
  // Games other people hosted are theirs, so they are not part of this user's backup.
  const own = sessions.filter((s) => isOwn(s, user?.uid ?? null))
  const data = { players, sessions, settings }

  function download() {
    const url = URL.createObjectURL(new Blob([exportBackup({ ...data, sessions: own })], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = backupFileName()
    link.click()
    URL.revokeObjectURL(url)
    setResult(null)
  }

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    let backup: ReturnType<typeof parseBackup>
    try {
      backup = parseBackup(await file.text())
    } catch {
      backup = 'damaged'
    }
    if (typeof backup === 'string') return setResult({ tone: 'bad', text: t.backup[backup] })
    const added = importLocal(backup, data, repo)
    setResult(
      added.players + added.sessions > 0
        ? { tone: 'good', text: t.backup.imported(added.players, added.sessions) }
        : { tone: 'good', text: t.backup.nothingNew },
    )
  }

  return (
    <>
      <Heading icon="download">{t.backup.title}</Heading>
      <p className="text-muted">{user ? t.backup.noteAccount : t.backup.noteDevice}</p>
      <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" tabIndex={-1} aria-hidden onChange={pick} />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button className={withIcon} onClick={download} disabled={players.length + own.length === 0}>
          <Icon name="download" size={18} />
          {t.backup.export}
        </Button>
        <Button className={withIcon} onClick={() => fileRef.current?.click()}>
          <Icon name="upload" size={18} />
          {t.backup.import}
        </Button>
      </div>
      <p className="mt-2 text-sm text-muted">{t.backup.importNote}</p>
      {result && (
        <p className={`mt-3 ${result.tone === 'good' ? 'text-good' : 'text-bad'}`} role={result.tone === 'good' ? 'status' : 'alert'}>
          {result.text}
        </p>
      )}
    </>
  )
}
