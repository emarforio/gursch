import type { Finish, Scores } from '../types'
import { allInHand, deckOf, isWeakHand, shuffle, valueOf, without } from './cards'
import type { Card } from './cards'
import { applyPlay, cardsToPlay, checkPlay, startTrick } from './trick'
import type { PlayProblem, Trick } from './trick'

/**
 * One round of Gursch, from the deal to the last trick. The state is plain
 * data so it can be stored as it is. `apply` checks a player's action against
 * the rules and returns the next state; it never changes the state it is given.
 *
 * Phases:
 *   firstTrade   the leader picks the cards to trade, which sets how many everyone trades; a weak hand may be thrown
 *   firstDiscard everyone picks the cards to discard; they are thrown at once, and new cards are dealt
 *                in seat order from the leader as soon as everyone before has thrown theirs
 *   openTrade    anyone may suggest an open trade, each number of cards once until a trade is made;
 *                play starts when everyone is ready, or at once when a player vetoes open trades
 *   openVote     everyone has to agree to the suggested open trade
 *   openTake     everyone picks which of their face-up cards to take, and what to discard for them;
 *                each player's trade is made as soon as they have picked
 *   play         tricks
 *   over         the last trick has been played
 */
export type Phase = 'firstTrade' | 'firstDiscard' | 'openTrade' | 'openVote' | 'openTake' | 'play' | 'over'

export type OpenTrade = {
  proposerId: string
  count: number
  accepted: string[]
  /** The face-up cards dealt to each player, once everyone has agreed. */
  offered: Record<string, Card[]>
  /** The face-up cards each player took, once they have picked. Everyone sees them. */
  taken: Record<string, Card[]>
}

export type RoundResult = {
  scores: Scores
  finish: Finish
  /** Who started the last trick. Ties are decided by distance from them. */
  lastTrickLeaderId: string
}

export type GameState = {
  /** Player ids clockwise. */
  seats: string[]
  cardsDealt: number
  /** How many decks are mixed together. Missing in games stored before there could be several. */
  decks?: number
  phase: Phase
  /** Cards still to be drawn. The top of the deck is the end of the array. */
  deck: Card[]
  discard: Card[]
  hands: Record<string, Card[]>
  /**
   * The face-up card of the deal per player, shown to everyone until the first
   * trade is chosen (or, with no first trade, until an open trade or play
   * starts). After that players have to remember it.
   */
  faceUp: Record<string, Card>
  /**
   * The cards each player got in the latest trade, so they can spot them.
   * Cleared at the next step of the game: the first trade being chosen, an
   * open trade being suggested, or play starting. Private, like the hands.
   */
  fresh: Record<string, Card[]>
  leaderId: string
  /** Extra face-up cards dealt to pick the leader, one record per draw. Empty when the deal decided it. */
  leaderDraws: Record<string, Card>[]
  /** Hands thrown as weak, shown to everyone. */
  thrown: { playerId: string; cards: Card[] }[]
  /** How many cards the leader said everyone trades in the first trade. */
  tradeCount: number | null
  /** The cards each player discarded in the first trade or an open trade, secret. A player is in it once they have picked. */
  discarding: Record<string, Card[]>
  /** Who has been dealt their new cards in the first trade, in the order they were dealt. */
  dealt: string[]
  /** The numbers of cards suggested for an open trade since the last one was made. Each can be suggested once. */
  suggested: number[]
  /** Players who are ready to start playing. */
  ready: string[]
  open: OpenTrade | null
  /**
   * The open trade just made: the cards dealt face up to each player and the
   * ones they took. Everyone saw them, so it is public. Kept until the next
   * open trade is suggested or play starts. Missing in games stored before it existed.
   */
  lastOpen?: { offered: Record<string, Card[]>; taken: Record<string, Card[]> } | null
  /** Who vetoed open trades, which started play. Missing in games stored before it existed. */
  vetoedBy?: string | null
  /** Who refused the last suggested open trade. */
  refusedBy: string | null
  trick: Trick | null
  lastTrick: Trick | null
  /** Every finished trick of this round, oldest first. */
  tricks: Trick[]
  tricksWon: Record<string, number>
  result: RoundResult | null
}

export type Action =
  | { type: 'throw' }
  /** The starter picks the cards they discard; everyone then trades that many. */
  | { type: 'chooseTrade'; cards: Card[] }
  | { type: 'discard'; cards: Card[] }
  | { type: 'ready' }
  /** No more open trades this round: play starts at once, whoever is ready. */
  | { type: 'veto' }
  | { type: 'propose'; count: number }
  | { type: 'vote'; accept: boolean }
  | { type: 'take'; take: Card[]; discard: Card[] }
  | { type: 'play'; cards: Card[] }

export type GameProblem =
  | PlayProblem
  | 'wrongPhase'
  | 'notSeated'
  | 'notLeader'
  | 'notWeak'
  | 'badCount'
  | 'alreadyDone'
  | 'alreadySuggested'
  | 'vetoed'
  | 'notOffered'

export class GameError extends Error {
  constructor(readonly problem: GameProblem) {
    super(problem)
  }
}

type Random = () => number

/** Fills in what a game stored by an older version of the app lacks. */
function upgrade(s: GameState): GameState {
  s.dealt ??= []
  s.suggested ??= []
  s.lastOpen ??= null
  s.vetoedBy ??= null
  if (s.open) s.open.taken ??= {}
  // Secret choices that used to be kept, which must never reach the public view.
  delete (s as { taking?: unknown }).taking
  return s
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

/** Seats clockwise starting with the given player. */
export function fromSeat(seats: string[], firstId: string): string[] {
  const i = seats.indexOf(firstId)
  return [...seats.slice(i), ...seats.slice(0, i)]
}

/**
 * Draws the top card. When the deck runs out the discard pile is shuffled and
 * becomes the new deck; until then the discard pile is never drawn from.
 */
function draw(s: GameState, random: Random): Card | null {
  if (s.deck.length === 0) {
    s.deck = shuffle(s.discard, random)
    s.discard = []
  }
  return s.deck.pop() ?? null
}

function drawMany(s: GameState, n: number, random: Random): Card[] {
  const out: Card[] = []
  for (let i = 0; i < n; i++) {
    const c = draw(s, random)
    if (c !== null) out.push(c)
  }
  return out
}

/** Players with the highest value among the given cards. */
function highest(cards: Record<string, Card>, among: string[]): string[] {
  const top = Math.max(...among.map((id) => valueOf(cards[id]!)))
  return among.filter((id) => valueOf(cards[id]!) === top)
}

/**
 * Deals a new round. The last card to each player is face up and the highest
 * one makes its holder the leader; ties are broken with extra face-up cards.
 * With one card each the cards are face down and the extra cards decide.
 */
export function newRound(seats: string[], cardsDealt: number, random: Random, decks = 1): GameState {
  if (seats.length < 2) throw new Error('A round needs at least two players')
  const cards = deckOf(decks)
  if (cardsDealt < 1 || cardsDealt * seats.length > cards.length) throw new Error('Cannot deal that many cards')

  const s: GameState = {
    seats: [...seats],
    cardsDealt,
    decks,
    phase: 'firstTrade',
    deck: shuffle(cards, random),
    discard: [],
    hands: Object.fromEntries(seats.map((id) => [id, []])),
    faceUp: {},
    fresh: Object.fromEntries(seats.map((id) => [id, []])),
    leaderId: seats[0]!,
    leaderDraws: [],
    thrown: [],
    tradeCount: null,
    discarding: {},
    dealt: [],
    suggested: [],
    ready: [],
    open: null,
    lastOpen: null,
    vetoedBy: null,
    refusedBy: null,
    trick: null,
    lastTrick: null,
    tricks: [],
    tricksWon: Object.fromEntries(seats.map((id) => [id, 0])),
    result: null,
  }

  for (let i = 0; i < cardsDealt; i++) {
    for (const id of seats) s.hands[id]!.push(s.deck.pop()!)
  }

  let contenders = [...seats]
  if (cardsDealt > 1) {
    s.faceUp = Object.fromEntries(seats.map((id) => [id, s.hands[id]!.at(-1)!]))
    contenders = highest(s.faceUp, seats)
  }
  // One card each always needs an extra card to pick the leader; a tie on the face-up cards needs one too.
  // The extra cards stay aside until the leader is decided, so the same tied cards are never drawn again.
  const extras: Card[] = []
  while (cardsDealt === 1 ? s.leaderDraws.length === 0 || contenders.length > 1 : contenders.length > 1) {
    if (s.deck.length + s.discard.length < contenders.length) break
    const extra: Record<string, Card> = {}
    for (const id of contenders) extra[id] = draw(s, random)!
    extras.push(...Object.values(extra))
    s.leaderDraws.push(extra)
    contenders = highest(extra, contenders)
  }
  s.discard.push(...extras)
  // Only if the deck ran dry: the first of the tied players in seat order leads.
  s.leaderId = contenders[0]!

  // With one or two cards there is no first trade. With one card there is no open trade either,
  // but everyone looks at their card and says they are ready before the cards are shown.
  if (cardsDealt <= 2) toOpenTrade(s)
  return s
}

/** Back to the open trade phase. After a trade everyone has to say again that they are ready; after a refusal they do not. */
function toOpenTrade(s: GameState, keepReady = false) {
  s.phase = 'openTrade'
  if (!keepReady) s.ready = []
  s.open = null
  s.discarding = {}
  s.dealt = []
}

const forgetFresh = (s: GameState) => {
  s.fresh = Object.fromEntries(s.seats.map((id) => [id, []]))
}

function startPlay(s: GameState) {
  s.phase = 'play'
  s.ready = []
  s.faceUp = {}
  s.lastOpen = null
  forgetFresh(s)
  s.trick = startTrick(s.seats, s.leaderId, s.decks)
  playForced(s)
}

function play(s: GameState, playerId: string, cards: Card[]) {
  s.trick = applyPlay(s.trick!, s.seats, playerId, cards)
  s.hands[playerId] = without(s.hands[playerId]!, cards)
  s.fresh[playerId] = []
  if (s.trick.turnId === null) finishTrick(s)
}

/**
 * Plays for each player in turn who has no choice: the cards they must play
 * are their whole hand, such as their last card. That play is always allowed.
 */
function playForced(s: GameState) {
  while (s.phase === 'play' && s.trick?.turnId) {
    const id = s.trick.turnId
    const hand = s.hands[id]!
    if (hand.length !== cardsToPlay(s.trick, id)) return
    play(s, id, [...hand])
  }
}

/** The largest open trade the cards allow: no more than the hand, and enough cards for everyone. */
export function maxOpenTrade(s: Pick<GameState, 'seats' | 'cardsDealt'> & { cardsLeft: number }): number {
  // A single card is dealt face down and cannot be traded.
  if (s.cardsDealt === 1) return 0
  return Math.min(s.cardsDealt, Math.floor(s.cardsLeft / s.seats.length))
}

/** First trade: the player throws their cards on the discard pile straight away. */
function throwCards(s: GameState, id: string, cards: Card[]) {
  s.discarding[id] = [...cards]
  s.hands[id] = without(s.hands[id]!, cards)
  s.discard.push(...cards)
}

/**
 * First trade: new cards are dealt one player at a time, starting with the
 * leader, to each player who has thrown their cards once everyone before them
 * has been dealt. When everyone has been dealt the open trade phase starts.
 */
function dealInTurn(s: GameState, random: Random) {
  for (const id of fromSeat(s.seats, s.leaderId)) {
    if (s.dealt.includes(id)) continue
    if (!s.discarding[id]) return
    const got = drawMany(s, s.tradeCount!, random)
    s.hands[id]!.push(...got)
    s.fresh[id] = got
    s.dealt.push(id)
  }
  toOpenTrade(s)
}

function finishTrick(s: GameState) {
  const trick = s.trick!
  s.tricksWon[trick.holderId]! += 1
  s.lastTrick = trick
  s.tricks = [...s.tricks, trick]
  s.trick = null
  if (s.hands[s.seats[0]!]!.length > 0) {
    s.trick = startTrick(s.seats, trick.holderId, s.decks)
    return
  }
  const scores: Scores = {}
  for (const id of s.seats) scores[id] = trick.plays[id]!.reduce((sum, c) => sum + valueOf(c), 0)
  s.result = { scores, finish: trick.required, lastTrickLeaderId: trick.starterId }
  s.phase = 'over'
}

/** The state after one player's action. Throws GameError when the rules do not allow it. */
export function apply(state: GameState, playerId: string, action: Action, random: Random): GameState {
  if (!state.seats.includes(playerId)) throw new GameError('notSeated')
  const s = upgrade(clone(state))
  const hand = s.hands[playerId]!
  const need = (phase: Phase) => {
    if (s.phase !== phase) throw new GameError('wrongPhase')
  }

  switch (action.type) {
    case 'throw': {
      need('firstTrade')
      if (!isWeakHand(hand)) throw new GameError('notWeak')
      s.thrown.push({ playerId, cards: hand })
      s.discard.push(...hand)
      delete s.faceUp[playerId]
      s.hands[playerId] = drawMany(s, s.cardsDealt, random)
      s.fresh[playerId] = [...s.hands[playerId]!]
      return s
    }

    case 'chooseTrade': {
      need('firstTrade')
      if (playerId !== s.leaderId) throw new GameError('notLeader')
      if (!allInHand(hand, action.cards)) throw new GameError('notInHand')
      const n = action.cards.length
      s.tradeCount = n
      s.discarding = {}
      s.dealt = []
      // From here on the face-up cards of the deal are no longer shown: players remember them.
      s.faceUp = {}
      forgetFresh(s)
      if (n === 0) {
        toOpenTrade(s)
        return s
      }
      s.phase = 'firstDiscard'
      // The starter has already picked theirs; the others pick as many.
      throwCards(s, playerId, action.cards)
      // Nothing to choose when everyone trades the whole hand.
      if (n === s.cardsDealt) for (const id of s.seats) if (id !== playerId) throwCards(s, id, [...s.hands[id]!])
      dealInTurn(s, random)
      return s
    }

    case 'discard': {
      need('firstDiscard')
      if (s.discarding[playerId]) throw new GameError('alreadyDone')
      if (action.cards.length !== s.tradeCount) throw new GameError('badCount')
      if (!allInHand(hand, action.cards)) throw new GameError('notInHand')
      throwCards(s, playerId, action.cards)
      dealInTurn(s, random)
      return s
    }

    case 'ready': {
      need('openTrade')
      if (!s.ready.includes(playerId)) s.ready.push(playerId)
      if (s.seats.every((id) => s.ready.includes(id))) startPlay(s)
      return s
    }

    case 'veto': {
      need('openTrade')
      s.vetoedBy ??= playerId
      // With no trades left to suggest there is nothing to wait for.
      startPlay(s)
      return s
    }

    case 'propose': {
      need('openTrade')
      // Only in a game stored when a veto still waited for everyone to be ready.
      if (s.vetoedBy) throw new GameError('vetoed')
      const max = maxOpenTrade({ ...s, cardsLeft: s.deck.length + s.discard.length })
      if (!Number.isInteger(action.count) || action.count < 1 || action.count > max) throw new GameError('badCount')
      if (s.suggested.includes(action.count)) throw new GameError('alreadySuggested')
      s.suggested.push(action.count)
      s.open = { proposerId: playerId, count: action.count, accepted: [playerId], offered: {}, taken: {} }
      s.lastOpen = null
      forgetFresh(s)
      s.refusedBy = null
      s.phase = 'openVote'
      return s
    }

    case 'vote': {
      need('openVote')
      const open = s.open!
      if (open.accepted.includes(playerId)) throw new GameError('alreadyDone')
      if (!action.accept) {
        s.refusedBy = playerId
        // Nothing changed, so whoever was ready still is.
        toOpenTrade(s, true)
        return s
      }
      open.accepted.push(playerId)
      if (s.seats.every((id) => open.accepted.includes(id))) {
        // The new cards are dealt face up to everyone, starting with the leader, before anyone discards.
        for (const id of fromSeat(s.seats, s.leaderId)) open.offered[id] = drawMany(s, open.count, random)
        s.discarding = {}
        s.faceUp = {}
        s.phase = 'openTake'
      }
      return s
    }

    case 'take': {
      need('openTake')
      if (s.discarding[playerId]) throw new GameError('alreadyDone')
      const { take, discard } = action
      if (take.length !== discard.length) throw new GameError('badCount')
      if (!allInHand(s.open!.offered[playerId]!, take)) throw new GameError('notOffered')
      if (!allInHand(hand, discard)) throw new GameError('notInHand')
      // Each player's trade is made at once: the cards left on offer and the ones discarded go on the discard pile.
      const open = s.open!
      s.hands[playerId] = [...without(hand, discard), ...take]
      s.fresh[playerId] = [...take]
      s.discard.push(...discard, ...without(open.offered[playerId]!, take))
      s.discarding[playerId] = [...discard]
      open.taken[playerId] = [...take]
      if (s.seats.every((id) => s.discarding[id])) {
        s.lastOpen = { offered: open.offered, taken: open.taken }
        s.refusedBy = null
        // A trade was made, so every number of cards can be suggested again.
        s.suggested = []
        toOpenTrade(s)
      }
      return s
    }

    case 'play': {
      need('play')
      const trick = s.trick!
      const problem = checkPlay(trick, playerId, hand, action.cards)
      if (problem) throw new GameError(problem)
      play(s, playerId, action.cards)
      playForced(s)
      return s
    }
  }
}

/** What every player may see: everything except the hands, the new cards, the deck order and the secret choices. */
export type PublicGame = Omit<GameState, 'deck' | 'discard' | 'hands' | 'fresh' | 'discarding'> & {
  /** Cards that can still be drawn: the deck, and the discard pile once the deck runs out. */
  cardsLeft: number
  /** The cards in the deck and on the discard pile. Missing in games stored before they existed. */
  deckSize?: number
  discardSize?: number
  handSizes: Record<string, number>
  /** Who has made their secret choice in the current phase. */
  chosen: string[]
}

export function publicView(s: GameState): PublicGame {
  const { deck, discard, hands, discarding, fresh: _fresh, ...rest } = s
  return {
    ...clone(rest),
    cardsLeft: deck.length + discard.length,
    deckSize: deck.length,
    discardSize: discard.length,
    handSizes: Object.fromEntries(s.seats.map((id) => [id, hands[id]!.length])),
    chosen: s.seats.filter((id) => discarding[id]),
  }
}

/**
 * The players the game is waiting for: the starter choosing the first trade,
 * everyone who has still to pick, agree or say they are ready, or the player
 * whose turn it is in a trick. Empty once the round is over.
 */
export function awaiting(g: PublicGame): string[] {
  const notIn = (done: string[]) => g.seats.filter((id) => !done.includes(id))
  switch (g.phase) {
    case 'firstTrade':
      return [g.leaderId]
    case 'firstDiscard':
    case 'openTake':
      return notIn(g.chosen)
    case 'openTrade':
      return notIn(g.ready)
    case 'openVote':
      return notIn(g.open?.accepted ?? [])
    case 'play':
      return g.trick?.turnId ? [g.trick.turnId] : []
    case 'over':
      return []
  }
}

/**
 * The cards on the discard pile as everyone sees it: the ones discarded, and
 * those of the tricks that have been cleared away. The last trick lies on the
 * table until the next one is started. Nothing is drawn once play has started,
 * so the cards played are not in `discardSize`, which is what can be drawn.
 */
export function discardPile(g: PublicGame): number {
  const lying = g.phase === 'over' || (g.trick !== null && g.trick.required === 0) ? 1 : 0
  const cleared = g.tricks.slice(0, Math.max(0, g.tricks.length - lying))
  return (g.discardSize ?? 0) + cleared.reduce((sum, trick) => sum + Object.values(trick.plays).reduce((n, cards) => n + cards.length, 0), 0)
}
