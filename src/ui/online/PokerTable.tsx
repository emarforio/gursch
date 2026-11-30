import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Card } from '../../domain/game/cards'
import { fromSeat } from '../../domain/game/engine'
import type { PublicGame } from '../../domain/game/engine'
import type { Trick } from '../../domain/game/trick'
import { resolveRound } from '../../domain/scoring'
import { useT } from '../../i18n'
import { Icon } from '../components/Icon'
import { CardFace, CardTag } from './CardFace'
import type { CardSize } from './CardFace'

type Props = {
  game: PublicGame
  /** This player's id when seated, so they sit at the bottom. Null for someone watching. */
  me: string | null
  nameOf: (uid: string) => string
  emojiOf: (uid: string) => string
}

/** Whose move the game is waiting for, when it is one player's: the turn in a trick, or the starter choosing the first trade. */
export function turnOf(game: PublicGame): string | null {
  if (game.phase === 'play') return game.trick?.turnId ?? null
  if (game.phase === 'firstTrade') return game.leaderId
  return null
}

/** Who starts: the starter of the trick being played, or before play the player who starts the round. */
function starterOf(game: PublicGame): string | null {
  if (game.phase === 'over') return null
  return game.phase === 'play' && game.trick ? game.trick.starterId : game.leaderId
}

/** The face-up cards of the deal, while they are still shown. */
const faceUpOf = (game: PublicGame, id: string): Card | undefined => (game.phase === 'over' ? undefined : game.faceUp?.[id])

/** A point on an ellipse around the middle of the table, as CSS percentages. `rx` and `ry` are percent of the table. */
function at(angle: number, rx: number, ry: number) {
  return { left: `${50 + rx * Math.cos(angle)}%`, top: `${50 + ry * Math.sin(angle)}%` }
}

/**
 * The players seated round a card table, clockwise, with this player at the
 * bottom. The cards each player puts into a trick lie on the felt in front of
 * them. Between tricks the last trick stays on the table, faded except for the
 * cards that took it, until the next card is played. Tapping a player shows
 * everything they have played this round.
 */
export function PokerTable({ game, me, nameOf, emojiOf }: Props) {
  const t = useT()
  const [viewing, setViewing] = useState<string | null>(null)
  const order = me ? fromSeat(game.seats, me) : game.seats
  const crowded = order.length > 6
  const size: CardSize = crowded ? 'xs' : 'sm'
  // Cards lie between each seat and the deck: close to the middle, clear of the name tags.
  const [spotX, spotY] = crowded ? [18, 24] : [13, 19]

  const current = game.phase === 'play' ? game.trick : null
  const between = current !== null && current.required === 0
  // The cards on the table: the trick being played, or the one just finished.
  const shown = game.phase === 'over' || between ? game.lastTrick : current
  const faded = between
  const turn = turnOf(game)
  const seatAt = (i: number) => at(Math.PI / 2 + (i * 2 * Math.PI) / order.length, 36, 43)
  const outcome = game.phase === 'over' && game.result ? resolveRound(game.seats, game.result.scores, game.result.lastTrickLeaderId) : null

  // The turn marker takes the size of the seat it sits behind, which grows with what the seat shows.
  const box = useRef<HTMLDivElement>(null)
  const seats = useRef(new Map<string, HTMLElement>())
  const [mark, setMark] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
  useLayoutEffect(() => {
    const seat = turn ? seats.current.get(turn) : undefined
    const table = box.current
    if (!seat || !table) return setMark(null)
    const measure = () => {
      const b = table.getBoundingClientRect()
      const r = seat.getBoundingClientRect()
      // Room round the seat, and above it for the "starts" tag.
      setMark({ left: r.left - b.left + r.width / 2, top: r.top - b.top + r.height / 2 - 3, width: r.width + 18, height: r.height + 24 })
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(table)
    watch.observe(seat)
    return () => watch.disconnect()
  }, [turn, game])

  return (
    <>
      <div ref={box} className="relative mx-auto mt-4 aspect-square w-full max-w-md">
        <div
          aria-hidden
          className="absolute inset-x-[14%] inset-y-[7%] rounded-[50%] border-[10px] border-felt-edge bg-felt shadow-[inset_0_0_40px_rgba(0,0,0,0.35)]"
        />
        <Deck count={game.cardsLeft} label={t.play.cardsLeft(game.cardsLeft)} />

        {/* Moves from seat to seat behind the name tags, so it is plain whose turn it is. */}
        {mark && (
          <div
            aria-hidden
            data-mine={turn === me}
            className="turn-marker absolute rounded-2xl bg-amber-300 ring-2 ring-amber-500"
            style={{ left: mark.left, top: mark.top, width: mark.width, height: mark.height }}
          />
        )}

        {order.map((id, i) => {
          const angle = Math.PI / 2 + (i * 2 * Math.PI) / order.length
          const name = id === me ? t.play.you : nameOf(id)
          const offered = game.phase === 'openTake' ? (game.open?.offered[id] ?? []) : []
          const played = shown?.plays[id] ?? []
          const cards = offered.length > 0 ? offered : played
          const took = shown?.holderId === id && played.length > 0
          const open = () => setViewing(id)
          return (
            <div key={id}>
              {cards.length > 0 && (
                <button
                  type="button"
                  onClick={open}
                  aria-label={t.play.seatPlays(name)}
                  className={`absolute flex -translate-x-1/2 -translate-y-1/2 rounded-md p-0.5 ${took && !faded && game.phase === 'play' ? 'ring-2 ring-amber-300' : ''}`}
                  style={at(angle, spotX, spotY)}
                >
                  {cards.map((c, k) => (
                    <span key={c} className={k > 0 ? (size === 'sm' ? '-ml-4.5' : '-ml-3.5') : ''}>
                      <CardFace card={c} size={size} dim={(faded && !took) || (current?.out.includes(id) ?? false)} />
                    </span>
                  ))}
                </button>
              )}
              <Seat
                id={id}
                name={name}
                emoji={emojiOf(id)}
                game={game}
                result={outcome?.winnerId === id ? 'won' : outcome?.loserId === id ? 'lost' : null}
                style={seatAt(i)}
                onOpen={open}
                seatRef={(el) => void (el ? seats.current.set(id, el) : seats.current.delete(id))}
              />
            </div>
          )
        })}
      </div>
      {viewing && <History id={viewing} name={viewing === me ? null : nameOf(viewing)} game={game} onClose={() => setViewing(null)} />}
    </>
  )
}

/** The face-down pile in the middle, with the number of cards left to draw. */
function Deck({ count, label }: { count: number; label: string }) {
  return (
    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" role="img" aria-label={label}>
      {count > 0 && (
        <span className="flex h-12 w-9 items-center justify-center rounded-md bg-felt-edge text-sm font-bold text-felt-text shadow-[2px_2px_0_var(--felt-edge),4px_4px_0_rgba(0,0,0,0.25)] ring-2 ring-card">
          {count}
        </span>
      )}
    </div>
  )
}

type SeatProps = {
  id: string
  name: string
  emoji: string
  game: PublicGame
  /** At the end of a round: whether this player won or lost it. */
  result: 'won' | 'lost' | null
  style: { left: string; top: string }
  onOpen: () => void
  seatRef: (el: HTMLButtonElement | null) => void
}

/** A player's place at the table: avatar, name, cards in hand or score, and what everyone can see. */
function Seat({ id, name, emoji, game, result, style, onOpen, seatRef }: SeatProps) {
  const t = useT()
  const trick = game.phase === 'play' ? game.trick : null
  const turn = turnOf(game) === id
  const started = trick !== null && trick.required > 0
  const score = game.phase === 'over' ? game.result?.scores[id] : undefined
  const faceUp = faceUpOf(game, id)
  const out = started && trick.out.includes(id)
  const holds = started && trick.holderId === id
  const pill = 'absolute rounded-full bg-amber-300 px-1.5 text-[10px] leading-4 font-bold whitespace-nowrap text-black'

  return (
    <button
      ref={seatRef}
      type="button"
      onClick={onOpen}
      aria-label={t.play.seatPlays(name)}
      aria-current={turn ? 'step' : undefined}
      className={`absolute flex w-max max-w-22 -translate-x-1/2 -translate-y-1/2 flex-col items-center rounded-xl px-2 pt-0.5 pb-1 text-center shadow-md ${
        turn ? 'bg-accent text-accent-text' : 'bg-surface text-text ring-1 ring-black/10'
      }`}
      style={style}
    >
      {starterOf(game) === id && <span className={`${pill} -top-2.5`}>{t.play.starts}</span>}
      {result && (
        <span aria-hidden className="absolute -top-4 -right-4 text-3xl leading-none drop-shadow">
          {result === 'won' ? '👑' : '😢'}
        </span>
      )}
      {result && <span className="sr-only">{result === 'won' ? t.play.wonRound : t.play.lostRound}</span>}
      {emoji && (
        <span aria-hidden className="text-xl leading-6">
          {emoji}
        </span>
      )}
      <span className="max-w-full truncate text-sm font-semibold">{name}</span>
      <span className={`tabular text-[11px] leading-tight whitespace-nowrap ${turn ? '' : 'text-muted'}`}>
        {score !== undefined ? score : t.play.cardCount(game.handSizes[id] ?? 0)}
        {out && ` · ${t.play.out}`}
      </span>
      {faceUp !== undefined && (
        <span className="mt-0.5 flex justify-center">
          <CardTag card={faceUp} />
        </span>
      )}
      {turn && <span className="sr-only">{t.play.theirTurn}</span>}
      {/* The outline round the cards on the table shows this; the text is for screen readers. */}
      {holds && <span className="sr-only">{t.play.holds}</span>}
    </button>
  )
}

type HistoryProps = { id: string; name: string | null; game: PublicGame; onClose: () => void }

/** Every trick of the round so far as one player played it, in a dialog. `name` is null for this player. */
function History({ id, name, game, onClose }: HistoryProps) {
  const t = useT()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current?.showModal(), [])

  const rows: { label: string; trick: Trick }[] = game.tricks.map((trick, i) => ({ label: t.play.trickNumber(i + 1), trick }))
  if (game.phase === 'play' && game.trick && (game.trick.plays[id]?.length ?? 0) > 0) rows.push({ label: t.play.thisTrick, trick: game.trick })
  const faceUp = faceUpOf(game, id)

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current.close()}
      aria-labelledby="history-title"
      className="m-auto max-h-[80vh] w-[min(24rem,calc(100%-2rem))] rounded-2xl bg-surface p-0 text-text backdrop:bg-black/50"
    >
      <div className="p-4">
        <h2 id="history-title" className="text-lg font-bold">
          {name === null ? t.play.historyYou : t.play.historyTitle(name)}
        </h2>
        {rows.length === 0 ? (
          <p className="mt-3 text-muted">{t.play.nothingPlayed}</p>
        ) : (
          <ol className="mt-3 divide-y divide-line">
            {rows.map(({ label, trick }) => (
              <li key={label} className="flex items-center gap-3 py-2">
                <span className="w-20 shrink-0 text-sm text-muted">{label}</span>
                <span className="flex flex-wrap gap-1">
                  {(trick.plays[id] ?? []).map((c: Card) => (
                    <CardFace key={c} card={c} size="sm" />
                  ))}
                </span>
                <span className="ml-auto text-sm font-medium">
                  {trick.holderId === id && trick.turnId === null ? t.play.tookIt : trick.out.includes(id) ? t.play.out : ''}
                </span>
              </li>
            ))}
          </ol>
        )}
        {faceUp !== undefined && (
          <p className="mt-3 flex flex-wrap items-center gap-1 text-sm text-muted">
            {t.play.faceUp}:
            <CardTag card={faceUp} />
          </p>
        )}
        <form method="dialog" className="mt-4">
          <button className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-sunken font-medium">
            <Icon name="close" size={18} />
            {t.play.close}
          </button>
        </form>
      </div>
    </dialog>
  )
}
