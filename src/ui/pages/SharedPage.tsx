import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { firebaseConfigured } from '../../data/config'
import { currentDeal, sessionTotals } from '../../domain/session'
import { computeStats } from '../../domain/stats'
import type { Session, SessionPlayer } from '../../domain/types'
import { useT } from '../../i18n'
import { Avatar } from '../components/Avatar'
import { LineChart, seriesColor } from '../components/Charts'
import { LiveTable } from '../components/LiveTable'
import { ScoreTable } from '../components/ScoreTable'
import { SettleUp } from '../components/SettleUp'
import { fmtMoney, fmtPercent, fmtSigned, peopleOf } from '../format'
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
  const stats = computeStats([session])
  const order = session.players.map((p) => p.id)
  const panel = 'rounded-xl bg-surface'

  return (
    <section className="flex flex-col">
      {/* On a wall screen this part is exactly the height of the window, less the app's header and padding. */}
      <div className="flex flex-col gap-4 wall:h-[calc(100dvh-5.5rem)]">
        <header className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 className="text-2xl font-bold">{session.name}</h1>
          <p className="text-muted">
            {!ended && <span aria-hidden className="live-dot mr-2 inline-block h-2.5 w-2.5 rounded-full bg-good" />}
            {t.shared.played(rounds)} · {ended ? t.common.ended : t.shared.live}
          </p>
        </header>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 wall:min-h-0 wall:flex-1 wall:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]">
          <div className="wall:relative wall:min-h-0 wall:[container-type:size]">
            <LiveTable session={session} person={person} wide={wall} />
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
                <div className={`${panel} flex flex-col p-3 wall:h-full [@container_(max-height:16rem)]:hidden`}>
                  <h2 className="mb-2 font-semibold">{t.common.moneyOverTime}</h2>
                  <LineChart
                    fill={wall}
                    series={stats.timeline.ids.map((pid) => {
                      let value = 0
                      return {
                        id: pid,
                        name: person(pid).name,
                        color: seriesColor(order.indexOf(pid)),
                        values: [0, ...stats.timeline.points.map((p) => (value = p[pid] ?? value))],
                      }
                    })}
                  />
                </div>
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

/** Everyone in the session, best balance first, with wins, losses and how often they won. */
function Standings({ session, person }: { session: Session; person: (id: string) => SessionPlayer }) {
  const t = useT()
  const totals = sessionTotals(session)
  const order = session.players.map((p) => p.id)
  const ids = Object.keys(totals).sort(
    (a, b) => totals[b]!.balance - totals[a]!.balance || totals[b]!.wins - totals[a]!.wins || order.indexOf(a) - order.indexOf(b),
  )
  // Players level on money share a place. Losses are left out on a narrow screen to leave room for the names.
  const place = (id: string) => 1 + ids.filter((other) => totals[other]!.balance > totals[id]!.balance).length
  // The number columns are as narrow as their contents, so the names get the rest.
  const num = 'w-px whitespace-nowrap px-2 py-1.5 text-right tabular'

  return (
    <div className="rounded-xl bg-surface">
      <h2 className="px-3 pt-3 pb-1 font-semibold">{t.shared.standings}</h2>
      <table className="w-full">
        <thead>
          <tr className="text-sm text-muted">
            <th scope="col" className="py-1.5 pl-3 text-left font-medium">
              <span aria-hidden>#</span>
              <span className="sr-only">{t.shared.rank}</span>
            </th>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">
              {t.shared.player}
            </th>
            <th scope="col" className={`${num} font-medium`}>
              {t.table.wins}
            </th>
            <th scope="col" className={`${num} hidden font-medium sm:table-cell`}>
              {t.table.losses}
            </th>
            <th scope="col" className={`${num} font-medium`}>
              {t.shared.winRate}
            </th>
            <th scope="col" className={`${num} pr-3 font-medium`}>
              {t.table.balance}
            </th>
          </tr>
        </thead>
        <tbody>
          {ids.map((id) => {
            const p = person(id)
            const x = totals[id]!
            return (
              <tr key={id} className="border-t border-line">
                <td className="py-1.5 pl-3 text-muted tabular">{place(id)}</td>
                <th scope="row" className="max-w-0 px-2 py-1.5 text-left font-semibold">
                  <span className="flex min-w-0 items-center gap-2">
                    <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: seriesColor(order.indexOf(id)) }} />
                    {/* On a narrow screen the name needs the room more. */}
                    <span className="hidden sm:block">
                      <Avatar name={p.name} avatar={p.avatar} size={26} />
                    </span>
                    <span className="truncate">{p.name}</span>
                  </span>
                </th>
                <td className={num}>{x.wins}</td>
                <td className={`${num} hidden sm:table-cell`}>{x.losses}</td>
                <td className={`${num} text-muted`}>{fmtPercent(x.wins, x.rounds)}</td>
                <td className={`${num} pr-3 text-lg font-bold ${x.balance > 0 ? 'text-good' : x.balance < 0 ? 'text-bad' : 'text-muted'}`}>
                  {fmtSigned(x.balance)}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
