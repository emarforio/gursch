import { tieBreaks } from '../../domain/scoring'
import type { Scores } from '../../domain/types'
import { useT } from '../../i18n'

type Props = {
  seats: string[]
  scores: Scores
  /** The player who started the last trick, from whom closeness is counted. */
  leaderId: string
  nameOf: (id: string) => string
}

/** Who won or lost a round on a tie-break, and why. Nothing when there was no tie. */
export function TieBreak({ seats, scores, leaderId, nameOf }: Props) {
  const t = useT()
  const { low, high } = tieBreaks(seats, scores, leaderId)
  if (!low && !high) return null
  const names = (ids: string[]) => ids.map(nameOf).join(', ')
  const leader = nameOf(leaderId)
  return (
    <div className="mt-3 rounded-xl bg-surface px-3 py-2.5 ring-2 ring-amber-400">
      <h2 className="text-xs font-bold text-muted uppercase">{t.tie.title}</h2>
      {low && (
        <div className="mt-1.5">
          <p className="font-semibold">
            <span aria-hidden>👑 </span>
            {t.tie.won(nameOf(low.decidedId))}
          </p>
          <p className="text-sm text-muted">
            {t.tie.tiedLow(names(low.tied), low.score)} {low.decidedId === leaderId ? t.tie.startedLast(leader) : t.tie.closest(nameOf(low.decidedId), leader)}
          </p>
        </div>
      )}
      {high && (
        <div className="mt-1.5">
          <p className="font-semibold">
            <span aria-hidden>😢 </span>
            {t.tie.lost(nameOf(high.decidedId))}
          </p>
          <p className="text-sm text-muted">
            {t.tie.tiedHigh(names(high.tied), high.score)} {t.tie.furthest(nameOf(high.decidedId), leader)}
          </p>
        </div>
      )}
    </div>
  )
}
