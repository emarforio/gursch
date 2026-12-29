import { lazy, Suspense, useState } from 'react'
import { valueOf } from '../../domain/game/cards'
import type { Card } from '../../domain/game/cards'
import { discardPile, fromSeat } from '../../domain/game/engine'
import { resolveRound, tieBreaks } from '../../domain/scoring'
import { sessionTotals } from '../../domain/session'
import { useT } from '../../i18n'
import { Table3DBoundary } from '../table3d/choice'
import { aboveCardsAt, cardsAt, deckAt, discardAt, onBoard, PLAY_MS, seatAt } from '../table3d/types'
import type { Exit, Face, Scene3D } from '../table3d/types'
import { EmoteBubbles, EmoteTray, useEmotes } from './Emotes'
import { cardsInFront, History, Seat, statusOf, takenOf, tieMark, turnOf, useVotes } from './PokerTable'
import type { TableProps } from './PokerTable'
import { SetEffects, useSetEffects } from './SetEffects'

const Canvas3D = lazy(() => import('../table3d/Canvas3D'))

type Props = TableProps & {
  /** This player's cards, or null when there is no hand to show. */
  hand: Card[] | null
  selected: Card[]
  fresh: Card[]
  /** Whether a card in the hand can be picked now. */
  canPick: (card: Card) => boolean
  /** Whether a card that cannot be picked is shaded, as in a trick, and not only left alone. */
  shaded: (card: Card) => boolean
  onPick: (card: Card) => void
  /** The cards on offer to this player in an open trade, which are picked on the table. */
  offered: Card[]
  taking: Card[]
  onTake: (card: Card) => void
}

const faceOf = (card: Card): Face => `c${card}`
const cardOf = (face: Face): Card => Number(face.slice(1))

/**
 * The same table as `PokerTable`, in 3D and with this player's hand in it. The
 * names and everything written about the players are the same as on the flat
 * table, laid over the picture. The cards can also be picked with the keyboard.
 */
export function PokerTable3D(props: Props) {
  const { code, game, placed, session, me, nameOf, emojiOf, hand, selected, fresh, canPick, shaded, onPick, offered, taking, onTake } = props
  const t = useT()
  const [viewing, setViewing] = useState<string | null>(null)
  const [focus, setFocus] = useState<Card | null>(null)
  const order = me ? fromSeat(game.seats, me) : game.seats

  const current = game.phase === 'play' ? game.trick : null
  const between = current !== null && current.required === 0
  const shown = game.phase === 'over' || between ? game.lastTrick : current
  const turn = turnOf(game)
  const outcome = game.phase === 'over' && game.result ? resolveRound(game.seats, game.result.scores, game.result.lastTrickLeaderId) : null
  const ties = game.phase === 'over' && game.result ? tieBreaks(game.seats, game.result.scores, game.result.lastTrickLeaderId) : null
  const tied = ties !== null && (ties.low !== null || ties.high !== null)
  const totals = session ? sessionTotals(session) : {}
  const votes = useVotes(game)
  const emotes = useEmotes(code, me)
  const bursts = useSetEffects({ game, placed }, PLAY_MS)

  const name = (id: string) => (id === me ? t.play.you : nameOf(id))
  const played = (id: string) => (shown?.plays[id]?.length ?? 0) > 0
  const scene: Scene3D = {
    seats: order.map((id) => {
      const inTrick = (game.phase === 'play' || game.phase === 'over') && played(id)
      const offered = game.phase === 'openTake' && !takenOf(game, id)
      const exit: Exit = inTrick || offered ? 'discard' : 'hand'
      const balance = totals[id]?.balance ?? 0
      const out = current !== null && current.required > 0 && current.out.includes(id)
      return {
        id,
        held: id === me ? 0 : (game.handSizes[id] ?? 0),
        front: cardsInFront(game, shown, id).map((c) => ({ face: faceOf(c), copy: !inTrick && exit === 'hand', selected: id === me && taking.includes(c) })),
        exit,
        dealt: offered,
        plate: { name: name(id), emoji: emojiOf(id), state: turn === id ? 'turn' : out ? 'out' : 'plain' },
        money: session ? balance : null,
        // The outline waits for cards on their way.
        lead: game.phase === 'play' && placed?.playerId !== id && shown?.holderId === id && played(id),
      }
    }),
    own: me ? (hand ?? []).map((c) => ({ face: faceOf(c), selected: selected.includes(c), disabled: shaded(c), fresh: fresh.includes(c) })) : null,
    turn: turn === null ? null : order.indexOf(turn),
    piles: { deck: game.deckSize ?? game.cardsLeft, discard: discardPile(game) },
    print: [],
  }

  const label = (c: Card) => {
    const text = t.common.faceCards[valueOf(c)] ?? String(valueOf(c))
    return fresh.includes(c) ? `${text}, ${t.play.newCard}` : text
  }

  /** The cards as buttons that are not seen, for the keyboard and screen readers. The one in focus is lifted in the picture. */
  const buttons = (cards: Card[], picked: Card[], can: (c: Card) => boolean, act: (c: Card) => void) =>
    cards.map((c) => (
      <button key={c} type="button" disabled={!can(c)} aria-pressed={picked.includes(c)} aria-label={label(c)} onClick={() => act(c)} onFocus={() => setFocus(c)} onBlur={() => setFocus(null)} />
    ))

  const pile = (count: number, text: string, style: typeof deckAt, side: string) => (
    <span className={`pointer-events-none absolute rounded-full bg-black/45 px-2 text-xs leading-5 font-semibold whitespace-nowrap text-felt-text ${side}`} style={style}>
      {text} <span className="tabular">{count}</span>
    </span>
  )

  return (
    <>
      <Table3DBoundary>
        <Suspense
          fallback={
            <p className="absolute inset-0 grid place-items-center rounded-2xl bg-[#15100c] text-felt-text" role="status">
              {t.table3d.loading}
            </p>
          }
        >
          <Canvas3D
            scene={scene}
            focus={focus === null ? null : faceOf(focus)}
            onHand={(face) => canPick(cardOf(face)) && onPick(cardOf(face))}
            onFront={(seat, face) => {
              if (seat === 0 && offered.includes(cardOf(face))) onTake(cardOf(face))
              else setViewing(order[seat] ?? null)
            }}
          >
            {/* How many cards are left only matters while they are traded. */}
            {game.phase !== 'play' && game.phase !== 'over' && (
              <>
                {pile(scene.piles!.deck, t.play.deck, deckAt, '-translate-x-[62%]')}
                {pile(scene.piles!.discard, t.play.discardPile, discardAt, '-translate-x-[38%]')}
              </>
            )}
            {order.map((id, i) => {
              const cards = cardsInFront(game, shown, id)
              const taken = takenOf(game, id)
              const tag = 'pointer-events-none absolute z-1 -translate-x-1/2 -translate-y-full rounded-full px-2 text-xs leading-5 font-bold whitespace-nowrap'
              return (
                <div key={id}>
                  {taken && (
                    <span className={`${tag} ${taken.length > 0 ? 'bg-amber-300 text-black' : 'bg-surface text-text'}`} style={taken.length > 0 ? aboveCardsAt(i) : cardsAt(i)}>
                      {t.play.tookOpen(taken.length)}
                    </span>
                  )}
                  {cards.length > 4 && !taken && (
                    <span className={`${tag} tabular bg-surface text-text`} style={aboveCardsAt(i)}>
                      × {cards.length}
                    </span>
                  )}
                  <Seat
                    id={id}
                    name={name(id)}
                    emoji={emojiOf(id)}
                    game={game}
                    balance={session ? (totals[id]?.balance ?? 0) : null}
                    status={statusOf(game, id, t)}
                    vote={votes[id] ?? null}
                    result={outcome?.winnerId === id ? 'won' : outcome?.loserId === id ? 'lost' : null}
                    tie={ties && tieMark(ties, id)}
                    startedLast={tied && game.result?.lastTrickLeaderId === id}
                    style={onBoard(i)}
                    bare
                    right={false}
                    small={false}
                    minWidth={undefined}
                    onOpen={() => setViewing(id)}
                  />
                </div>
              )
            })}
            <SetEffects bursts={bursts} nameOf={nameOf} place={(id) => cardsAt(order.indexOf(id))} />
            <EmoteBubbles shown={emotes} seats={order} nameOf={nameOf} place={seatAt} />
            {me && (
              <div className="absolute right-3 bottom-3 z-20">
                <EmoteTray code={code} me={me} />
              </div>
            )}
            <div className="sr-only">
              {offered.length > 0 && (
                <div role="group" aria-label={t.play.onOffer}>
                  {buttons(offered, taking, () => true, onTake)}
                </div>
              )}
              {hand && hand.length > 0 && (
                <div role="group" aria-label={t.play.yourHand}>
                  {buttons(hand, selected, canPick, onPick)}
                </div>
              )}
            </div>
          </Canvas3D>
        </Suspense>
      </Table3DBoundary>
      {viewing && <History id={viewing} name={viewing === me ? null : nameOf(viewing)} game={game} onClose={() => setViewing(null)} />}
    </>
  )
}
