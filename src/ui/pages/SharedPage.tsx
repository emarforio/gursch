import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { firebaseConfigured } from '../../data/config'
import { currentDeal } from '../../domain/session'
import type { Session } from '../../domain/types'
import { useT } from '../../i18n'
import { LiveTable } from '../components/LiveTable'
import { MoneyChart, Standings } from '../components/SessionStats'
import { ScoreTable } from '../components/ScoreTable'
import { SettleUp } from '../components/SettleUp'
import { dateBeside, fmtMoney, peopleOf, titleOf } from '../format'
import { useEmotes } from '../online/Emotes'
import { useWakeLock } from '../wakeLock'

type State = { status: 'loading' } | { status: 'missing' } | { status: 'error' } | { status: 'ok'; session: Session }

/**
 * Read-only live view of a shared session, for people following along. No sign-in needed.
 * It is also meant for a TV or a screen on the wall: on a wide landscape screen the
 * table, the standings and the money chart fill the screen without scrolling, and the
 * text grows with the screen. The round by round scores are below.
 */
export function SharedPage() {
  const { id } = useParams()
  const t = useT()
  const [state, setState] = useState<State>({ status: firebaseConfigured ? 'loading' : 'missing' })

  useEffect(() => {
    if (!firebaseConfigured || !id) return
    let cancelled = false
    let stop = () => {}
    setState({ status: 'loading' })
    import('../../data/firebase')
      .then((fb) => {
        if (cancelled) return
        stop = fb.watchSession(
          id,
          (session) => setState(session ? { status: 'ok', session } : { status: 'missing' }),
          () => setState({ status: 'error' }),
        )
      })
      .catch(() => setState({ status: 'error' }))
    return () => {
      cancelled = true
      stop()
    }
  }, [id])

  if (state.status === 'loading')
    return (
      <p className="text-muted" role="status">
        {t.shared.loading}
      </p>
    )
  if (state.status === 'error') {
    return (
      <section>
        <h1 className="text-2xl font-bold">{t.shared.errorTitle}</h1>
        <p className="mt-2 text-muted">{t.shared.errorNote}</p>
      </section>
    )
  }
  if (state.status === 'missing') {
    return (
      <section>
        <h1 className="text-2xl font-bold">{t.shared.missingTitle}</h1>
        <p className="mt-2 text-muted">{t.shared.missingNote}</p>
      </section>
    )
  }

  return <Spectate session={state.session} />
}

/** A landscape screen at least as wide as a laptop. Matches the `wall` variant in index.css. */
const WALL = '(min-width: 64rem) and (orientation: landscape)'

function useWall(): boolean {
  const [wall, setWall] = useState(() => window.matchMedia(WALL).matches)
  useEffect(() => {
    const query = window.matchMedia(WALL)
    const change = () => setWall(query.matches)
    query.addEventListener('change', change)
    return () => query.removeEventListener('change', change)
  }, [])
  return wall
}

function Spectate({ session }: { session: Session }) {
  const t = useT()
  const wall = useWall()
  useWakeLock(true)
  // Larger text on a wide screen, for reading from across the room. See `html.spectate` in index.css.
  useEffect(() => {
    document.documentElement.classList.add('spectate')
    return () => document.documentElement.classList.remove('spectate')
  }, [])

  const person = peopleOf(session, [])
  const rounds = session.rounds.length
  const last = session.rounds.at(-1)
  const ended = session.endedAt !== undefined
  const emotes = useEmotes(ended ? null : (session.lobby ?? null))
  const panel = 'rounded-xl bg-surface'

  return (
    <section className="flex flex-col">
      {/* On a wall screen this part is exactly the height of the window, less the app's header and padding. */}
      <div className="flex flex-col gap-4 wall:h-[calc(100dvh-5.5rem)]">
        <header className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 className="text-2xl font-bold">{titleOf(session)}</h1>
          <p className="text-muted">
            {!ended && <span aria-hidden className="live-dot mr-2 inline-block h-2.5 w-2.5 rounded-full bg-good" />}
            {dateBeside(session)}
            {t.shared.played(rounds)} · {ended ? t.common.ended : t.shared.live}
          </p>
        </header>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 wall:min-h-0 wall:flex-1 wall:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]">
          <div className="wall:relative wall:min-h-0 wall:[container-type:size]">
            <LiveTable session={session} person={person} wide={wall} emotes={emotes} />
          </div>

          {!wall && (
            <div className="space-y-2">
              {!ended && (
                <p className={`${panel} px-3 py-2.5`}>
                  {t.game.round(rounds + 1)}: <span className="font-semibold">{t.common.cards(currentDeal(session))}</span> {t.shared.each}
                </p>
              )}
              {last && (
                <p className={`${panel} px-3 py-2.5`}>
                  {t.shared.lastRound} <span className="font-semibold">{person(last.loserId).name}</span> {t.common.owes}{' '}
                  <span className="font-semibold">{person(last.winnerId).name}</span> <span className="tabular font-bold">{fmtMoney(last.amount)}</span>
                </p>
              )}
            </div>
          )}

          <div className="flex flex-col gap-4 wall:min-h-0">
            <Standings session={session} person={person} />
            {rounds > 0 && (
              // Takes the height the standings leave, and is left out when that is too little for a chart.
              <div className="wall:min-h-0 wall:flex-1 wall:[container-type:size]">
                <MoneyChart session={session} person={person} fill={wall} className="wall:h-full [@container_(max-height:16rem)]:hidden" />
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 wall:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]">
        <div>
          <h2 className="mb-2 font-semibold">{t.common.scores}</h2>
          <ScoreTable session={session} person={person} />
        </div>
        {rounds > 0 && (
          <div>
            <h2 className="mb-2 font-semibold">{t.common.settleUp}</h2>
            <SettleUp session={session} person={person} />
          </div>
        )}
      </div>
    </section>
  )
}
