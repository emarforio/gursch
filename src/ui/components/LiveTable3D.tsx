import { lazy, Suspense } from 'react'
import { currentDeal, sessionTotals } from '../../domain/session'
import type { Session, SessionPlayer } from '../../domain/types'
import { useT } from '../../i18n'
import { fmtMoney, fmtSigned } from '../format'
import { EmoteBubbles } from '../online/Emotes'
import type { Shown } from '../online/Emotes'
import { Table3DBoundary } from '../table3d/choice'
import { onBoard, seatAt } from '../table3d/types'
import type { Scene3D } from '../table3d/types'

const Canvas3D = lazy(() => import('../table3d/Canvas3D'))

type Props = { session: Session; person: (id: string) => SessionPlayer; emotes: Shown }

/** The same as the wide `LiveTable`, in 3D: everyone's balance, the cards of the last round, and the next deal printed on the felt. */
export function LiveTable3D({ session, person, emotes }: Props) {
  const t = useT()
  const order = session.seats
  const totals = sessionTotals(session)
  const last = session.rounds.at(-1)
  const ended = session.endedAt !== undefined
  const deal = currentDeal(session)

  const print = ended ? ['', t.common.ended] : [t.shared.nextRound(session.rounds.length + 1), `${t.common.cards(deal)} ${t.shared.each}`]
  if (last) {
    print.push(`${person(last.loserId).name} ${t.common.owes} ${person(last.winnerId).name} ${fmtMoney(last.amount)}`)
    if (last.finish > 1) print.push(t.common.finishes(last.finish))
  }

  const scene: Scene3D = {
    seats: order.map((id) => {
      const score = last?.scores[id]
      const p = person(id)
      const balance = totals[id]?.balance ?? 0
      return {
        id,
        plate: { name: p.name, picture: p.avatar, state: 'plain' },
        money: balance,
        // Between rounds everyone holds as many cards as they are about to get.
        held: ended ? 0 : deal,
        front: last && score !== undefined ? [{ face: last.finish === 1 ? `v${score}` : `s${score}` }] : [],
        exit: 'discard',
        dealt: true,
        lead: last?.winnerId === id,
      }
    }),
    own: null,
    turn: null,
    piles: null,
    print,
  }

  return (
    <Table3DBoundary>
      <Suspense
        fallback={
          <p className="absolute inset-0 grid place-items-center rounded-2xl bg-[#15100c] text-felt-text" role="status">
            {t.table3d.loading}
          </p>
        }
      >
        <Canvas3D scene={scene}>
          <p className="sr-only">{print.filter(Boolean).join('. ')}</p>
          {order.length === 0 && <p className="absolute inset-0 grid place-items-center text-felt-text">{t.shared.nobodySeated}</p>}
          {order.map((id, i) => {
            const score = last?.scores[id]
            const result = last?.winnerId === id ? 'won' : last?.loserId === id ? 'lost' : null
            return (
              <div key={id} className="pointer-events-none absolute" style={onBoard(i)}>
                {result && (
                  <span aria-hidden className="color-emoji absolute -top-4 -right-4 text-3xl leading-none drop-shadow">
                    {result === 'won' ? '👑' : '😢'}
                  </span>
                )}
                <span className="sr-only">
                  {person(id).name} {fmtSigned(totals[id]?.balance ?? 0)} {result && (result === 'won' ? t.play.wonRound : t.play.lostRound)}
                  {last && score !== undefined && ` ${t.shared.lastCard(last.finish === 1 ? (t.common.faceCards[score] ?? String(score)) : String(score))}`}
                </span>
              </div>
            )
          })}
          <EmoteBubbles shown={emotes} seats={order} nameOf={(id) => person(id).name} place={seatAt} big />
        </Canvas3D>
      </Suspense>
    </Table3DBoundary>
  )
}
