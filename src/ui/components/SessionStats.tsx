import { sessionTotals } from '../../domain/session'
import { computeStats } from '../../domain/stats'
import type { Session, SessionPlayer } from '../../domain/types'
import { useT } from '../../i18n'
import { fmtPercent, fmtSigned } from '../format'
import { Avatar } from './Avatar'
import { LineChart, seriesColor } from './Charts'
import { Fold } from './Fold'

/**
 * The standings and the money chart of a session, shown both to people
 * watching a shared session and to the players at an online table.
 */

/** `foldable` lets a player fold it away. The shared view does not, as nobody touches a screen on the wall. */
type Props = { session: Session; person: (id: string) => SessionPlayer; foldable?: boolean }

/** Each player's balance after every round, as a chart. */
export function MoneyChart({ session, person, fill = false, foldable = false, className = '' }: Props & { fill?: boolean; className?: string }) {
  const t = useT()
  const stats = computeStats([session])
  const order = session.players.map((p) => p.id)
  return (
    <Fold id={foldable ? 'chart' : undefined} title={t.common.moneyOverTime} heading="px-3 pt-3 pb-2" className={`flex flex-col rounded-xl bg-surface ${className}`}>
      <div className="flex min-h-0 flex-1 flex-col px-3 pb-3">
        <LineChart
          fill={fill}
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
    </Fold>
  )
}

/** Everyone in the session, best balance first, with wins, losses and how often they won. */
export function Standings({ session, person, foldable = false }: Props) {
  const t = useT()
  const totals = sessionTotals(session)
  const order = session.players.map((p) => p.id)
  const ids = Object.keys(totals).sort(
    (a, b) => totals[b]!.balance - totals[a]!.balance || totals[b]!.wins - totals[a]!.wins || order.indexOf(a) - order.indexOf(b),
  )
  // Players level on money share a place. Losses are left out where the table is narrow, on a phone or in a column, and the win rate too where it is narrower than that, to leave room for the names.
  const place = (id: string) => 1 + ids.filter((other) => totals[other]!.balance > totals[id]!.balance).length
  // The number columns are as narrow as their contents, so the names get the rest.
  const num = 'w-px whitespace-nowrap px-2 py-1.5 text-right tabular'

  return (
    <Fold id={foldable ? 'standings' : undefined} title={t.shared.standings} heading="px-3 pt-3 pb-2" className="@container rounded-xl bg-surface">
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
            <th scope="col" className={`${num} hidden font-medium @md:table-cell`}>
              {t.table.losses}
            </th>
            <th scope="col" className={`${num} hidden font-medium @min-[20.5rem]:table-cell`}>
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
                <th scope="row" className="w-full max-w-0 px-2 py-1.5 text-left font-semibold">
                  <span className="flex min-w-0 items-center gap-2">
                    <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: seriesColor(order.indexOf(id)) }} />
                    {/* In a narrow table the name needs the room more. */}
                    <span className="hidden @md:block">
                      <Avatar name={p.name} avatar={p.avatar} size={26} />
                    </span>
                    <span className={`min-w-0 leading-tight break-words ${p.name.length > 12 ? 'text-sm' : ''}`}>{p.name}</span>
                  </span>
                </th>
                <td className={num}>{x.wins}</td>
                <td className={`${num} hidden @md:table-cell`}>{x.losses}</td>
                <td className={`${num} hidden text-muted @min-[20.5rem]:table-cell`}>{fmtPercent(x.wins, x.rounds)}</td>
                <td className={`${num} pr-3 text-lg font-bold ${x.balance > 0 ? 'text-good' : x.balance < 0 ? 'text-bad' : 'text-muted'}`}>
                  {fmtSigned(x.balance)}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </Fold>
  )
}
