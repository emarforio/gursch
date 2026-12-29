import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Failure } from '../../data/failure'
import { isWeakHand, sortCards, valueOf } from '../../domain/game/cards'
import type { Card } from '../../domain/game/cards'
import { awaiting, fromSeat, maxOpenTrade } from '../../domain/game/engine'
import type { Action, Phase, PublicGame } from '../../domain/game/engine'
import type { Lobby, LobbyProblem } from '../../domain/game/lobby'
import { SLIDE_MS } from '../../domain/game/playback'
import { cardsToPlay, checkPlay, selectable } from '../../domain/game/trick'
import type { Dictionary } from '../../i18n'
import { useT } from '../../i18n'
import { BoldNames, markName } from '../components/BoldNames'
import { BottomBar } from '../components/BottomBar'
import { TieBreak } from '../components/TieBreak'
import { Button } from '../components/Button'
import { ConfirmButton } from '../components/Controls'
import { Fold } from '../components/Fold'
import { Icon } from '../components/Icon'
import { ScoreTable } from '../components/ScoreTable'
import { MoneyChart, Standings } from '../components/SessionStats'
import { SettleUp } from '../components/SettleUp'
import { fmtMoney } from '../format'
import { DECLINED_LENGTH, playCard, playDeal, playDeclined, playTurn, setSoundOn, useSoundOn } from '../sound'
import { useWakeLock } from '../wakeLock'
import { useWide } from '../wide'
import { CardFace, cardList, Fan } from './CardFace'
import { PokerTable, turnOf } from './PokerTable'
import { RulesDialog, RulesNotice } from './Rules'
import { ShareGame } from './ShareGame'
import { failureText } from './useLobby'
import { useArrivals, useFlights } from './useFlights'
import { usePlayback } from './usePlayback'

type Props = {
  lobby: Lobby
  game: PublicGame
  /** This player's id when seated at the table, otherwise null for someone watching. */
  me: string | null
  hand: Card[] | null
  /** The cards in the hand that were got in the latest trade. */
  fresh: Card[]
  /** The game has started while this page was open, so the first deal is shown too. */
  fromStart: boolean
  isHost: boolean
  busy: boolean
  problem: LobbyProblem | null
  failed: Failure | null
  nameOf: (uid: string) => string
  emojiOf: (uid: string) => string
  submit: (action: Action) => void
  nextRound: () => void
  endGame: () => void
  /** Where the host changes the deal and money settings, shown below the scores. */
  settings: ReactNode
}

/** Seconds after a round ends before the next one can be dealt, so everyone sees the result. */
const NEXT_ROUND_COOLDOWN = 5

/** Seconds the buttons take no taps after others have taken their place. */
const SWAP_GUARD = 0.5

/**
 * Whole seconds left of a countdown that starts whenever `key` becomes a new
 * non-null value, such as the number of a round that has just ended. 0 when it
 * has run out or there is nothing to count down. Only this device waits; the
 * server does not enforce it.
 */
function useCooldown(key: string | null, seconds: number): number {
  const [state, setState] = useState<{ key: string | null; left: number }>({ key: null, left: 0 })
  // A new key starts the full countdown on this very render, so the button is never enabled for a moment.
  if (state.key !== key) setState({ key, left: key === null ? 0 : seconds })
  useEffect(() => {
    if (key === null) return
    const end = Date.now() + seconds * 1000
    const timer = setInterval(() => {
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000))
      setState((s) => (s.key === key ? { key, left } : s))
      if (left === 0) clearInterval(timer)
    }, 250)
    return () => clearInterval(timer)
  }, [key, seconds])
  return state.key === key ? state.left : key === null ? 0 : seconds
}

const toggle = (list: Card[], card: Card) => (list.includes(card) ? list.filter((c) => c !== card) : [...list, card])

/** The game as one player sees it: everyone's public cards, the prompt, and their own hand with what they can do. */
export function Table(props: Props) {
  const { lobby, me, isHost, busy, nameOf, submit } = props
  // The table is a moment behind, as it shows the cards being played one at a time.
  const { game: shown, placed } = usePlayback(props.game, lobby.round)
  const flying = useFlights(shown, lobby.round, props.fromStart && lobby.round === 1)
  const arrivals = useArrivals(props.hand, props.game, me, props.fromStart && lobby.round === 1)
  // What the player can do never waits for that, except that the round is not over until its last card is shown.
  const ending = props.game.phase === 'over' && shown.phase !== 'over'
  const game = ending ? shown : props.game
  const over = game.phase === 'over'
  const t = useT()
  const [selected, setSelected] = useState<Card[]>([])
  const [taking, setTaking] = useState<Card[]>([])
  const [suggesting, setSuggesting] = useState(false)
  const [showRules, setShowRules] = useState(false)
  const [sharing, setSharing] = useState(false)
  // Cards of this player's that are not yet shown on the table are still in the hand.
  const hand = props.hand ? sortCards([...props.hand, ...(me ? playedBy(props.game, me).filter((c) => !playedBy(shown, me).includes(c) && !props.hand!.includes(c)) : [])]) : null
  // The scores of the round wait for its last card too.
  const session = ending && lobby.session ? { ...lobby.session, rounds: lobby.session.rounds.slice(0, lobby.round - 1) } : lobby.session
  const trick = game.trick

  useWakeLock(true)
  useTableSounds(lobby, props.game, shown, me, props.hand)
  const cooldown = useCooldown(game.phase === 'over' ? `${lobby.round}` : null, NEXT_ROUND_COOLDOWN)

  // A new step of the game starts with nothing selected.
  const step = `${lobby.round}:${game.phase}:${trick?.turnId}:${hand?.join()}`
  useEffect(() => {
    setSelected([])
    setTaking([])
  }, [step])

  // Choosing how many cards to suggest goes on after someone else's suggestion has been declined, so a player who was
  // about to suggest a trade does not have to start over. It ends with a suggestion of their own, or when the phase does.
  const trading = game.phase === 'openTrade' || game.phase === 'openVote'
  const suggested = game.open?.proposerId === me
  useEffect(() => setSuggesting(false), [lobby.round, trading, suggested])
  // The buttons change when a trade is suggested or declined, so for a moment they take no taps meant for the ones before.
  const swapped = useCooldown(trading ? `${lobby.round}:${game.phase}:${game.suggested?.length ?? 0}` : null, SWAP_GUARD) > 0

  const person = (id: string) => ({ id, name: nameOf(id) })
  const names = (ids: string[]) => ids.map((id) => markName(id === me ? t.play.you : nameOf(id))).join(', ')
  const waitingFor = (done: string[]) => t.play.waitingFor(names(game.seats.filter((id) => !done.includes(id))))
  const card = (c: Card) => t.common.card(valueOf(c))
  const recorded = session && session.rounds.length >= lobby.round ? session.rounds[lobby.round - 1] : undefined

  // What the player is asked to do, which cards they can pick, and what went wrong.
  // Within a phase the same controls stay on screen and are disabled when there is nothing to do,
  // so the layout does not jump while waiting for the others.
  let prompt = ''
  let pickHand = false
  let actions: ReactNode = null
  let problem: string | null = props.failed ? failureText(t, props.failed) : props.problem ? t.play.problems[props.problem] : null
  const chosen = me !== null && game.chosen.includes(me)
  // Buttons carry an icon before the label.
  const withIcon = 'flex items-center justify-center gap-2'
  const big = `${withIcon} h-13 w-full text-lg`
  // Getting ready, suggesting an open trade and voting on one take the same room, as one can turn into another at any moment.
  const steady = 'flex h-26 flex-col justify-between'

  switch (game.phase) {
    case 'firstTrade': {
      const leads = game.leaderId === me
      prompt = leads ? t.play.youStart : t.play.starterChooses(markName(nameOf(game.leaderId)))
      // The starter picks the cards to trade straight away; how many they pick is what everyone trades.
      pickHand = leads
      actions = (
        <>
          {leads && (
            <Button variant="primary" className={big} disabled={busy} onClick={() => submit({ type: 'chooseTrade', cards: selected })}>
              <Icon name={selected.length === 0 ? 'check' : 'trade'} />
              {selected.length === 0 ? t.play.keepAll : t.play.trade(selected.length)}
            </Button>
          )}
          {hand && isWeakHand(hand) && (
            <div className="mt-3">
              <p className="mb-2 text-sm text-muted">{t.play.throwNote}</p>
              <Button className={`${withIcon} w-full`} disabled={busy} onClick={() => submit({ type: 'throw' })}>
                <Icon name="redeal" size={18} />
                {t.play.throwHand}
              </Button>
            </div>
          )}
        </>
      )
      break
    }

    case 'firstDiscard': {
      const n = game.tradeCount ?? 0
      // New cards are dealt in seat order from the starter, so a player who has thrown theirs may wait for those before them.
      const order = fromSeat(game.seats, game.leaderId)
      const before = me ? order.slice(0, Math.max(order.indexOf(me), 0)) : []
      const holdingUp = before.filter((id) => !game.chosen.includes(id))
      if (me && !chosen) prompt = t.play.pickDiscard(n)
      else if (me && !(game.dealt ?? []).includes(me) && holdingUp.length > 0) prompt = t.play.waitingDeal(names(holdingUp))
      else prompt = waitingFor(game.chosen)
      if (me) {
        pickHand = !chosen
        actions = (
          <Button variant="primary" className={big} disabled={busy || chosen || selected.length !== n} onClick={() => submit({ type: 'discard', cards: selected })}>
            <Icon name="trade" />
            {t.play.trade(n)}
          </Button>
        )
      }
      break
    }

    case 'openTrade': {
      const ready = me !== null && game.ready.includes(me)
      const single = game.cardsDealt === 1
      const vetoed = game.vetoedBy ?? null
      prompt = ready ? waitingFor(game.ready) : single ? t.play.oneCardPrompt : vetoed ? t.play.vetoedPrompt(names([vetoed])) : t.play.openPrompt
      const max = maxOpenTrade(game)
      const canSuggest = !vetoed && max > (game.suggested ?? []).filter((n) => n <= max).length
      const picking = suggesting && canSuggest
      if (picking) prompt = t.play.openHowMany
      if (me) {
        actions = picking ? (
          <div className={steady}>
            {/* Each number of cards can be suggested once until a trade is made. A single row, so it is as high as the button it replaces. */}
            <div className="-m-0.5 flex h-14 gap-1.5 overflow-x-auto p-0.5 [scrollbar-width:thin]" role="group" aria-label={t.play.openHowMany}>
              {Array.from({ length: max }, (_, i) => i + 1).map((n) => {
                const done = (game.suggested ?? []).includes(n)
                return (
                  <Button key={n} className={`tabular h-full min-w-11 flex-1 px-0 text-lg ${done ? 'line-through' : ''}`} disabled={busy || swapped || done} onClick={() => submit({ type: 'propose', count: n })}>
                    {n}
                  </Button>
                )
              })}
            </div>
            <Button className="w-full" onClick={() => setSuggesting(false)}>
              {t.common.cancel}
            </Button>
          </div>
        ) : (
          <div className={single ? '' : steady}>
            {ready ? (
              <Button className={big} disabled={busy || swapped} onClick={() => submit({ type: 'unready' })}>
                <Icon name="undo" />
                {t.play.undoReady}
              </Button>
            ) : (
              <Button variant="primary" className={big} disabled={busy || swapped} onClick={() => submit({ type: 'ready' })}>
                <Icon name="check" />
                {t.play.ready}
              </Button>
            )}
            {/* A single card cannot be traded, so that round has no open trade at all.
                Once ready, a player can veto open trades, which starts play at once. */}
            {!single && (
              <div className="grid grid-cols-2 gap-2">
                <Button className={`${withIcon} px-2`} disabled={busy || swapped || !canSuggest} onClick={() => setSuggesting(true)}>
                  <Icon name="trade" size={18} />
                  {t.play.suggestOpen}
                </Button>
                <Button className={`${withIcon} px-2`} disabled={busy || swapped || !ready || vetoed !== null} onClick={() => submit({ type: 'veto' })}>
                  <Icon name="block" size={18} />
                  {t.play.veto}
                </Button>
              </div>
            )}
          </div>
        )
      }
      break
    }

    case 'openVote': {
      const open = game.open!
      const agreed = me !== null && open.accepted.includes(me)
      if (open.proposerId === me) prompt = `${t.play.youProposed(open.count)} ${waitingFor(open.accepted)}`
      else if (agreed || !me) prompt = `${t.play.proposed(names([open.proposerId]), open.count)} ${waitingFor(open.accepted)}`
      else prompt = t.play.proposed(names([open.proposerId]), open.count)
      if (me) {
        actions = (
          <div className={steady}>
            <Button variant="primary" className={big} disabled={busy || swapped || agreed} onClick={() => submit({ type: 'vote', accept: true })}>
              <Icon name="check" />
              {t.play.agree}
            </Button>
            <Button className={`${withIcon} w-full`} disabled={busy || swapped || agreed} onClick={() => submit({ type: 'vote', accept: false })}>
              <Icon name="close" size={18} />
              {t.play.refuse}
            </Button>
          </div>
        )
      }
      break
    }

    case 'openTake': {
      prompt = me && !chosen ? t.play.pickTake : waitingFor(game.chosen)
      if (me) {
        pickHand = !chosen
        const same = taking.length === selected.length
        if (!chosen && !same) problem ??= t.play.pickSame
        actions = (
          <Button variant="primary" className={big} disabled={busy || chosen || !same} onClick={() => submit({ type: 'take', take: taking, discard: selected })}>
            <Icon name={taking.length === 0 ? 'check' : 'trade'} />
            {taking.length === 0 ? t.play.takeNone : t.play.takeAndDiscard(taking.length)}
          </Button>
        )
      }
      break
    }

    case 'play': {
      if (!trick) break
      const mine = !ending && me !== null && trick.turnId === me && hand !== null
      if (mine) {
        prompt = trick.required === 0 ? t.play.startTrick : t.play.follow(cardsToPlay(trick, me), t.common.card(trick.bar))
        pickHand = true
      } else {
        prompt = trick.turnId ? t.play.turnOf(markName(nameOf(trick.turnId))) : ''
      }
      if (me) {
        const allowed = mine && selected.length > 0 && checkPlay(trick, me, hand, selected) === null
        // Only cards that can be part of a play are tappable, so a wrong card cannot be picked.
        // With some cards picked that are not yet enough, say how many more are needed.
        const label = !mine ? t.play.notYourTurn : allowed || selected.length === 0 ? t.play.playCards(selected.length) : t.play.pickMore
        actions = (
          <Button variant="primary" className={big} disabled={busy || !allowed} onClick={() => submit({ type: 'play', cards: selected })}>
            <Icon name="card" />
            {label}
          </Button>
        )
      }
      break
    }

    case 'over': {
      prompt = t.play.roundOver
      // Anyone at the table can deal the next round; if several press it, it is dealt once.
      // Not until a few seconds have passed, so everyone gets to see how the round ended.
      actions = me ? (
        <Button variant="primary" className={big} disabled={busy || !recorded || cooldown > 0} onClick={props.nextRound}>
          <Icon name="redeal" />
          {cooldown > 0 ? t.play.playAnotherIn(cooldown) : t.play.playAnother}
        </Button>
      ) : (
        <p className="flex h-13 items-center text-muted">{t.play.waitingNextAnyone}</p>
      )
      break
    }
  }

  // Once picked, the trade is made at once, so the cards are no longer on offer.
  const offered = game.phase === 'openTake' && me && !chosen ? sortCards(game.open?.offered[me] ?? []) : []
  const myTurn = me !== null && turnOf(game) === me
  const waiting = waitingKey(lobby, props.game, me)
  // During your turn in a trick, the cards that cannot be part of any allowed play are not tappable.
  const playable = useMemo(() => {
    if (ending || game.phase !== 'play' || !trick || !me || !hand || trick.turnId !== me) return null
    return selectable(trick, me, hand, selected)
  }, [ending, game.phase, trick, me, hand, selected])
  const soundOn = useSoundOn()
  const wide = useWide()

  const table = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">{t.play.heading(lobby.round, game.cardsDealt)}</h1>
          <p className="mt-1 text-sm text-muted">{t.play.piles(game.deckSize ?? game.cardsLeft, game.discardSize ?? 0)}</p>
        </div>
        {/* For every player, not only the host. Someone watching already has a link. */}
        {me && lobby.session && (
          <Button size="sm" className="ml-auto grid w-9 shrink-0 place-items-center px-0" aria-label={t.share.title} title={t.share.title} onClick={() => setSharing(true)}>
            <Icon name="share" size={18} />
          </Button>
        )}
        <Button
          size="sm"
          className={`${me ? '' : 'ml-auto '}grid w-9 shrink-0 place-items-center px-0`}
          aria-label={t.common.dealAndMoney}
          title={t.common.dealAndMoney}
          onClick={() => setShowRules(true)}
        >
          <Icon name="settings" size={18} />
        </Button>
        <Button
          size="sm"
          className="grid w-9 shrink-0 place-items-center px-0"
          aria-label={t.play.sound}
          aria-pressed={soundOn}
          title={soundOn ? t.play.soundOn : t.play.soundOff}
          onClick={() => setSoundOn(!soundOn)}
        >
          <Icon name={soundOn ? 'soundOn' : 'soundOff'} size={18} className={soundOn ? '' : 'text-muted'} />
        </Button>
      </div>

      {sharing && lobby.session && <ShareGame sessionId={lobby.session.id} isHost={isHost} onClose={() => setSharing(false)} />}
      {showRules && <RulesDialog lobby={lobby} onClose={() => setShowRules(false)} />}
      {!isHost && <RulesNotice lobby={lobby} />}

      <PokerTable code={lobby.id} game={shown} placed={placed} flying={flying} session={session} me={me} nameOf={nameOf} emojiOf={props.emojiOf} />

      <Notices game={game} t={t} nameOf={nameOf} card={card} />

      {recorded && game.phase === 'over' && (
        <p className="mt-3 rounded-xl bg-surface px-3 py-2.5" role="status">
          <span className="font-semibold">{nameOf(recorded.loserId)}</span> {t.common.owes}{' '}
          <span className="font-semibold">{nameOf(recorded.winnerId)}</span> <span className="tabular font-bold">{fmtMoney(recorded.amount)}</span>
        </p>
      )}
      {game.phase === 'over' && game.result && (
        <TieBreak seats={game.seats} scores={game.result.scores} leaderId={game.result.lastTrickLeaderId} nameOf={nameOf} />
      )}
    </>
  )
  const bar = (
    <BottomBar>
      {/* Keeps the height of two lines on amber whether or not it is your turn, so the hand does not jump. */}
      <div className={over ? 'mb-3' : 'mb-1 min-h-15'} role="status">
        {/* Amber whenever the game is waiting for this player, so it is plain that something is to be done. */}
        {waiting ? (
          <p key={waiting} className="your-turn rounded-lg bg-amber-300 px-3 py-1.5 font-medium text-black">
            {myTurn && <span className="font-bold">{t.play.yourTurn}</span>} <BoldNames text={prompt} />
          </p>
        ) : (
          <p className="font-medium">{busy ? t.play.sending : <BoldNames text={prompt} />}</p>
        )}
      </div>
      {offered.length > 0 && (
        <div className="mb-3">
          <h2 className="mb-1.5 text-sm text-muted">{t.play.onOffer}</h2>
          <div className="pt-3">
            <Fan width="3.5rem">
              {offered.map((c) => (
                <CardFace key={c} card={c} selected={taking.includes(c)} disabled={busy || chosen} onClick={() => setTaking(toggle(taking, c))} />
              ))}
            </Fan>
          </div>
        </div>
      )}
      {/* After the round there is no hand, so the bar is lower and shows more of the table. */}
      {hand && !over && (
        <div className="mb-1">
          <h2 className="sr-only">{t.play.yourHand}</h2>
          {/* Keeps the height of a card when the last one has been played. */}
          <div className="min-h-25.5 pt-3">
            <Fan width="3.5rem">
              {hand.map((c) => {
                const picked = selected.includes(c)
                const arrives = arrivals.get(c)
                return (
                  <span key={c} className={`block ${arrives === undefined ? '' : 'card-arrive'}`} style={arrives ? { animationDelay: `${arrives}ms` } : undefined}>
                    <CardFace
                      card={c}
                      selected={picked}
                      fresh={props.fresh.includes(c)}
                      disabled={playable !== null && !picked && !playable.has(c)}
                      onClick={pickHand ? () => !busy && setSelected(toggle(selected, c)) : undefined}
                    />
                  </span>
                )
              })}
            </Fan>
          </div>
        </div>
      )}
      <p className={`text-sm text-bad ${over ? 'not-empty:mb-2' : 'mb-2 min-h-5'}`} role="alert">
        {problem}
      </p>
      {actions}
    </BottomBar>
  )
  // The same as people watching see: standings and the money chart, then round by round.
  const played = session !== null && session.rounds.length > 0
  // Each part can be folded away, as not everyone cares for all of them.
  const standings = session && (
    <div className="flex flex-col gap-4">
      <Standings session={session} person={person} foldable />
      {played && <MoneyChart session={session} person={person} foldable />}
    </div>
  )
  const scores = session && (
    <Fold id="scores" title={t.common.scores}>
      <ScoreTable session={session} person={person} />
    </Fold>
  )
  const settle = session && (
    <Fold id="settle" title={t.common.settleUp} className="mt-6">
      <SettleUp session={session} person={person} />
    </Fold>
  )
  const host = (
    <>
      {props.settings}
      {isHost && (
        <div className="mt-6 flex justify-end">
          <ConfirmButton label={t.play.endGame} icon="flag" onConfirm={props.endGame} />
        </div>
      )}
    </>
  )

  // On a wide screen everything lies side by side and the page itself does not scroll. The table is in the middle, with the
  // scores on its left and the standings on its right, and keeps its place from the first round on. Where there is no room
  // for that the table has all but one column on the right. A column with more than fits scrolls by itself.
  if (wide) {
    // `relative` keeps text for screen readers, which is placed absolutely, from making the page itself scroll.
    const column = 'relative min-h-0 overflow-x-hidden overflow-y-auto [scrollbar-width:thin]'
    const side = 'min-[80rem]:relative min-[80rem]:min-h-0 min-[80rem]:overflow-x-hidden min-[80rem]:overflow-y-auto [scrollbar-width:thin]'
    return (
      <div data-wide className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_20rem] grid-rows-[minmax(0,1fr)] gap-6 min-[80rem]:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)]">
        {/* Reaches out over the page's padding and has its own, as BottomBar expects of what it sticks to. */}
        <div className={`-mx-4 -my-5 [scrollbar-gutter:stable_both-edges] min-[80rem]:order-2 ${column}`}>
          <section className="flex min-h-full flex-col px-4 py-5">
            {table}
            {bar}
          </section>
        </div>
        <div className={`${column} min-[80rem]:contents`}>
          <div className={`min-[80rem]:order-3 ${side}`}>{standings}</div>
          <div className={`mt-6 min-[80rem]:order-1 min-[80rem]:mt-0 ${side}`}>
            {played && scores}
            {played && settle}
            {host}
          </div>
        </div>
      </div>
    )
  }

  return (
    <section className="flex flex-1 flex-col">
      {table}
      {played && (
        <>
          <div className="mt-6">{standings}</div>
          <div className="mt-6">{scores}</div>
          {settle}
        </>
      )}
      {host}
      {bar}
    </section>
  )
}

type NoticeProps = { game: PublicGame; t: Dictionary; nameOf: (uid: string) => string; card: (c: Card) => string }

/** Every card a player has played this round. */
const playedBy = (game: PublicGame, id: string): Card[] => [...game.tricks, ...(game.trick ? [game.trick] : [])].flatMap((t) => t.plays[id] ?? [])

/** What happened that everyone should know: how the leader was picked and thrown hands. Trade votes are shown at the seats. */
function Notices({ game, t, nameOf, card }: NoticeProps) {
  const lines: string[] = []
  const beforePlay = game.phase !== 'play' && game.phase !== 'over'
  if (beforePlay && game.leaderDraws.length > 0) {
    const draws = game.leaderDraws.map((d) => Object.entries(d).map(([id, c]) => `${nameOf(id)} ${card(c)}`).join(', '))
    lines.push(t.play.leaderDraws(draws.join('; ')))
  }
  if (beforePlay) for (const x of game.thrown) lines.push(t.play.threw(nameOf(x.playerId), cardList(x.cards, t.common.card)))
  if (lines.length === 0) return null
  return (
    <div className="mt-3 space-y-1.5">
      {lines.map((line) => (
        <p key={line} className="rounded-lg bg-sunken px-3 py-2 text-sm">
          {line}
        </p>
      ))}
    </div>
  )
}

/**
 * While the game is waiting for this player, a key for the step it is waiting
 * at, so a new step can be told from the same one; null otherwise. Within a
 * step the key stays the same while the others act.
 */
function waitingKey(lobby: Lobby, game: PublicGame, me: string | null): string | null {
  if (!me || !awaiting(game).includes(me)) return null
  return `${lobby.round}:${game.phase}:${game.tricks.length}`
}

/**
 * Sounds for what happens at the table: a whoosh when cards are dealt or
 * traded into this hand, a snap when cards are played or discarded, two
 * falling notes when a suggested open trade is declined, and a ping when the
 * game starts waiting for this player: their turn in a trick, the first trade
 * to choose or discard for, an open trade to agree to or take from, or saying
 * they are ready to play.
 */
function useTableSounds(lobby: Lobby, game: PublicGame, shown: PublicGame, me: string | null, hand: Card[] | null) {
  const prev = useRef<{ hand: Card[] | null; played: number; discarded: number; refusedBy: string | null; waiting: string | null; phase: Phase } | null>(null)
  // Cards are heard as the table shows them, one play at a time.
  const played = shown.seats.reduce((n, id) => n + playedBy(shown, id).length, 0)
  const waiting = waitingKey(lobby, game, me)
  const discarded = game.discardSize ?? 0
  const refusedBy = game.refusedBy ?? null
  const { phase } = game
  useEffect(() => {
    const before = prev.current
    prev.current = { hand, played, discarded, refusedBy, waiting, phase }
    // Nothing on the first render: opening the page is not an event.
    if (!before) return
    // New cards in the hand: a new deal or a trade. The lobby and the hand arrive separately, so only the hand counts.
    const got = hand ? hand.filter((c) => !(before.hand ?? []).includes(c)).length : 0
    if (got > 0) playDeal(got)
    // Cards played, or thrown on the discard pile in a trade.
    else if (played > before.played) playCard(SLIDE_MS / 1000 - 0.1)
    else if (discarded > before.discarded) playCard(SLIDE_MS / 1000 - 0.1)
    // Cleared when the next trade is suggested, so the same player declining again is heard too.
    const declined = refusedBy !== null && refusedBy !== before.refusedBy
    if (declined) playDeclined()
    // Whoever was not ready is asked again after a declined trade; the ping waits so both are heard.
    // Not for a player who takes back being ready, which is the only way to be waited for again within that phase.
    const tookBack = phase === 'openTrade' && before.phase === 'openTrade'
    if (waiting && waiting !== before.waiting && !tookBack) playTurn(declined ? DECLINED_LENGTH : 0)
  }, [hand, played, discarded, refusedBy, waiting, phase])
}
