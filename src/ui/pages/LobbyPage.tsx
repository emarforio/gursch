import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { firebaseConfigured } from '../../data/config'
import { sameRules } from '../../domain/game/lobby'
import type { Lobby, Member } from '../../domain/game/lobby'
import { useStore } from '../../data/store'
import { useT } from '../../i18n'
import { BottomBar } from '../components/BottomBar'
import { Button } from '../components/Button'
import { ConfirmButton } from '../components/Controls'
import { ConfigEditor, isConfigValid } from '../components/ConfigEditor'
import { RenameGame } from '../components/GameName'
import { Icon } from '../components/Icon'
import { LengthHint } from '../components/LengthHint'
import { ScoreTable } from '../components/ScoreTable'
import { MAX_NAME } from '../components/SeatingEditor'
import { SignInButton } from '../components/SignInButton'
import { SettleUp } from '../components/SettleUp'
import { EmojiPicker } from '../online/EmojiPicker'
import { RulesSummary } from '../online/Rules'
import { Table } from '../online/Table'
import { failureText, MAX_ONLINE, saveEmoji, savedEmoji, saveName, savedName, useLobby } from '../online/useLobby'

export function LobbyPage() {
  const { id = '' } = useParams()
  const t = useT()
  if (!firebaseConfigured) {
    return (
      <section>
        <h1 className="text-2xl font-bold">{t.online.title}</h1>
        <p className="mt-2 text-muted">{t.online.notConfigured}</p>
      </section>
    )
  }
  return <LobbyView key={id} code={id.toLowerCase()} />
}

function LobbyView({ code }: { code: string }) {
  const t = useT()
  const L = useLobby(code)
  const { lobby, uid } = L
  const user = useStore((s) => s.user)
  // Whoever waited here for the game to start sees the first cards being dealt.
  const waited = useRef(false)
  if (lobby?.status === 'open') waited.current = true

  if (L.load.status === 'loading') {
    return (
      <p className="text-muted" role="status">
        {t.lobby.loading}
      </p>
    )
  }
  if (L.load.status !== 'ok' || !lobby) {
    const missing = L.load.status === 'missing'
    return (
      <section>
        <h1 className="text-2xl font-bold">{missing ? t.lobby.missingTitle : t.lobby.errorTitle}</h1>
        <p className="mt-2 text-muted">{missing ? t.lobby.missingNote : t.lobby.errorNote}</p>
      </section>
    )
  }

  const names = new Map<string, string>(Object.entries(lobby.members).map(([id, m]) => [id, m.name]))
  for (const p of lobby.session?.players ?? []) if (!names.has(p.id)) names.set(p.id, p.name)
  const nameOf = (id: string) => names.get(id) ?? '?'
  const emojiOf = (id: string) => lobby.members[id]?.emoji ?? ''
  const me = uid ? lobby.members[uid] : undefined

  if (lobby.status === 'open') {
    return me && uid ? <WaitingRoom lobby={lobby} me={me} myId={uid} L={L} /> : <JoinForm lobby={lobby} code={code} L={L} />
  }

  if (lobby.status === 'playing' && lobby.game) {
    const seated = uid !== null && lobby.seats.includes(uid)
    return (
      <>
        {!seated && <p className="mb-3 rounded-lg bg-sunken px-3 py-2 text-sm">{t.lobby.watching}</p>}
        <Table
          lobby={lobby}
          game={lobby.game}
          me={seated ? uid : null}
          hand={seated ? (L.hand?.cards ?? null) : null}
          fromStart={waited.current}
          isHost={L.isHost}
          busy={L.busy}
          fresh={seated ? (L.hand?.fresh ?? []) : []}
          problem={L.problem}
          failed={L.failed}
          nameOf={nameOf}
          emojiOf={emojiOf}
          submit={(a) => void L.submit(a)}
          nextRound={() => void L.request({ op: 'next', round: lobby.round })}
          endGame={() => void L.request({ op: 'end' })}
          settings={L.isHost && <GameSettings lobby={lobby} L={L} />}
        />
      </>
    )
  }

  const session = lobby.session
  return (
    <section>
      <h1 className="text-2xl font-bold">{t.lobby.closedTitle}</h1>
      <p className="mt-2 text-muted">{session ? t.lobby.closedNote : t.lobby.neverStarted}</p>
      {me && !user && (
        <div className="mt-4 rounded-xl bg-surface p-3">
          <p className="mb-3">{t.lobby.signInToKeep}</p>
          <SignInButton />
        </div>
      )}
      {session && session.rounds.length > 0 && (
        <>
          <h2 className="mt-6 mb-2 font-semibold">{t.common.scores}</h2>
          <ScoreTable session={session} person={(id) => ({ id, name: nameOf(id) })} />
          <h2 className="mt-6 mb-2 font-semibold">{t.common.settleUp}</h2>
          <SettleUp session={session} person={(id) => ({ id, name: nameOf(id) })} />
        </>
      )}
    </section>
  )
}

/** A one-line text field. In a row it shares the width; alone it is as wide as a short name needs. */
const field = 'h-11 min-w-0 rounded-lg bg-surface px-3 outline-none ring-1 ring-line focus:ring-2 focus:ring-accent'

type Lobbied = ReturnType<typeof useLobby>

function JoinForm({ lobby, code, L }: { lobby: Lobby; code: string; L: Lobbied }) {
  const t = useT()
  const user = useStore((s) => s.user)
  const [name, setName] = useState(savedName)
  const [emoji, setEmoji] = useState(savedEmoji)
  const trimmed = name.trim()
  const full = lobby.seats.length >= MAX_ONLINE
  const taken = Object.values(lobby.members).map((m) => m.emoji)

  async function join() {
    if (!trimmed) return
    saveName(trimmed)
    saveEmoji(emoji)
    await L.request({ op: 'join', name: trimmed, emoji })
  }

  return (
    <section className="flex flex-1 flex-col">
      <h1 className="text-2xl font-bold">{lobby.name || t.lobby.joinTitle}</h1>
      <p className="mt-1 text-muted">{t.lobby.title(code)}</p>
      <label className="mt-6 block font-semibold" htmlFor="join-name">
        {t.online.yourName}
      </label>
      <input
        id="join-name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={MAX_NAME}
        autoComplete="nickname"
        className={`${field} mt-2 block w-full max-w-xs`}
      />
      <LengthHint value={name} max={MAX_NAME} />
      <p className="mt-6 mb-2 font-semibold">{t.online.avatar}</p>
      <EmojiPicker value={emoji} onChange={setEmoji} taken={taken} />
      {!user && (
        <div className="mt-6">
          <p className="mb-2 text-sm text-muted">{t.lobby.signInFirst}</p>
          <SignInButton primary={false} />
        </div>
      )}
      {full && <p className="mt-4 text-muted">{t.lobby.full(MAX_ONLINE)}</p>}
      {(L.failed || L.problem) && (
        <p className="mt-4 text-bad" role="alert">
          {L.problem ? t.play.problems[L.problem] : L.failed && failureText(t, L.failed)}
        </p>
      )}
      <BottomBar>
        <Button
          variant="primary"
          className="flex h-13 w-full items-center justify-center gap-2 text-lg"
          disabled={!trimmed || L.busy || full}
          onClick={join}
        >
          {!L.busy && <Icon name="join" />}
          {L.busy ? t.online.working : t.lobby.join}
        </Button>
      </BottomBar>
    </section>
  )
}

/**
 * The host's changes to the deal and money settings. They are sent once typing pauses, so a formula
 * can be half written without the server refusing it. `unsent` is true until then.
 */
function useConfigDraft(lobby: Lobby, L: Lobbied) {
  const [draft, setDraft] = useState(lobby.config)
  const same = sameRules(draft, lobby.config) && draft.startCards === lobby.config.startCards
  const unsent = L.isHost && isConfigValid(draft) && !same
  const sendQuietly = L.quietly
  useEffect(() => {
    if (!unsent) return
    const timer = setTimeout(() => void sendQuietly({ op: 'config', config: draft }), 600)
    return () => clearTimeout(timer)
    // Only a change of the draft restarts the wait; the send function is new on every render.
  }, [unsent, draft])
  return { draft, setDraft, unsent }
}

/** During the game: the host changes the settings for the rounds to come. The others are told by `RulesNotice`. */
function GameSettings({ lobby, L }: { lobby: Lobby; L: Lobbied }) {
  const t = useT()
  const { draft, setDraft } = useConfigDraft(lobby, L)
  return (
    <details className="mt-6 rounded-xl bg-surface">
      <summary className="cursor-pointer px-3 py-3 font-semibold">{t.common.dealAndMoney}</summary>
      <div className="border-t border-line px-3 py-4">
        <p className="mb-4 text-sm text-muted">{t.lobby.settingsNote}</p>
        <ConfigEditor config={draft} onChange={setDraft} playerCount={lobby.seats.length} />
      </div>
    </details>
  )
}

type WaitingProps = { lobby: Lobby; me: Member; myId: string; L: Lobbied }

/** Before the game: the invite link, who has joined in seating order, and the host's start button. */
function WaitingRoom({ lobby, me, myId, L }: WaitingProps) {
  const t = useT()
  const navigate = useNavigate()
  const settings = useStore((s) => s.settings)
  const repo = useStore((s) => s.repo)
  const { isHost, busy } = L
  const seats = lobby.seats.filter((id) => lobby.members[id])
  const hostName = lobby.members[lobby.hostUid]?.name ?? '?'
  const taken = Object.entries(lobby.members)
    .filter(([id]) => id !== myId)
    .map(([, m]) => m.emoji)
  const small = 'grid h-9 w-9 place-items-center rounded-lg bg-sunken disabled:opacity-40'

  const { draft, setDraft, unsent } = useConfigDraft(lobby, L)

  function move(i: number, by: number) {
    const next = [...seats]
    ;[next[i], next[i + by]] = [next[i + by]!, next[i]!]
    void L.request({ op: 'seats', seats: next })
  }

  async function leave() {
    if (await L.request({ op: 'leave', uid: myId })) navigate('/online')
  }

  /** Only the host can, and only before the game: it is gone for everyone. */
  async function close() {
    if (await L.request({ op: 'end' })) navigate('/online')
  }

  function changeEmoji(emoji: string) {
    saveEmoji(emoji)
    void L.request({ op: 'join', name: me.name, emoji })
  }

  async function start() {
    if (unsent && !(await L.quietly({ op: 'config', config: draft }))) return
    repo.saveSettings({ ...settings, defaultConfig: draft })
    await L.request({ op: 'start' })
  }

  return (
    <section className="flex flex-1 flex-col">
      <h1 className="text-2xl font-bold">{lobby.name || t.lobby.title(lobby.id)}</h1>
      {lobby.name && <p className="mt-1 text-muted">{t.lobby.title(lobby.id)}</p>}
      {isHost && (
        <div>
          <RenameGame name={lobby.name ?? ''} onSave={(name) => void L.request({ op: 'rename', name })} />
        </div>
      )}
      <Invite code={lobby.id} />

      <h2 className="mt-6 font-semibold">{t.lobby.seated}</h2>
      <p className="mt-1 mb-3 text-sm text-muted">{t.lobby.seatingNote}</p>
      <ol className="divide-y divide-line rounded-xl bg-surface">
        {seats.map((id, i) => {
          const m = lobby.members[id]!
          return (
            <li key={id} className="flex min-h-13 items-center gap-3 px-3 py-2">
              <span className="tabular w-4 text-sm text-muted">{i + 1}</span>
              <span aria-hidden className="text-2xl leading-none">
                {m.emoji}
              </span>
              <span className="min-w-0 flex-1 font-medium break-words">
                {m.name}
                {id === lobby.hostUid && <span className="ml-2 text-sm font-normal text-muted">{t.lobby.host}</span>}
                {id === myId && <span className="ml-2 text-sm font-normal text-muted">{t.lobby.you}</span>}
              </span>
              {isHost && (
                <>
                  <button className={small} disabled={i === 0 || busy} onClick={() => move(i, -1)} aria-label={t.seating.moveUp(m.name)}>
                    <Icon name="up" size={18} />
                  </button>
                  <button className={small} disabled={i === seats.length - 1 || busy} onClick={() => move(i, 1)} aria-label={t.seating.moveDown(m.name)}>
                    <Icon name="down" size={18} />
                  </button>
                  {id !== lobby.hostUid && (
                    <button className={small} disabled={busy} onClick={() => void L.request({ op: 'leave', uid: id })} aria-label={t.lobby.remove(m.name)}>
                      <Icon name="close" size={18} />
                    </button>
                  )}
                </>
              )}
            </li>
          )
        })}
      </ol>
      {seats.length >= MAX_ONLINE && <p className="mt-2 text-sm text-muted">{t.lobby.full(MAX_ONLINE)}</p>}

      <details className="mt-4 rounded-xl bg-surface">
        <summary className="cursor-pointer px-3 py-3 font-semibold">
          {t.lobby.yourAvatar} <span aria-hidden>{me.emoji}</span>
        </summary>
        <div className="border-t border-line px-3 py-4">
          <EmojiPicker value={me.emoji} onChange={changeEmoji} taken={taken} />
        </div>
      </details>

      {isHost ? (
        <details className="mt-6 rounded-xl bg-surface">
          <summary className="cursor-pointer px-3 py-3 font-semibold">{t.common.dealAndMoney}</summary>
          <div className="border-t border-line px-3 py-4">
            <ConfigEditor config={draft} onChange={setDraft} playerCount={seats.length} showStartCards />
          </div>
        </details>
      ) : (
        <div className="mt-6 rounded-xl bg-surface p-3">
          <h2 className="mb-2 font-semibold">{t.common.dealAndMoney}</h2>
          <RulesSummary config={lobby.config} players={seats.length} />
        </div>
      )}

      {isHost ? (
        <div className="mt-6 flex justify-end">
          <ConfirmButton label={t.lobby.close} icon="close" onConfirm={() => void close()} />
        </div>
      ) : (
        <Button variant="quiet" className="mt-4 flex items-center gap-2 self-start px-0" disabled={busy} onClick={leave}>
          <Icon name="leave" size={18} />
          {t.lobby.leave}
        </Button>
      )}

      <BottomBar>
        {(L.failed || L.problem) && (
          <p className="mb-2 text-sm text-bad" role="alert">
            {L.problem ? t.play.problems[L.problem] : L.failed && failureText(t, L.failed)}
          </p>
        )}
        {isHost ? (
          <>
            <Button
              variant="primary"
              className="flex h-13 w-full items-center justify-center gap-2 text-lg"
              disabled={busy || seats.length < 2 || !isConfigValid(draft)}
              onClick={start}
            >
              {seats.length >= 2 && <Icon name="start" />}
              {seats.length < 2 ? t.lobby.needTwo : t.lobby.start(seats.length)}
            </Button>
          </>
        ) : (
          <p className="text-center text-muted" role="status">
            {t.lobby.waitingForHost(hostName)}
          </p>
        )}
      </BottomBar>
    </section>
  )
}

/** The link and code to send to the others, as on the share panel. */
function Invite({ code }: { code: string }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  const url = `${window.location.origin}/lobby/${code}`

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
      await navigator.share({ title: `Gursch: ${t.lobby.title(code)}`, url })
    } catch {
      // The share sheet was dismissed.
    }
  }

  return (
    <div className="mt-4 rounded-xl bg-surface p-3">
      <p className="text-muted">{t.lobby.invite}</p>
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
      </div>
    </div>
  )
}
