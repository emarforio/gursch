import { useEffect, useState } from 'react'
import type { PublicGame } from '../../domain/game/engine'
import { framesBetween, SLIDE_MS } from '../../domain/game/playback'
import type { Frame } from '../../domain/game/playback'

type State = {
  round: number
  /** The latest game received, which the frames lead up to. */
  latest: PublicGame
  /** What is shown now, followed by what is still to be shown. The last one is `latest`. */
  frames: Frame[]
}

/** More than this waiting to be shown, and the table catches up at once. */
const MOST_FRAMES = 60

const settled = (round: number, game: PublicGame): State => ({ round, latest: game, frames: [{ game, placed: null, ms: 0 }] })

function receive(state: State, round: number, game: PublicGame): State {
  // Nothing is played back that happened while nobody was looking.
  if (round !== state.round || document.hidden) return settled(round, game)
  const more = framesBetween(state.latest, game)
  const end: Frame = { game, placed: null, ms: 0 }
  // No new cards, such as when the host changes a setting: only what comes last is new.
  if (more.length === 0) {
    const caughtUp = state.latest.tricks.length === game.tricks.length
    return caughtUp ? { round, latest: game, frames: [...state.frames.slice(0, -1), end] } : settled(round, game)
  }
  // While still catching up, the last frame leads on to the new ones. Otherwise they start right away.
  const waiting = state.frames.length > 1 ? state.frames : []
  const frames = [...waiting, ...more, end]
  return frames.length > MOST_FRAMES ? settled(round, game) : { round, latest: game, frames }
}

/**
 * The game as the table shows it, a moment behind what has been received: cards
 * played in the same update are shown one play at a time, and the turn moves on
 * once they have landed. The page opens on the game as it is. `slideMs` is how
 * long a card is on its way.
 */
export function usePlayback(game: PublicGame, round: number, slideMs = SLIDE_MS): Frame {
  const [stored, setState] = useState(() => settled(round, game))
  let state = stored
  if (state.latest !== game || state.round !== round) {
    // Worked out while rendering, so the end is never shown for an instant first.
    state = receive(state, round, game)
    setState(state)
  }

  const now = state.frames[0]!
  const more = state.frames.length > 1
  useEffect(() => {
    if (!more) return
    const timer = setTimeout(() => setState((s) => (s.frames[0] === now ? { ...s, frames: s.frames.slice(1) } : s)), now.placed ? slideMs : now.ms)
    return () => clearTimeout(timer)
  }, [now, more, slideMs])

  useEffect(() => {
    const catchUp = () => document.hidden && setState((s) => settled(s.round, s.latest))
    document.addEventListener('visibilitychange', catchUp)
    return () => document.removeEventListener('visibilitychange', catchUp)
  }, [])

  return now
}
