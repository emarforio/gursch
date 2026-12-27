import { useEffect, useRef, useState } from 'react'
import { dealCap, decksOf, maxDeal } from '../../domain/deal'
import type { Lobby } from '../../domain/game/lobby'
import type { SessionConfig } from '../../domain/types'
import type { Dictionary } from '../../i18n'
import { useT } from '../../i18n'
import { Button } from '../components/Button'
import { Icon } from '../components/Icon'

/** The deal and money settings, for the players of an online game to read. */

type Row = { label: string; value: string }

/** The settings for the rounds after the first as text. Two settings that read the same play the same. */
function describe(t: Dictionary, config: SessionConfig, players: number): Row[] {
  const rule = config.dealRule
  const decks = decksOf(config)
  const top = maxDeal(players, decks)
  const deal =
    rule.mode === 'fixed'
      ? `${t.config.fixedNote} ${t.play.cardCount(Math.min(rule.fixed ?? config.startCards, top))}.`
      : `${rule.mode === 'difference' ? t.config.differenceNote : t.config.loserScoreNote} ${t.config.atMost(dealCap(rule, players, decks), players)}`
  return [
    { label: t.config.decks, value: String(decks) },
    { label: t.config.followingRounds, value: deal },
    { label: t.config.moneyFormula, value: config.formula },
  ]
}

/** The rows of `after` that differ from `before`. */
function changes(t: Dictionary, before: SessionConfig, after: SessionConfig, players: number): Row[] {
  const old = describe(t, before, players)
  return describe(t, after, players).filter((row, i) => row.value !== old[i]!.value)
}

function Rows({ rows }: { rows: Row[] }) {
  return (
    <dl className="space-y-2">
      {rows.map((r) => (
        <div key={r.label}>
          <dt className="text-sm text-muted">{r.label}</dt>
          <dd className="break-words font-medium">{r.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** The settings before the game starts, with the cards of the first round. */
export function RulesSummary({ config, players }: { config: SessionConfig; players: number }) {
  const t = useT()
  const count = Math.max(players, 2)
  const first = { label: t.config.firstRound, value: String(Math.min(config.startCards, maxDeal(count, decksOf(config)))) }
  return <Rows rows={[first, ...describe(t, config, count)]} />
}

/** The settings in use, and what the host has changed for the next round. */
export function RulesDialog({ lobby, onClose }: { lobby: Lobby; onClose: () => void }) {
  const t = useT()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current?.showModal(), [])
  const players = lobby.seats.length
  const current = lobby.session?.config ?? lobby.config
  const coming = changes(t, current, lobby.config, players)
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current.close()}
      aria-labelledby="rules-title"
      className="m-auto max-h-[80vh] w-[min(24rem,calc(100%-2rem))] rounded-2xl bg-surface p-0 text-text backdrop:bg-black/50"
    >
      <div className="p-4">
        <h2 id="rules-title" className="mb-3 text-lg font-bold">
          {t.common.dealAndMoney}
        </h2>
        <Rows rows={describe(t, current, players)} />
        {coming.length > 0 && (
          <div className="mt-4 border-t border-line pt-3">
            <h3 className="mb-2 font-semibold">{t.lobby.fromNextRound}</h3>
            <Rows rows={coming} />
          </div>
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

const SEEN_KEY = 'gursch.v1.seenRules'

/** The settings this player has last seen in this lobby, or null when it is new to them. */
function readSeen(code: string): SessionConfig | null {
  try {
    const saved = JSON.parse(localStorage.getItem(SEEN_KEY) ?? 'null') as { code: string; config: SessionConfig } | null
    return saved?.code === code ? saved.config : null
  } catch {
    return null
  }
}

function writeSeen(code: string, config: SessionConfig) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify({ code, config }))
  } catch {
    // Not essential: the notice is then only remembered while the page is open.
  }
}

/**
 * Tells a player that the host has changed the settings, until they dismiss it.
 * What they have seen is kept on the device, so a change made while the app was
 * closed is not missed. It lies on top of the page, so the table does not move.
 */
export function RulesNotice({ lobby }: { lobby: Lobby }) {
  const t = useT()
  const [seen, setSeen] = useState(() => readSeen(lobby.id) ?? lobby.session?.config ?? lobby.config)
  useEffect(() => writeSeen(lobby.id, seen), [lobby.id, seen])

  const players = lobby.seats.length
  const changed = changes(t, seen, lobby.config, players)
  // Between rounds the change is already in the session, but it still only counts for the round to come.
  const coming = lobby.game?.phase === 'over' || changes(t, lobby.session?.config ?? lobby.config, lobby.config, players).length > 0

  return (
    <div className="pointer-events-none fixed inset-x-0 top-16 z-10 px-4" role="status">
      {changed.length > 0 && (
        <div className="pointer-events-auto mx-auto max-w-md rounded-xl bg-surface p-3 shadow-lg ring-1 ring-line">
          <p className="font-semibold">{t.lobby.rulesChanged}</p>
          <p className="mb-2 text-sm text-muted">{coming ? t.lobby.fromNextRound : t.lobby.inUseNow}</p>
          <Rows rows={changed} />
          <Button size="sm" variant="primary" className="mt-3 flex items-center gap-1.5" onClick={() => setSeen(lobby.config)}>
            <Icon name="check" size={16} />
            {t.lobby.gotIt}
          </Button>
        </div>
      )}
    </div>
  )
}
