import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Failure } from '../../data/failure'
import { isWeakHand, sortCards, valueOf } from '../../domain/game/cards'
import type { Card } from '../../domain/game/cards'
import { maxOpenTrade } from '../../domain/game/engine'
import type { Action, PublicGame } from '../../domain/game/engine'
import type { Lobby, LobbyProblem } from '../../domain/game/lobby'
import { cardsToPlay, checkPlay, selectable } from '../../domain/game/trick'
import type { Dictionary } from '../../i18n'
import { useT } from '../../i18n'
import { BottomBar } from '../components/BottomBar'
import { Button } from '../components/Button'
import { ConfirmButton } from '../components/Controls'
import { Icon } from '../components/Icon'
import { ScoreTable } from '../components/ScoreTable'
import { SettleUp } from '../components/SettleUp'
import { fmtMoney } from '../format'
import { playCard, playDeal, playTurn, setSoundOn, useSoundOn } from '../sound'
import { useWakeLock } from '../wakeLock'
import { CardFace, cardList, Fan } from './CardFace'
import { PokerTable, turnOf } from './PokerTable'
import { failureText } from './useLobby'

type Props = {
  lobby: Lobby
  game: PublicGame
  /** This player's id when seated at the table, otherwise null for someone watching. */
  me: string | null
  hand: Card[] | null
  /** The cards in the hand that were got in the latest trade. */
  fresh: Card[]
  isHost: boolean
  busy: boolean
  problem: LobbyProblem | null
  failed: Failure | null
  nameOf: (uid: string) => string
  emojiOf: (uid: string) => string
  submit: (action: Action) => void
  nextRound: () => void
  endGame: () => void
}

const toggle = (list: Card[], card: Card) => (list.includes(card) ? list.filter((c) => c !== card) : [...list, card])

/** The game as one player sees it: everyone's public cards, the prompt, and their own hand with what they can do. */
export function Table(props: Props) {
  const { lobby, game, me, isHost, busy, nameOf, submit } = props
  const t = useT()
  const [selected, setSelected] = useState<Card[]>([])
  const [taking, setTaking] = useState<Card[]>([])
  const [suggesting, setSuggesting] = useState(false)
  const hand = props.hand ? sortCards(props.hand) : null
  const session = lobby.session
  const trick = game.trick

  useWakeLock(true)
  useTableSounds(lobby, game, me, props.hand)

  // A new step of the game starts with nothing selected.
  const step = `${lobby.round}:${game.phase}:${trick?.turnId}:${hand?.join()}`
  useEffect(() => {
    setSelected([])
    setTaking([])
    setSuggesting(false)
  }, [step])

  const names = (ids: string[]) => ids.map((id) => (id === me ? t.play.you : nameOf(id))).join(', ')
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

  switch (game.phase) {
    case 'firstTrade': {
      const leads = game.leaderId === me
      prompt = leads ? t.play.youStart : t.play.starterChooses(nameOf(game.leaderId))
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
      prompt = me && !chosen ? t.play.pickDiscard(n) : waitingFor(game.chosen)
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
      prompt = ready ? waitingFor(game.ready) : single ? t.play.oneCardPrompt : t.play.openPrompt
      const max = maxOpenTrade(game)
      if (me) {
        actions = suggesting ? (
          <div>
            <p className="mb-2 text-sm text-muted">{t.play.openHowMany}</p>
            <div className="grid grid-cols-7 gap-1.5">
              {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
                <Button key={n} className="tabular px-0 text-lg" disabled={busy} onClick={() => submit({ type: 'propose', count: n })}>
                  {n}
                </Button>
              ))}
            </div>
            <Button variant="quiet" className="mt-2 w-full" onClick={() => setSuggesting(false)}>
              {t.common.cancel}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <Button variant="primary" className={big} disabled={busy || ready} onClick={() => submit({ type: 'ready' })}>
              <Icon name="check" />
              {t.play.ready}
            </Button>
            {/* A single card cannot be traded, so that round has no open trade at all. */}
            {!single && (
              <Button className={`${withIcon} w-full`} disabled={busy || max === 0} onClick={() => setSuggesting(true)}>
                <Icon name="trade" size={18} />
                {t.play.suggestOpen}
              </Button>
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
      else if (agreed || !me) prompt = `${t.play.proposed(nameOf(open.proposerId), open.count)} ${waitingFor(open.accepted)}`
      else prompt = t.play.proposed(nameOf(open.proposerId), open.count)
      if (me) {
        actions = (
          <div className="grid grid-cols-2 gap-2">
            <Button className={withIcon} disabled={busy || agreed} onClick={() => submit({ type: 'vote', accept: false })}>
              <Icon name="close" size={18} />
              {t.play.refuse}
            </Button>
            <Button variant="primary" className={withIcon} disabled={busy || agreed} onClick={() => submit({ type: 'vote', accept: true })}>
              <Icon name="check" size={18} />
              {t.play.agree}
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
      const mine = me !== null && trick.turnId === me && hand !== null
      if (mine) {
        prompt = trick.required === 0 ? t.play.startTrick : t.play.follow(cardsToPlay(trick, me), t.common.card(trick.bar))
        pickHand = true
      } else {
        prompt = trick.turnId ? t.play.turnOf(nameOf(trick.turnId)) : ''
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
      actions = me ? (
        <Button variant="primary" className={big} disabled={busy || !recorded} onClick={props.nextRound}>
          <Icon name="redeal" />
          {t.play.playAnother}
        </Button>
      ) : (
        <p className="flex h-13 items-center text-muted">{t.play.waitingNextAnyone}</p>
      )
      break
    }
  }

  const offered = game.phase === 'openTake' && me ? (game.open?.offered[me] ?? []) : []
  const myTurn = me !== null && turnOf(game) === me
  // During your turn in a trick, the cards that cannot be part of any allowed play are not tappable.
  const playable = useMemo(() => {
    if (game.phase !== 'play' || !trick || !me || !hand || trick.turnId !== me) return null
    return selectable(trick, me, hand, selected)
  }, [game.phase, trick, me, hand, selected])
  const soundOn = useSoundOn()

  return (
    <section className="flex flex-1 flex-col">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">{t.play.heading(lobby.round, game.cardsDealt)}</h1>
          <p className="mt-1 text-sm text-muted">{t.play.cardsLeft(game.cardsLeft)}</p>
        </div>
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

      <PokerTable game={game} me={me} nameOf={nameOf} emojiOf={props.emojiOf} />

      <Notices game={game} t={t} nameOf={nameOf} card={card} />

      {recorded && game.phase === 'over' && (
        <p className="mt-3 rounded-xl bg-surface px-3 py-2.5" role="status">
          <span className="font-semibold">{nameOf(recorded.loserId)}</span> {t.common.owes}{' '}
          <span className="font-semibold">{nameOf(recorded.winnerId)}</span> <span className="tabular font-bold">{fmtMoney(recorded.amount)}</span>
        </p>
      )}

      {session && session.rounds.length > 0 && (
        <>
          <h2 className="mt-6 mb-2 font-semibold">{t.common.scores}</h2>
          <ScoreTable session={session} person={(id) => ({ id, name: nameOf(id) })} />
          <h2 className="mt-6 mb-2 font-semibold">{t.common.settleUp}</h2>
          <SettleUp session={session} person={(id) => ({ id, name: nameOf(id) })} />
        </>
      )}
      {isHost && (
        <div className="mt-6 flex justify-end">
          <ConfirmButton label={t.play.endGame} icon="flag" onConfirm={props.endGame} />
        </div>
      )}

      <BottomBar>
        {/* Keeps its height whether or not it is your turn, so the hand does not jump. */}
        <div className="mb-1 min-h-12" role="status">
          {myTurn ? (
            <p key={`${lobby.round}:${game.tricks.length}:${trick?.turnId}`} className="your-turn rounded-lg bg-amber-300 px-3 py-1.5 font-medium text-black">
              <span className="font-bold">{t.play.yourTurn}</span> {prompt}
            </p>
          ) : (
            <p className="font-medium">{busy ? t.play.sending : prompt}</p>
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
        {hand && (
          <div className="mb-1">
            <h2 className="sr-only">{t.play.yourHand}</h2>
            {/* Keeps the height of a card when the hand is empty at the end of the round. */}
            <div className="min-h-24 pt-3">
              <Fan width="3.5rem">
                {hand.map((c) => {
                  const picked = selected.includes(c)
                  return (
                    <CardFace
                      key={c}
                      card={c}
                      selected={picked}
                      fresh={props.fresh.includes(c)}
                      disabled={playable !== null && !picked && !playable.has(c)}
                      onClick={pickHand ? () => !busy && setSelected(toggle(selected, c)) : undefined}
                    />
                  )
                })}
              </Fan>
            </div>
          </div>
        )}
        <p className="mb-2 min-h-5 text-sm text-bad" role="alert">
          {problem}
        </p>
        {actions}
      </BottomBar>
    </section>
  )
}

type NoticeProps = { game: PublicGame; t: Dictionary; nameOf: (uid: string) => string; card: (c: Card) => string }

/** What happened that everyone should know: how the leader was picked, thrown hands, a refused trade, the last trick. */
function Notices({ game, t, nameOf, card }: NoticeProps) {
  const lines: string[] = []
  const beforePlay = game.phase !== 'play' && game.phase !== 'over'
  if (beforePlay && game.leaderDraws.length > 0) {
    const draws = game.leaderDraws.map((d) => Object.entries(d).map(([id, c]) => `${nameOf(id)} ${card(c)}`).join(', '))
    lines.push(t.play.leaderDraws(draws.join('; ')))
  }
  if (beforePlay) for (const x of game.thrown) lines.push(t.play.threw(nameOf(x.playerId), cardList(x.cards, t.common.card)))
  if (game.phase === 'openTrade' && game.refusedBy) lines.push(t.play.refused(nameOf(game.refusedBy)))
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
 * Sounds for what happens at the table: a whoosh when cards are dealt or
 * traded into this hand, a snap when cards are played, and a ping when the
 * game starts waiting for this player.
 */
function useTableSounds(lobby: Lobby, game: PublicGame, me: string | null, hand: Card[] | null) {
  const prev = useRef<{ round: number; hand: Card[] | null; played: number; turn: string | null } | null>(null)
  const played = game.tricks.reduce((n, t) => n + Object.values(t.plays).flat().length, 0) + (game.trick ? Object.values(game.trick.plays).flat().length : 0)
  const turn = turnOf(game)
  useEffect(() => {
    const before = prev.current
    prev.current = { round: lobby.round, hand, played, turn }
    // Nothing on the first render: opening the page is not an event.
    if (!before) return
    // New cards in the hand: a new deal or a trade. The lobby and the hand arrive separately, so only the hand counts.
    const got = hand ? hand.filter((c) => !(before.hand ?? []).includes(c)).length : 0
    if (got > 0) playDeal(got)
    else if (played > before.played) playCard()
    if (me && turn === me && (before.turn !== me || lobby.round !== before.round)) playTurn()
  }, [lobby.round, hand, played, turn, me])
}
