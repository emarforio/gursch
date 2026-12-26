import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useStore } from '../../data/store'
import { isOwn, matchesSearch, sessionTotals } from '../../domain/session'
import type { Player, Session } from '../../domain/types'
import { useT } from '../../i18n'
import { Icon } from '../components/Icon'
import { Segmented } from '../components/Controls'
import { dateBeside, fmtDate, fmtSigned, peopleOf, titleOf } from '../format'
import { StatsView } from './StatsPage'

export function SessionList({ sessions, players }: { sessions: Session[]; players: Player[] }) {
  const t = useT()
  return (
    <ul className="divide-y divide-line rounded-xl bg-surface">
      {sessions.map((s) => {
        const person = peopleOf(s, players)
        const totals = sessionTotals(s)
        const best = Object.entries(totals).sort((a, b) => b[1].balance - a[1].balance)[0]
        const rounds = s.rounds.length
        return (
          <li key={s.id}>
            <Link to={`/session/${s.id}`} className="block px-3 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2 font-semibold">
                  {/* A pulsing dot, the same as on the live view, marks a game still being played. */}
                  {!s.endedAt && <span aria-hidden className="live-dot h-2.5 w-2.5 shrink-0 rounded-full bg-good" />}
                  <span className="truncate">{titleOf(s)}</span>
                </span>
                <span className="shrink-0 text-sm text-muted">
                  {t.common.rounds(rounds)}
                  {s.lobby !== undefined && ` · ${t.history.online}`}
                  {!s.endedAt && (
                    <>
                      {' · '}
                      <span className="font-medium text-good">{t.history.inProgress}</span>
                    </>
                  )}
                </span>
              </div>
              <div className="mt-0.5 flex items-baseline justify-between gap-3 text-sm text-muted">
                <span className="truncate">
                  {dateBeside(s)}
                  {s.players.map((p) => person(p.id).name).join(', ')}
                </span>
                {best && best[1].balance > 0 && (
                  <span className="shrink-0">
                    {person(best[0]).name} <span className="tabular text-good">{fmtSigned(best[1].balance)}</span>
                  </span>
                )}
              </div>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

type View = 'sessions' | 'stats'
type Games = 'all' | 'own'

/** Past and current sessions, and the stats across them, as two views of one page. */
export function HistoryPage() {
  const all = useStore((s) => s.sessions)
  const players = useStore((s) => s.players)
  const uid = useStore((s) => s.user?.uid ?? null)
  const t = useT()
  const [params, setParams] = useSearchParams()
  const view: View = params.get('view') === 'stats' ? 'stats' : 'sessions'
  // The choice is only offered when there are games hosted by someone else.
  const othersToo = all.some((s) => !isOwn(s, uid))
  const games: Games = othersToo && params.get('games') === 'own' ? 'own' : 'all'
  const search = params.get('q') ?? ''
  const sessions = all.filter((s) => {
    if (games === 'own' && !isOwn(s, uid)) return false
    const person = peopleOf(s, players)
    return matchesSearch(search, [s.name, fmtDate(s.createdAt), ...s.players.map((p) => person(p.id).name)])
  })
  const show = (v: View, g: Games, q = search) =>
    // Each letter typed replaces the address, so the back button leaves the page.
    setParams({ ...(v === 'stats' ? { view: v } : {}), ...(g === 'own' ? { games: g } : {}), ...(q ? { q } : {}) }, { replace: q !== search })
  const sorted = [...sessions].sort((a, b) => b.createdAt - a.createdAt)
  return (
    <section>
      <h1 className="text-2xl font-bold">{t.history.title}</h1>
      <div className="mt-4">
        <Segmented<View>
          full
          label={t.history.view}
          value={view}
          // Switching views starts the stats over all sessions again.
          onChange={(v) => show(v, games)}
          options={[
            { value: 'sessions', label: t.history.sessions, icon: <Icon name="flag" size={18} /> },
            { value: 'stats', label: t.nav.stats, icon: <Icon name="stats" size={18} /> },
          ]}
        />
      </div>
      {othersToo && (
        <div className="mt-2">
          <Segmented<Games>
            full
            label={t.history.games}
            value={games}
            onChange={(g) => show(view, g)}
            options={[
              { value: 'all', label: t.history.allGames },
              { value: 'own', label: t.history.ownGames },
            ]}
          />
        </div>
      )}
      {all.length > 1 && (
        <input
          type="search"
          value={search}
          onChange={(e) => show(view, games, e.target.value)}
          placeholder={t.history.search}
          aria-label={t.history.search}
          className="mt-3 h-11 w-full rounded-lg bg-surface px-3 outline-none ring-1 ring-line focus:ring-2 focus:ring-accent"
        />
      )}
      {search.trim() && sessions.length === 0 ? (
        <p className="mt-4 text-muted" role="status">
          {t.history.noMatch}
        </p>
      ) : view === 'stats' ? (
        <StatsView sessions={sessions} />
      ) : sorted.length === 0 ? (
        <p className="mt-4 text-muted">{t.history.none}</p>
      ) : (
        <div className="mt-4">
          <SessionList sessions={sorted} players={players} />
        </div>
      )}
    </section>
  )
}

/** The old stats address, kept so links and bookmarks still work. */
export function StatsRedirect() {
  const [params] = useSearchParams()
  const session = params.get('session')
  return <Navigate replace to={`/history?view=stats${session ? `&session=${encodeURIComponent(session)}` : ''}`} />
}
