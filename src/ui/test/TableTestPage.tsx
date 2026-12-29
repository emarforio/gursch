import { useEffect, useRef, useState } from 'react'
import { sortCards } from '../../domain/game/cards'
import { awaiting } from '../../domain/game/engine'
import type { Action, GameState } from '../../domain/game/engine'
import { applyOp, EMOJIS, newLobby } from '../../domain/game/lobby'
import type { Lobby, LobbyOp } from '../../domain/game/lobby'
import { cardsToPlay, checkPlay, selectable } from '../../domain/game/trick'
import { Table } from '../online/Table'
import { PROGRESS } from './progress'

/**
 * A whole online game in the browser against bots, for working on the table.
 * No server and no account. Only in the dev server, at /test/table.
 */

const NAMES = ['You', 'Astrid', 'Björn', 'Quiztopher Columbus', 'Disa', 'Egil', 'Freja', 'Gustav', 'Hedda', 'Ivar']
const CONFIG = { startCards: 6, dealRule: { mode: 'difference' as const, capBelowMax: 1 }, formula: '(max_score - min_score) * 2' }

type Game = { lobby: Lobby; state: GameState | null }

const run = (game: Game, uid: string, op: LobbyOp): Game => {
  const { lobby, state } = applyOp(game.lobby, game.state, op, { uid, now: Date.now(), random: Math.random, newId: () => crypto.randomUUID() })
  return { lobby, state }
}

function start(players: number, startCards: number): Game {
  let game: Game = { lobby: newLobby('test', 'p0', { name: NAMES[0]!, emoji: EMOJIS[0] }, { ...CONFIG, startCards }, Date.now()), state: null }
  for (let i = 1; i < players; i++) game = run(game, `p${i}`, { op: 'join', name: NAMES[i]!, emoji: EMOJIS[i * 3 % EMOJIS.length]! })
  return run(game, 'p0', { op: 'start' })
}

/** What a bot does: any move the rules allow, and an open trade now and then. */
function botMove(state: GameState, id: string): Action {
  const hand = sortCards(state.hands[id]!)
  switch (state.phase) {
    case 'firstTrade':
      return { type: 'chooseTrade', cards: hand.slice(0, Math.min(2, hand.length)) }
    case 'firstDiscard':
      return { type: 'discard', cards: hand.slice(0, state.tradeCount ?? 0) }
    case 'openTrade': {
      const room = state.deck.length + state.discard.length >= state.seats.length * 2
      return id === state.leaderId && state.cardsDealt > 2 && !state.lastOpen && state.suggested.length === 0 && room ? { type: 'propose', count: 2 } : { type: 'ready' }
    }
    case 'openVote':
      return { type: 'vote', accept: true }
    case 'openTake':
      return { type: 'take', take: state.open!.offered[id]!.slice(0, 1), discard: hand.slice(0, 1) }
    default: {
      const trick = state.trick!
      for (;;) {
        const picked: number[] = []
        const n = trick.required === 0 ? 1 + Math.floor(Math.random() * 2.3) : cardsToPlay(trick, id)
        while (picked.length < n) {
          const can = [...selectable(trick, id, hand, picked)].filter((c) => !picked.includes(c))
          if (can.length === 0) break
          picked.push(can[Math.floor(Math.random() * can.length)]!)
        }
        if (picked.length > 0 && checkPlay(trick, id, hand, picked) === null) return { type: 'play', cards: picked }
      }
    }
  }
}

/** Plays this many rounds at once, so that there is money on the table. */
function skip(game: Game, rounds: number): Game {
  const until = game.lobby.round + rounds
  while (game.lobby.round < until) {
    const due = awaiting(game.lobby.game!)
    game = due[0] ? run(game, due[0], { op: 'act', action: botMove(game.state!, due[0]) }) : run(game, 'p0', { op: 'next', round: game.lobby.round })
  }
  return game
}

const asked = new URLSearchParams(window.location.search)
const number = (key: string, or: number) => Number(asked.get(key) ?? or)

export default function TableTestPage() {
  const [players, setPlayers] = useState(number('players', 6))
  const [cards, setCards] = useState(Math.min(number('cards', 6), Math.floor(52 / players)))
  const [watching, setWatching] = useState(asked.has('watch'))
  const [paused, setPaused] = useState(false)
  const [game, setGame] = useState(() => skip(start(players, cards), number('rounds', 0)))
  const [problem, setProblem] = useState<string | null>(null)
  const latest = useRef(game)
  latest.current = game

  const again = (p: number, c: number) => {
    const most = Math.floor(52 / p)
    setPlayers(p)
    setCards(Math.min(c, most))
    setGame(start(p, Math.min(c, most)))
  }
  const act = (uid: string, op: LobbyOp) => {
    try {
      setProblem(null)
      setGame(run(latest.current, uid, op))
    } catch (e) {
      setProblem(String(e))
    }
  }

  const { lobby, state } = game
  useEffect(() => {
    if (paused || !state) return
    const over = state.phase === 'over'
    const due = awaiting(lobby.game!).filter((id) => watching || id !== 'p0')
    if (!over && due.length === 0) return
    if (over && !watching) return
    const timer = setTimeout(() => (over ? act('p0', { op: 'next', round: lobby.round }) : act(due[0]!, { op: 'act', action: botMove(state, due[0]!) })), over ? 7000 : state.phase === 'play' ? 1500 : 700)
    return () => clearTimeout(timer)
  }, [game, paused, watching])

  const field = 'h-8 rounded-md bg-sunken px-2 text-sm font-medium'
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-bold">Test table</span>
        <select className={field} value={players} onChange={(e) => again(Number(e.target.value), cards)}>
          {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => <option key={n} value={n}>{n} players</option>)}
        </select>
        <select className={field} value={cards} onChange={(e) => again(players, Number(e.target.value))}>
          {Array.from({ length: Math.floor(52 / players) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} cards</option>)}
        </select>
        <button className={field} onClick={() => setWatching(!watching)}>{watching ? 'Watching: take a seat' : 'Playing: watch instead'}</button>
        <button className={field} onClick={() => setPaused(!paused)}>{paused ? 'Let the bots go on' : 'Pause the bots'}</button>
        <button className={field} onClick={() => again(players, cards)}>New game</button>
        <button className={field} onClick={() => setGame(skip(latest.current, 5))}>Skip 5 rounds</button>
        {problem && <span className="text-bad">{problem}</span>}
        <ol className="flex flex-wrap gap-x-3 text-xs text-muted">
          {PROGRESS.map((p) => (
            <li key={p.text} className={p.state === 'now' ? 'rounded bg-amber-300 px-1.5 font-bold text-black' : p.state === 'done' ? 'text-good' : ''}>
              {p.state === 'done' ? '✓ ' : p.state === 'now' ? '→ ' : ''}{p.text}
            </li>
          ))}
        </ol>
      </div>
      <Table
        key={watching ? 'watch' : 'play'}
        lobby={lobby}
        game={lobby.game!}
        me={watching ? null : 'p0'}
        hand={watching ? null : state!.hands.p0!}
        fresh={watching ? [] : state!.fresh.p0!}
        isHost={false}
        busy={false}
        problem={null}
        failed={null}
        nameOf={(id) => lobby.members[id]!.name}
        emojiOf={(id) => lobby.members[id]!.emoji}
        submit={(action) => act('p0', { op: 'act', action })}
        nextRound={() => act('p0', { op: 'next', round: lobby.round })}
        endGame={() => {}}
        settings={null}
      />
    </>
  )
}
