import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, RefObject } from 'react'
import { sortCards, valueOf } from '../../domain/game/cards'
import type { Card } from '../../domain/game/cards'
import { fromSeat } from '../../domain/game/engine'
import type { PublicGame } from '../../domain/game/engine'
import type { Play } from '../../domain/game/playback'
import type { Trick } from '../../domain/game/trick'
import { resolveRound, tieBreaks } from '../../domain/scoring'
import { sessionTotals } from '../../domain/session'
import type { Session } from '../../domain/types'
import { useT } from '../../i18n'
import type { Dictionary } from '../../i18n'
import { Felt, seatAngle } from '../components/Felt'
import { Icon } from '../components/Icon'
import { fmtSigned } from '../format'
import { CardFace, CardTag } from './CardFace'
import { EmoteBubbles, EmoteTray, useEmotes } from './Emotes'
import { SetEffects, useSetEffects } from './SetEffects'
import type { CardSize } from './CardFace'
import type { Flying } from './useFlights'

type Props = {
  /** The lobby, whose emotes are shown. */
  code: string
  game: PublicGame
  /** The cards being played right now, which slide in from the player. */
  placed: Play | null
  /** The cards being dealt or thrown on the discard pile right now. */
  flying: Flying[]
  /** The scores so far, for each player's balance. */
  session: Session | null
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

/** The cards a player took in an open trade, once they have picked, until the next one is suggested or play starts. */
function takenOf(game: PublicGame, id: string): Card[] | undefined {
  if (game.phase === 'openTake') return game.open?.taken?.[id]
  if (game.phase === 'openTrade') return game.lastOpen?.taken[id]
  return undefined
}

/** The cards dealt face up to a player in an open trade, for as long as they are shown: also once the player has picked. */
function offeredOf(game: PublicGame, id: string): Card[] | undefined {
  if (game.phase === 'openTake') return game.open?.offered[id]
  if (game.phase === 'openTrade') return game.lastOpen?.offered[id]
  return undefined
}

/**
 * The cards lying on the felt in front of a player, lowest first: the cards
 * dealt face up to them in an open trade, their cards in the trick, or the
 * face-up card of the deal.
 */
function cardsInFront(game: PublicGame, shown: Trick | null, id: string): Card[] {
  // All of them stay when the player has picked, as the ones they took alone look like the ones that are left.
  const offered = offeredOf(game, id)
  if (offered) return sortCards(offered)
  const played = shown?.plays[id] ?? []
  if (played.length > 0) return sortCards(played)
  const faceUp = faceUpOf(game, id)
  return faceUp === undefined ? [] : [faceUp]
}

/**
 * Where a player and their cards are, in percent of the table from its middle.
 * A seat at a side is placed by its outer edge, so that a short name leaves
 * more room for cards and a long one stays on the screen.
 */
type Place = { side: 'left' | 'right' | null; seat: Point; cards: Point }
type Point = readonly [x: number, y: number]

/**
 * The places for each number of players: how far down this player's cards lie,
 * how far up those of the player opposite, and the players at the left side from
 * the bottom up, with how far down each is and how far out their cards lie. The
 * right side mirrors the left. The cards at the sides are level with the names.
 * Found by trying positions for the fewest overlaps between cards, seats and
 * piles, on a phone and on a large table, with one to four cards side by side.
 */
const LAYOUTS: Record<number, { own: number; opposite?: number; sides: readonly (readonly [y: number, cardX: number])[] }> = {
  2: { own: 25, opposite: -25, sides: [] },
  3: { own: 26, sides: [[-21.5, 12]] },
  4: { own: 24, opposite: -25.5, sides: [[0, 15]] },
  5: { own: 27, sides: [[14, 16], [-19.5, 12]] },
  6: { own: 27, opposite: -27.5, sides: [[13, 16], [-13, 16]] },
  7: { own: 27.5, sides: [[15.5, 16], [-7.5, 16], [-31, 9.5]] },
  8: { own: 25, opposite: -24.5, sides: [[23, 17], [-1, 16], [-24, 17]] },
}

/** With nine or ten there is no room for that, so they sit in an oval with the cards further in. Counted like the sides above. */
const OVAL_CARDS: Record<number, readonly Point[]> = {
  9: [[0, 28], [-14, 17], [-14, 5], [-16, -7], [-8.5, -25]],
  10: [[0, 29], [-12.5, 19.5], [-14, 6.5], [-14, -7.5], [-12.5, -19.5], [0, -29]],
}

/** The distance of the seats opposite each other from the middle, and for an oval to the sides. */
const SEAT_X = 36
const SEAT_Y = 43

/** The place of the nth of `count` players, counted clockwise from the bottom. */
function placeOf(i: number, count: number): Place {
  const left = i <= count / 2
  // The same place on the left side.
  const n = left ? i : count - i
  const mirror = ([x, y]: Point): Point => [left ? x : -x, y]
  const layout = LAYOUTS[count]
  if (!layout) {
    const angle = seatAngle(i, count)
    const cards = (OVAL_CARDS[count] ?? OVAL_CARDS[10]!)[n] ?? [0, 0]
    return { side: null, seat: [SEAT_X * Math.cos(angle), SEAT_Y * Math.sin(angle)], cards: mirror(cards) }
  }
  if (n === 0) return { side: null, seat: [0, SEAT_Y], cards: [0, layout.own] }
  const side = layout.sides[n - 1]
  if (!side) return { side: null, seat: [0, -SEAT_Y], cards: [0, layout.opposite ?? 0] }
  const [y, cardX] = side
  return { side: left ? 'left' : 'right', seat: mirror([-SEAT_X, y]), cards: mirror([-cardX, y]) }
}

/** Half the width of the felt at a height, both in percent of the table. */
const feltAt = (y: number) => SEAT_X * Math.sqrt(Math.max(0, 1 - (y / SEAT_Y) ** 2))

/** The position of a seat. At a side its outer edge follows the felt, with room for the seat where the table is small, but never comes close to the edge of the screen. */
function seatStyle({ side, seat }: Place): CSSProperties {
  if (!side) return { ...fromMiddle(seat), transform: 'translate(-50%, -50%)' }
  const edge = `max(${50 - feltAt(seat[1])}cqw - max(22cqw, 6.25rem), -1 * var(--seat-out), 50cqw - 50vw + 10px)`
  return { [side]: edge, top: `${50 + seat[1]}%`, transform: 'translateY(-50%)' }
}

/** How far a card lies over the one before it, which shows its value. Two characters, such as 10, need more room. */
function overlap(size: CardSize, before: string): string {
  const wide = before.length > 1
  if (size === 'md') return wide ? '-ml-4.5' : '-ml-6'
  if (size === 'sm') return wide ? '-ml-3.5' : '-ml-4.5'
  return wide ? '-ml-2.5' : '-ml-3.5'
}

/**
 * More than four cards, as in a large set or open trade, lie closer together, so
 * that the row stays clear of the seats and the other cards. The fewer players,
 * the more room there is.
 */
function squeeze(size: CardSize, count: number, players: number): CSSProperties | undefined {
  if (count <= 4) return undefined
  const row = players === 2 ? '42cqw' : players <= 6 ? '20cqw' : '15cqw'
  const card = { lg: '3.5rem', md: '3rem', sm: '2.25rem', xs: '1.625rem' }[size]
  return { marginLeft: `min(-0.875rem, calc((${row} - ${card}) / ${count - 1} - ${card}))` }
}

const fromMiddle = ([x, y]: Point): CSSProperties => ({ left: `${50 + x}%`, top: `${50 + y}%` })

/** Whether the table is wider than on a phone, so that more large cards fit, and whether it is so wide that they can be larger still. */
function useRoom(box: RefObject<HTMLElement | null>): { roomy: boolean; spacious: boolean } {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const table = box.current
    if (!table) return
    const measure = () => setWidth(table.clientWidth)
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(table)
    return () => watch.disconnect()
  }, [box])
  return { roomy: width >= 420, spacious: width >= 590 }
}

/**
 * How far a card has to slide to its spot, from the player's seat, or from the
 * hand below the table for this player's own. In percent of the table's width,
 * which is as wide as it is high.
 */
function slideFrom({ seat, cards }: Place, own: boolean): CSSProperties {
  const x = own ? 0 : seat[0] - cards[0]
  const y = own ? 60 : seat[1] - cards[1]
  return { '--slide-x': `${x}cqw`, '--slide-y': `${y}cqw` } as CSSProperties
}

/** How far the middles of the deck and the discard pile are from the middle of the table. See `Piles`. */
const DECK_Y = '-30px'
const DISCARD_Y = '19px'

/** A card dealt face up slides from the deck to its spot in front of the player. */
const dealtStyle = ({ delay }: Flying, { cards: [x, y] }: Place): CSSProperties =>
  ({ '--slide-x': `${-x}cqw`, '--slide-y': `calc(${-y}cqw + ${DECK_Y})`, animationDelay: `${delay}ms` }) as CSSProperties

/** A card flying from the deck to a player's seat, or from there to the discard pile. This player's own go to and from the hand below the table. */
function flightStyle({ kind, delay }: Flying, { seat }: Place, own: boolean): CSSProperties {
  const [x, y] = own ? [0, 60] : seat
  const path =
    kind === 'deal'
      ? { ...fromMiddle([x, y]), '--slide-x': `${-x}cqw`, '--slide-y': `calc(${-y}cqw + ${DECK_Y})` }
      : { left: '50%', top: `calc(50% + ${DISCARD_Y})`, '--slide-x': `${x}cqw`, '--slide-y': `calc(${y}cqw - ${DISCARD_Y})` }
  return { ...path, animationDelay: `${delay}ms` } as CSSProperties
}

type Status = { kind: 'todo' | 'wait' | 'done'; label: string }

type Vote = 'up' | 'down'

type TieMark = 'won' | 'lost' | 'tied'

function tieMark({ low, high }: ReturnType<typeof tieBreaks>, id: string): TieMark | null {
  // Everyone can share one score, so who it decided for comes before who shared it.
  if (low?.decidedId === id) return 'won'
  if (high?.decidedId === id) return 'lost'
  return low?.tied.includes(id) || high?.tied.includes(id) ? 'tied' : null
}

/** How long a thumb up or down stays by a player who has just agreed to or refused an open trade. */
const VOTE_SHOWN_MS = 2000

/**
 * Players who have just agreed to (up) or refused (down) a suggested open
 * trade, each shown for a moment. Worked out from how the game changes, so
 * opening the page shows nothing.
 */
function useVotes(game: PublicGame): Record<string, Vote> {
  const prev = useRef<PublicGame | null>(null)
  const count = useRef(0)
  const [votes, setVotes] = useState<Record<string, { vote: Vote; n: number }>>({})
  useEffect(() => {
    const before = prev.current
    prev.current = game
    if (!before) return
    const found: Record<string, Vote> = {}
    const was = before.open?.accepted ?? []
    // The one who suggests it agrees by suggesting; their seat shows the suggestion instead.
    if (game.open) for (const id of game.open.accepted) if (!was.includes(id) && id !== game.open.proposerId) found[id] = 'up'
    if (game.refusedBy && game.refusedBy !== before.refusedBy) found[game.refusedBy] = 'down'
    if (Object.keys(found).length === 0) return
    const n = ++count.current
    setVotes((v) => ({ ...v, ...Object.fromEntries(Object.entries(found).map(([id, vote]) => [id, { vote, n }])) }))
    // Not cleared when the game changes again, or a quick next move would leave the thumb up for good.
    setTimeout(() => setVotes((v) => Object.fromEntries(Object.entries(v).filter(([, x]) => x.n !== n))), VOTE_SHOWN_MS)
  }, [game])
  return Object.fromEntries(Object.entries(votes).map(([id, x]) => [id, x.vote]))
}

/**
 * Where a player is in a step that everyone takes at once: still to choose,
 * agree or say they are ready, or done. Null outside those steps.
 */
function statusOf(game: PublicGame, id: string, t: Dictionary): Status | null {
  const chosen = game.chosen.includes(id)
  switch (game.phase) {
    case 'firstDiscard':
      if ((game.dealt ?? []).includes(id)) return { kind: 'done', label: t.play.statusTraded }
      return chosen ? { kind: 'wait', label: t.play.statusWaitingCards } : { kind: 'todo', label: t.play.statusChoosing }
    case 'openTrade':
      return game.ready.includes(id) ? { kind: 'done', label: t.play.statusReady } : { kind: 'todo', label: t.play.statusNotReady }
    case 'openVote':
      return game.open?.accepted.includes(id) ? { kind: 'done', label: t.play.statusAgreed } : { kind: 'todo', label: t.play.statusDeciding }
    case 'openTake':
      return chosen ? { kind: 'done', label: t.play.statusTraded } : { kind: 'todo', label: t.play.statusChoosing }
    default:
      return null
  }
}

/**
 * The players seated round a card table, clockwise, with this player at the
 * bottom, each with their balance. The cards each player puts into a trick lie
 * on the felt in front of them. Between tricks the last trick stays on the
 * table, with the cards that took it outlined, until the next card is played.
 * In the middle are the deck and the discard pile. Tapping a player shows
 * everything they have played this round.
 */
export function PokerTable({ code, game, placed, flying, session, me, nameOf, emojiOf }: Props) {
  const t = useT()
  const [viewing, setViewing] = useState<string | null>(null)
  const order = me ? fromSeat(game.seats, me) : game.seats
  const box = useRef<HTMLDivElement>(null)
  const { roomy, spacious } = useRoom(box)
  // Cards lie between each seat and the piles in the middle, clear of both.
  const placeAt = (i: number) => placeOf(i, order.length)

  const current = game.phase === 'play' ? game.trick : null
  const between = current !== null && current.required === 0
  // The cards on the table: the trick being played, or the one just finished.
  const shown = game.phase === 'over' || between ? game.lastTrick : current
  // Large cards where they fit side by side between the seats and the piles.
  const most = Math.max(...order.map((id) => cardsInFront(game, shown, id).length))
  const players = order.length
  const large = roomy ? players <= 3 || most <= (players === 4 ? 3 : players <= 6 ? 2 : 0) : players <= 4 && most <= 2
  const size: CardSize = large ? (spacious ? 'md' : 'sm') : spacious ? 'sm' : 'xs'
  const turn = turnOf(game)
  const outcome = game.phase === 'over' && game.result ? resolveRound(game.seats, game.result.scores, game.result.lastTrickLeaderId) : null
  const ties = game.phase === 'over' && game.result ? tieBreaks(game.seats, game.result.scores, game.result.lastTrickLeaderId) : null
  const tied = ties !== null && (ties.low !== null || ties.high !== null)
  const totals = session ? sessionTotals(session) : {}
  const votes = useVotes(game)
  const emotes = useEmotes(code, me)
  const bursts = useSetEffects({ game, placed })
  const dealtTo = (id: string, card: Card) => flying.find((f) => f.kind === 'deal' && f.playerId === id && f.card === card)

  // The turn marker takes the size of the seat it sits behind, which grows with what the seat shows.
  const seats = useRef(new Map<string, HTMLElement>())
  /** The middle of a seat as it is drawn, as the seats at the sides are placed by their edge. */
  const middleOf = (i: number): CSSProperties => {
    const seat = seats.current.get(order[i]!)?.getBoundingClientRect()
    const table = box.current?.getBoundingClientRect()
    if (!seat || !table) return fromMiddle(placeAt(i).seat)
    return { left: seat.left - table.left + seat.width / 2, top: seat.top - table.top + seat.height / 2 }
  }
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
      {/* On a wide screen the table is as large as the height allows. That is less the header, the heading and the tallest the bar
          with the hand usually gets, not its height right now, so the table keeps its size through the round. */}
      {/* `isolate` keeps everything on the table, such as stars and emotes, underneath the bar with the hand. */}
      <div ref={box} className={`relative isolate mx-auto mt-5 aspect-square w-full max-w-md [--seat-out:2.25rem] wall:[--seat-out:5rem] wall:max-w-[clamp(19rem,100dvh-33rem,40rem)] [container-type:inline-size]`}>
        <Felt inset="inset-x-[14%] inset-y-[7%]" />
        <Piles deck={game.deckSize ?? game.cardsLeft} discard={game.discardSize ?? 0} />

        {/* Moves from seat to seat behind the name tags, so it is plain whose turn it is. */}
        {mark && (
          <div
            aria-hidden
            data-mine={turn === me}
            className="turn-marker absolute rounded-2xl bg-amber-300 ring-2 ring-amber-500"
            style={{ left: mark.left, top: mark.top, width: mark.width, height: mark.height }}
          />
        )}

        {/* Underneath the seats, so a card dealt goes in behind the name of its player. A card that lands face up on the table is drawn there instead. */}
        {flying.map((f) => {
          if (f.kind === 'deal' && f.card !== null) return null
          return (
            <span key={f.key} aria-hidden className="card-flight absolute" style={flightStyle(f, placeAt(order.indexOf(f.playerId)), f.playerId === me)}>
              {f.card === null ? <span className="block h-8 w-6.5 rounded-md bg-felt-edge ring-2 ring-card" /> : <CardFace card={f.card} size="xs" />}
            </span>
          )
        })}

        {order.map((id, i) => {
          const name = id === me ? t.play.you : nameOf(id)
          const cards = cardsInFront(game, shown, id)
          const taken = takenOf(game, id)
          // The outline marks the cards leading the trick, or the ones that took it. It waits for cards on their way.
          const took = game.phase === 'play' && placed?.playerId !== id && shown?.holderId === id && (shown.plays[id]?.length ?? 0) > 0
          const open = () => setViewing(id)
          const place = placeAt(i)
          // The player opposite has the tag of their seat above their cards, so what they took is written below.
          const tagBelow = place.side === null && place.cards[1] < 0
          return (
            <div key={id}>
              {(cards.length > 0 || taken) && (
                <button
                  type="button"
                  onClick={open}
                  aria-label={t.play.seatPlays(name)}
                  // Above the seats: where a long name leaves too little room, a card covers its empty edge and not the other way round.
                  className={`absolute z-1 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center ${taken ? 'gap-1.5' : 'gap-0.5'}`}
                  style={fromMiddle(place.cards)}
                >
                  {/* What the player took in an open trade, so nobody misses whether they took anything. */}
                  {taken && (
                    <span
                      className={`rounded-full px-1.5 text-[10px] leading-4 font-bold whitespace-nowrap ${tagBelow ? 'absolute top-full' : ''} ${taken.length > 0 ? 'bg-amber-300 text-black' : 'bg-surface text-text ring-1 ring-black/15'}`}
                    >
                      {t.play.tookOpen(taken.length)}
                    </span>
                  )}
                  {/* How many there are, where they lie too close together to count. */}
                  {cards.length > 4 && !taken && <span className="tabular rounded-full bg-surface px-1.5 text-[10px] leading-4 font-bold text-text ring-1 ring-black/15">× {cards.length}</span>}
                  {cards.length > 0 && (
                    <span className={`flex rounded-md p-0.5 ${took ? 'ring-2 ring-amber-300' : ''}`}>
                      {cards.map((c, k) => (
                        <span
                          key={c}
                          className={`${k > 0 ? overlap(size, t.common.card(valueOf(cards[k - 1]!))) : ''} ${dealtTo(id, c) ? 'card-dealt' : placed?.playerId === id && placed.cards.includes(c) ? 'card-slide' : ''}`}
                          style={{ ...(dealtTo(id, c) ? dealtStyle(dealtTo(id, c)!, place) : slideFrom(place, id === me)), ...(k > 0 ? squeeze(size, cards.length, players) : undefined) }}
                        >
                          <CardFace card={c} size={size} mark={taken && (taken.includes(c) ? 'taken' : 'left')} />
                        </span>
                      ))}
                    </span>
                  )}
                </button>
              )}
              <Seat
                id={id}
                name={name}
                emoji={emojiOf(id)}
                game={game}
                balance={session ? (totals[id]?.balance ?? 0) : null}
                status={statusOf(game, id, t)}
                vote={votes[id] ?? null}
                result={outcome?.winnerId === id ? 'won' : outcome?.loserId === id ? 'lost' : null}
                tie={ties && tieMark(ties, id)}
                startedLast={tied && game.result?.lastTrickLeaderId === id}
                style={seatStyle(place)}
                right={place.side === 'right'}
                small={players > 8 || (!roomy && place.side !== null)}
                // The same width for everyone but the longest names, where there is room for it.
                minWidth={LAYOUTS[players] ? (roomy ? '6rem' : '5rem') : undefined}
                onOpen={open}
                seatRef={(el) => void (el ? seats.current.set(id, el) : seats.current.delete(id))}
              />
            </div>
          )
        })}
        <SetEffects bursts={bursts} nameOf={nameOf} place={(id) => fromMiddle(placeAt(order.indexOf(id)).cards)} />
        <EmoteBubbles shown={emotes} seats={order} nameOf={nameOf} place={middleOf} />
        {me && <EmoteTray code={code} me={me} />}
      </div>
      {viewing && <History id={viewing} name={viewing === me ? null : nameOf(viewing)} game={game} onClose={() => setViewing(null)} />}
    </>
  )
}

/**
 * The deck above the discard pile in the middle, face down, each
 * with the number of cards in it. The discard pile is only shuffled into a new
 * deck once the deck runs out. An empty pile leaves an outline.
 */
function Piles({ deck, discard }: { deck: number; discard: number }) {
  const t = useT()
  const back = 'flex h-8 w-6.5 items-center justify-center rounded-md bg-felt-edge font-bold text-felt-text ring-2 ring-card'
  const empty = 'h-8 w-6.5 rounded-md border-2 border-dashed border-felt-text/40'
  const pile = (count: number, label: string, tilt: string) => (
    <span className="flex flex-col items-center gap-0.5" role="img" aria-label={`${label}: ${t.common.cards(count)}`}>
      {count > 0 ? (
        <span className={`${back} ${count > 99 ? 'text-[10px]' : 'text-xs'} ${tilt} shadow-[2px_2px_0_var(--felt-edge),4px_4px_0_rgba(0,0,0,0.25)]`}>{count}</span>
      ) : (
        <span className={empty} />
      )}
      <span aria-hidden className="text-[9px] leading-none font-semibold text-felt-text uppercase">
        {label}
      </span>
    </span>
  )
  return (
    <div data-piles className="absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col gap-1.5">
      {pile(deck, t.play.deck, '')}
      {pile(discard, t.play.discardPile, 'rotate-6')}
    </div>
  )
}

type SeatProps = {
  id: string
  name: string
  emoji: string
  game: PublicGame
  /** The player's balance in the game so far, null when it is not known. */
  balance: number | null
  /** Where the player is in a step everyone takes at once. */
  status: Status | null
  /** Whether the player has just agreed to or refused an open trade. */
  vote: Vote | null
  /** At the end of a round: whether this player won or lost it. */
  result: 'won' | 'lost' | null
  /** At the end of a round with a tie: whether this player shared the score, and won or lost the round on it. */
  tie: TieMark | null
  /** Whether this player started the last trick, from whom a tie was decided. */
  startedLast: boolean
  style: CSSProperties
  /** At the right side, where a mark at the corner must not reach past the screen. */
  right: boolean
  /** Whether there is so little room that a long name is written smaller. */
  small: boolean
  minWidth: string | undefined
  onOpen: () => void
  seatRef: (el: HTMLButtonElement | null) => void
}

/** A player's place at the table: avatar, name, cards in hand or score, and what everyone can see. */
function Seat({ id, name, emoji, game, balance, status, vote, result, tie, startedLast, style, right, small, minWidth, onOpen, seatRef }: SeatProps) {
  const t = useT()
  const trick = game.phase === 'play' ? game.trick : null
  const turn = turnOf(game) === id
  const started = trick !== null && trick.required > 0
  const score = game.phase === 'over' ? game.result?.scores[id] : undefined
  // The open trade this player has suggested, while everyone votes on it.
  const proposal = game.phase === 'openVote' && game.open?.proposerId === id ? game.open.count : null
  // Stays through the first trick, as a veto starts play and the others should see why.
  const vetoed = game.vetoedBy === id && (game.phase === 'openTrade' || (game.phase === 'play' && game.tricks.length === 0))
  const corner = `absolute -top-3.5 ${right ? '-right-2' : '-right-3.5'} flex items-center rounded-full shadow-md`
  const out = started && trick.out.includes(id)
  const holds = started && trick.holderId === id
  const pill = 'absolute rounded-full px-1.5 text-[10px] leading-4 font-bold whitespace-nowrap'
  const amber = 'bg-amber-300 text-black'

  return (
    <button
      ref={seatRef}
      type="button"
      onClick={onOpen}
      aria-label={t.play.seatPlays(name)}
      aria-current={turn ? 'step' : undefined}
      className={`absolute flex w-max flex-col items-center rounded-xl px-2 pt-0.5 pb-2 text-center shadow-md ${
        turn ? 'bg-accent text-accent-text' : 'bg-surface text-text ring-1 ring-black/10'
      }`}
      style={{ ...style, minWidth }}
    >
      {starterOf(game) === id && <span className={`${pill} ${amber} -top-2.5`}>{t.play.starts}</span>}
      {/* Whom a tie is counted from. */}
      {startedLast && <span className={`${pill} ${amber} -top-2.5`}>{t.tie.startedMark}</span>}
      {tie && (
        <span className={`${pill} -bottom-3 ${tie === 'tied' ? 'bg-surface text-text ring-1 ring-black/15' : `${amber} ring-2 ring-amber-500`}`}>
          {tie === 'won' ? t.tie.wonMark : tie === 'lost' ? t.tie.lostMark : t.tie.tiedMark}
        </span>
      )}
      {result && (
        <span aria-hidden className={`absolute -top-4 ${right ? '-right-2' : '-right-4'} text-3xl leading-none drop-shadow`}>
          {result === 'won' ? '👑' : '😢'}
        </span>
      )}
      {result && <span className="sr-only">{result === 'won' ? t.play.wonRound : t.play.lostRound}</span>}
      {/* "2 cards?": the open trade this player suggests. */}
      {proposal !== null && (
        <span className={`${corner} your-turn gap-0.5 bg-amber-300 px-1.5 py-0.5 text-sm font-bold text-black ring-2 ring-amber-500`} title={t.play.suggests(proposal)}>
          <span aria-hidden className="tabular">{proposal}</span>
          <Icon name="card" size={14} />
          <span aria-hidden>?</span>
          <span className="sr-only">{t.play.suggests(proposal)}</span>
        </span>
      )}
      {vetoed && (
        <span className={`${corner} bg-bad p-1 text-white`} title={t.play.vetoedMark}>
          <Icon name="block" size={16} />
          <span className="sr-only">{t.play.vetoedMark}</span>
        </span>
      )}
      {vote && (
        <span key={vote} className="your-turn absolute -top-4 -left-2 text-2xl leading-none drop-shadow" title={vote === 'up' ? t.play.agreed : t.play.refusedMark}>
          <span aria-hidden>{vote === 'up' ? '👍' : '👎'}</span>
          <span className="sr-only">{vote === 'up' ? t.play.agreed : t.play.refusedMark}</span>
        </span>
      )}
      {emoji && (
        <span aria-hidden className="text-xl leading-5.5">
          {emoji}
        </span>
      )}
      {/* Never cut off: the seat grows to fit a name of up to 12 characters, and a longer one goes over two lines. */}
      <span
        className={`font-semibold ${
          name.length > 12
            ? `text-xs leading-3.5 tracking-tight text-balance wrap-anywhere ${small ? 'max-w-22' : 'max-w-28'}`
            : `whitespace-nowrap ${small && name.length > 9 ? 'text-xs leading-5 tracking-tight' : 'text-sm'}`
        }`}
      >
        {name}
      </span>
      <span className={`tabular text-[11px] leading-tight whitespace-nowrap ${turn ? '' : 'text-muted'}`}>
        {score !== undefined ? score : t.play.cardCount(game.handSizes[id] ?? 0)}
        {out && ` · ${t.play.out}`}
        {/* The standing in the game so far, so nobody has to scroll for it. */}
        {balance !== null && (
          <>
            {' · '}
            <span className={`font-bold ${turn ? '' : balance > 0 ? 'text-good' : balance < 0 ? 'text-bad' : ''}`}>{fmtSigned(balance)}</span>
          </>
        )}
      </span>
      {/* Who still has to choose, agree or say they are ready: amber and pulsing, so it is hard to miss.
          It hangs from the bottom edge, and the padding of the seat keeps it clear of the text above. */}
      {status && (
        <span
          className={`${pill} -bottom-3 ${
            status.kind === 'todo' ? `${amber} ring-2 ring-amber-500 todo-pulse` : status.kind === 'wait' ? 'bg-sunken text-muted ring-1 ring-black/15' : 'bg-surface text-good ring-1 ring-good'
          }`}
        >
          {status.kind === 'done' && '✓ '}
          {status.label}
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
                  {sortCards(trick.plays[id] ?? []).map((c: Card) => (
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
