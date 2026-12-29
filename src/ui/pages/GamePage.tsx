import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { firebaseConfigured } from '../../data/config'
import { newId, useStore } from '../../data/store'
import { dealHint, decksOf, maxDeal } from '../../domain/deal'
import { currentDeal, suggestedDeal } from '../../domain/session'
import type { Round, Session } from '../../domain/types'
import { useT } from '../../i18n'
import { Stepper } from '../components/Controls'
import { Icon } from '../components/Icon'
import { RoundEntry } from '../components/RoundEntry'
import type { RoundResult } from '../components/RoundEntry'
import { ScoreTable } from '../components/ScoreTable'
import { ShareDialog, SharePanel } from '../components/SharePanel'
import { peopleOf, titleOf } from '../format'
import { useWakeLock } from '../wakeLock'

export function GamePage({ session }: { session: Session }) {
  const players = useStore((s) => s.players)
  const repo = useStore((s) => s.repo)
  const navigate = useNavigate()
  const t = useT()
  const person = peopleOf(session, players)
  const seats = session.seats
  const cards = currentDeal(session)
  const suggested = suggestedDeal(session)
  const decks = decksOf(session.config)
  const hint = dealHint(cards)
  // The session as it was before the round just saved here, so that round can be undone.
  const [beforeSave, setBeforeSave] = useState<Session | null>(null)
  const [sharing, setSharing] = useState(false)
  const last = session.rounds.at(-1)
  const canUndo = beforeSave !== null && last !== undefined && beforeSave.rounds.length === session.rounds.length - 1

  useWakeLock(true)

  function save(result: RoundResult) {
    const round: Round = {
      id: newId(),
      at: Date.now(),
      seats,
      cardsDealt: cards,
      formula: session.config.formula,
      ...result,
    }
    const { dealOverride: _used, ...rest } = session
    repo.saveSession({ ...rest, rounds: [...session.rounds, round] })
    setBeforeSave(session)
  }

  function undo() {
    if (!canUndo) return
    // Takes the round away again and brings back a manual deal that was set for it.
    const { dealOverride: _now, ...rest } = session
    repo.saveSession({
      ...rest,
      rounds: session.rounds.slice(0, -1),
      ...(beforeSave.dealOverride === undefined ? {} : { dealOverride: beforeSave.dealOverride }),
    })
    setBeforeSave(null)
  }

  function setDeal(v: number) {
    const { dealOverride: _old, ...rest } = session
    repo.saveSession(v === suggested ? rest : { ...rest, dealOverride: v })
  }

  // The icon above the label, so three fit side by side on a phone and are told apart at a glance.
  const link = 'flex min-h-16 flex-col items-center justify-center gap-1 rounded-lg bg-sunken px-2 py-2 text-center text-sm leading-tight font-medium'

  return (
    <section>
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">{t.game.round(session.rounds.length + 1)}</h1>
          <p className="text-sm text-muted">
            {t.game.deal(cards)}
            {decks > 1 && ` · ${t.config.deckCount(decks)}`}
            {cards !== suggested && ` ${t.game.ruleSays(suggested)}`}
          </p>
        </div>
        <Stepper label={t.game.cardsToDeal} value={cards} min={1} max={maxDeal(seats.length, decks)} onChange={setDeal} />
      </div>
      {hint && <p className="mt-2 rounded-lg bg-sunken px-3 py-2 text-sm">{t.game.hints[hint]}</p>}

      <div className="mt-4">
        <RoundEntry
          key={`${session.rounds.length}:${seats.join()}`}
          seats={seats}
          person={person}
          formula={session.config.formula}
          cards={cards}
          decks={decks}
          onSave={save}
        />
      </div>

      {canUndo && (
        <p className="mt-3 flex items-center justify-between gap-3 text-sm text-muted" role="status">
          {t.game.saved(session.rounds.length)}
          <button type="button" onClick={undo} className="-my-2 flex items-center gap-1.5 rounded-lg px-3 py-2 font-medium text-text underline">
            <Icon name="undo" size={16} />
            {t.game.undo}
          </button>
        </p>
      )}

      {/* Where to go for everything about the session other than entering scores. The labels say what is there. */}
      <div className={`mt-6 grid gap-2 ${firebaseConfigured ? 'grid-cols-3' : 'grid-cols-2'}`}>
        <Link to={`/session/${session.id}/seating`} className={link}>
          <Icon name="players" />
          {t.game.changePlayers}
        </Link>
        {firebaseConfigured && (
          <button type="button" onClick={() => setSharing(true)} className={link}>
            <Icon name="share" />
            {t.game.share}
          </button>
        )}
        <Link to={`/session/${session.id}`} className={link}>
          <Icon name="settings" />
          {t.game.manage}
        </Link>
      </div>
      {sharing && (
        <ShareDialog onClose={() => setSharing(false)}>
          <SharePanel session={session} bare />
        </ShareDialog>
      )}

      <h2 className="mt-8 mb-2 truncate font-semibold">{titleOf(session)}</h2>
      <ScoreTable session={session} person={person} onPickRound={(id) => navigate(`/session/${session.id}/round/${id}`)} />
    </section>
  )
}
