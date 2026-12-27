import { currentDeal, sessionTotals } from '../../domain/session'
import type { Round, Session, SessionPlayer } from '../../domain/types'
import { useT } from '../../i18n'
import { fmtMoney, fmtSigned } from '../format'
import { EmoteBubbles } from '../online/Emotes'
import type { Shown } from '../online/Emotes'
import { Avatar } from './Avatar'
import { Felt, onEllipse, seatAngle } from './Felt'

type Props = {
  session: Session
  person: (id: string) => SessionPlayer
  /** Laid out for a wide landscape screen, with what is happening written on the felt. */
  wide: boolean
  /** What the players of an online game are emoting. */
  emotes: Shown
}

/**
 * A session at a card table, like the online game: the players in seating
 * order with their balance, and the cards they finished the last round on
 * lying in front of them. The winner of that round has a crown and the loser a
 * sad face. The middle of the table shows the next deal.
 */
export function LiveTable({ session, person, wide, emotes }: Props) {
  const t = useT()
  const order = session.seats
  const crowded = order.length > 6
  const totals = sessionTotals(session)
  const last = session.rounds.at(-1)
  const ended = session.endedAt !== undefined
  // A wide table has more room between the seats and the middle, where the text goes.
  const felt = wide ? 'inset-x-[8%] inset-y-[11%]' : 'inset-x-[14%] inset-y-[7%]'
  const [seatX, seatY] = wide ? [41, 38] : [36, 43]
  const [spotX, spotY] = wide ? (crowded ? [28, 22] : [25, 19]) : crowded ? [18, 24] : [13, 19]

  return (
    <div
      className={
        wide
          ? 'absolute inset-0 m-auto h-[min(100cqh,66.7cqw)] w-[min(100cqw,150cqh)]'
          : 'relative mx-auto aspect-square w-full max-w-md'
      }
    >
      <Felt inset={felt} />

      {wide ? (
        <Middle session={session} last={last} person={person} />
      ) : (
        !ended && <Deck count={currentDeal(session)} label={`${t.shared.nextRound(session.rounds.length + 1)}: ${t.common.cards(currentDeal(session))} ${t.shared.each}`} />
      )}

      {order.length === 0 && <p className="absolute inset-0 grid place-items-center text-felt-text">{t.shared.nobodySeated}</p>}

      {order.map((id, i) => {
        const angle = seatAngle(i, order.length)
        const p = person(id)
        const score = last?.scores[id]
        const balance = totals[id]?.balance ?? 0
        const result = last?.winnerId === id ? 'won' : last?.loserId === id ? 'lost' : null
        return (
          <div key={id}>
            {last && score !== undefined && (
              <span className="absolute -translate-x-1/2 -translate-y-1/2" style={onEllipse(angle, spotX, spotY)}>
                <ScoreCard value={score} finish={last.finish} size={wide ? 'lg' : crowded ? 'xs' : 'sm'} />
              </span>
            )}
            <div
              className={`absolute flex w-max -translate-x-1/2 -translate-y-1/2 flex-col items-center rounded-xl bg-surface text-center text-text shadow-md ring-1 ring-black/10 ${
                wide ? 'px-3 pt-1.5 pb-1' : 'px-2 pt-1 pb-0.5'
              }`}
              style={onEllipse(angle, seatX, seatY)}
            >
              {result && (
                <span aria-hidden className={`absolute leading-none drop-shadow ${wide ? '-top-5 -right-5 text-4xl' : '-top-4 -right-4 text-3xl'}`}>
                  {result === 'won' ? '👑' : '😢'}
                </span>
              )}
              <Avatar name={p.name} avatar={p.avatar} size={wide ? 44 : 28} />
              {/* Never cut off: a long name goes over two lines instead.
                  Truncating clipped short names such as "Erik" in some browsers. */}
              <span className={`font-semibold text-balance wrap-anywhere ${wide ? 'mt-0.5 max-w-36 text-base leading-tight' : p.name.length > 12 ? 'max-w-22 text-xs leading-3.5 tracking-tight' : 'text-sm whitespace-nowrap'}`}>{p.name}</span>
              <span className={`tabular leading-tight font-bold ${wide ? 'text-xl' : 'text-xs'} ${balance > 0 ? 'text-good' : balance < 0 ? 'text-bad' : 'text-muted'}`}>
                {fmtSigned(balance)}
              </span>
              {result && <span className="sr-only">{result === 'won' ? t.play.wonRound : t.play.lostRound}</span>}
              {last && score !== undefined && <span className="sr-only">{t.shared.lastCard(last.finish === 1 ? (t.common.faceCards[score] ?? String(score)) : String(score))}</span>}
            </div>
          </div>
        )
      })}
      <EmoteBubbles shown={emotes} seats={order} nameOf={(id) => person(id).name} place={(i) => onEllipse(seatAngle(i, order.length), seatX, seatY)} big={wide} />
    </div>
  )
}

/** The face-down pile in the middle, showing how many cards each player gets next. */
function Deck({ count, label }: { count: number; label: string }) {
  return (
    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" role="img" aria-label={label}>
      <span className="flex h-12 w-9 items-center justify-center rounded-md bg-felt-edge text-sm font-bold text-felt-text shadow-[2px_2px_0_var(--felt-edge),4px_4px_0_rgba(0,0,0,0.25)] ring-2 ring-card">
        {count}
      </span>
    </div>
  )
}

/** On a wide table: the next round and its deal, and who paid whom in the last one. */
function Middle({ session, last, person }: { session: Session; last: Round | undefined; person: (id: string) => SessionPlayer }) {
  const t = useT()
  const ended = session.endedAt !== undefined
  return (
    <div className="absolute top-1/2 left-1/2 w-[34%] -translate-x-1/2 -translate-y-1/2 text-center text-felt-text">
      {ended ? (
        <p className="text-2xl font-bold">{t.common.ended}</p>
      ) : (
        <>
          <p className="text-sm font-medium tracking-wide uppercase opacity-85">{t.shared.nextRound(session.rounds.length + 1)}</p>
          <p className="text-3xl font-bold">
            {t.common.cards(currentDeal(session))} {t.shared.each}
          </p>
        </>
      )}
      {last && (
        <p className="mt-2 text-sm">
          {t.shared.lastRound} <span className="font-semibold">{person(last.loserId).name}</span> {t.common.owes}{' '}
          <span className="font-semibold">{person(last.winnerId).name}</span> <span className="tabular font-bold">{fmtMoney(last.amount)}</span>
          {last.finish > 1 && <span> · {t.common.finishes(last.finish)}</span>}
        </p>
      )}
    </div>
  )
}

const cardBoxes = {
  lg: 'h-16 w-12 rounded-lg text-3xl',
  sm: 'h-12 w-9 rounded-md text-lg',
  xs: 'h-9 w-6.5 rounded text-sm',
}

/**
 * The card a player finished the last round on, or their sum on a multi-card
 * finish. Only the value was recorded, so it is drawn without a suit.
 */
function ScoreCard({ value, finish, size }: { value: number; finish: number; size: keyof typeof cardBoxes }) {
  const t = useT()
  return (
    <span aria-hidden className={`tabular flex items-center justify-center bg-card font-bold text-card-text shadow-sm ring-1 ring-black/15 ${cardBoxes[size]}`}>
      {finish === 1 ? t.common.card(value) : value}
    </span>
  )
}
