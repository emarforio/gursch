import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore } from '../../data/store'
import type { Lobby } from '../../domain/game/lobby'
import { hiddenAfter, isIn, ongoingCodes } from '../../domain/game/mine'
import { useT } from '../../i18n'
import { Icon } from '../components/Icon'
import { forgetGame, savedGames } from './useLobby'

/** One of the player's games. The lobby is null until it has been read, or when it cannot be. */
type Game = { code: string; lobby: Lobby | null }

/** Every game this player is in that is waiting or being played, followed live. */
function useMyGames(): Game[] {
  const uid = useStore((s) => s.playerUid)
  const sessions = useStore((s) => s.sessions)
  const [saved] = useState(savedGames)
  // What each lobby holds: undefined until it is read, null when there is none.
  const [lobbies, setLobbies] = useState<Record<string, Lobby | null>>({})
  const codes = ongoingCodes(saved, sessions, uid)
  const key = codes.join(' ')

  useEffect(() => {
    if (!key) return
    let cancelled = false
    let stops: (() => void)[] = []
    import('../../data/online')
      .then((mod) => {
        if (cancelled) return
        stops = key.split(' ').map((code) =>
          mod.watchLobby(
            code,
            (lobby) => setLobbies((all) => ({ ...all, [code]: lobby })),
            // Without a connection the games can still be opened by their code.
            () => {},
          ),
        )
      })
      .catch(() => {})
    return () => {
      cancelled = true
      stops.forEach((stop) => stop())
    }
  }, [key])

  // Games that are over, or that the player is no longer in, need not be looked up again.
  useEffect(() => {
    if (!uid) return
    for (const [code, lobby] of Object.entries(lobbies)) if (lobby && !isIn(lobby, uid)) forgetGame(code)
  }, [lobbies, uid])

  return codes.flatMap((code): Game[] => {
    const lobby = lobbies[code]
    if (lobby === undefined) return [{ code, lobby: null }]
    return lobby && (!uid || isIn(lobby, uid)) ? [{ code, lobby }] : []
  })
}

/**
 * The way back to every game the player is in. Someone who is not the host
 * cannot end a game, so they can hide it instead. Hidden games are listed
 * below, from where they can be opened or shown again.
 */
export function MyGames() {
  const t = useT()
  const games = useMyGames()
  const uid = useStore((s) => s.playerUid)
  const settings = useStore((s) => s.settings)
  const loading = useStore((s) => s.loading)
  const repo = useStore((s) => s.repo)
  // Which games are hidden is not known until the settings are there.
  if (loading || games.length === 0) return null

  const hidden = settings.hiddenGames ?? []
  const shown = games.filter((g) => !hidden.includes(g.code))
  const away = games.filter((g) => hidden.includes(g.code))
  const setHidden = (code: string, hide: boolean) =>
    repo.saveSettings({ ...settings, hiddenGames: hiddenAfter(hidden, code, hide, games.map((g) => g.code)) })

  return (
    <div className="mt-6">
      {shown.length > 0 && (
        <>
          <h2 className="mb-2 font-semibold">{t.online.yourGames}</h2>
          <ul className="grid gap-2">
            {shown.map((g) => (
              <li key={g.code} className="flex items-stretch rounded-xl bg-accent text-accent-text">
                <GameLink game={g} />
                {g.lobby && uid && g.lobby.hostUid !== uid && (
                  <button
                    type="button"
                    onClick={() => setHidden(g.code, true)}
                    aria-label={t.online.hideGame(titleOf(g, t.lobby.title))}
                    className="shrink-0 rounded-r-xl border-l border-accent-text/25 px-4 text-sm font-medium hover:opacity-85"
                  >
                    {t.online.hide}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {away.length > 0 && (
        <details className="mt-3 rounded-xl bg-surface">
          <summary className="cursor-pointer px-4 py-3 font-medium">{t.online.hiddenGames(away.length)}</summary>
          <ul>
            {away.map((g) => (
              <li key={g.code} className="flex items-stretch border-t border-line">
                <GameLink game={g} />
                <button
                  type="button"
                  onClick={() => setHidden(g.code, false)}
                  aria-label={t.online.showGame(titleOf(g, t.lobby.title))}
                  className="shrink-0 border-l border-line px-4 text-sm font-medium text-muted"
                >
                  {t.online.show}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

const titleOf = ({ code, lobby }: Game, lobbyTitle: (code: string) => string) => lobby?.name || lobbyTitle(code)

/** What tells one game from another: its name or code, how far it has come and who is in it. */
function GameLink({ game }: { game: Game }) {
  const t = useT()
  const { code, lobby } = game
  const players = lobby ? lobby.seats.flatMap((id) => lobby.members[id]?.name ?? []) : []
  const state = lobby && (lobby.status === 'open' ? t.online.notStarted : t.online.round(lobby.round))
  return (
    <Link to={`/lobby/${code}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-4 py-3 hover:opacity-90">
      <span className="min-w-0 flex-1">
        <span className="block text-lg leading-snug font-semibold break-words">{titleOf(game, t.lobby.title)}</span>
        {lobby && (
          <>
            <span className="block text-sm opacity-85">{[lobby.name && t.lobby.title(code), state].filter(Boolean).join(' · ')}</span>
            <span className="block truncate text-sm opacity-85">{players.join(', ')}</span>
          </>
        )}
      </span>
      <Icon name="arrow" />
    </Link>
  )
}
