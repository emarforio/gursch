import { Link, useNavigate, useParams } from 'react-router-dom'
import { useStore } from '../../data/store'
import type { SessionConfig } from '../../domain/types'
import { useT } from '../../i18n'
import { Button } from '../components/Button'
import { ConfigEditor, isConfigValid } from '../components/ConfigEditor'
import { ConfirmButton } from '../components/Controls'
import { Icon } from '../components/Icon'
import { ScoreTable } from '../components/ScoreTable'
import { SettleUp } from '../components/SettleUp'
import { SharePanel } from '../components/SharePanel'
import { fmtDate, peopleOf } from '../format'

export function SessionPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const players = useStore((s) => s.players)
  const sessions = useStore((s) => s.sessions)
  const settings = useStore((s) => s.settings)
  const repo = useStore((s) => s.repo)
  const session = sessions.find((s) => s.id === id)
  const t = useT()

  if (!session) {
    return (
      <section>
        <h1 className="text-2xl font-bold">{t.session.notFound}</h1>
        <Link to="/history" className="mt-3 inline-block text-accent underline">
          {t.session.backToHistory}
        </Link>
      </section>
    )
  }

  const person = peopleOf(session, players)
  const ended = session.endedAt !== undefined
  const isCurrent = settings.currentSessionId === session.id && !ended
  const otherRunning = sessions.some((s) => s.id === settings.currentSessionId && s.id !== session.id && !s.endedAt)
  const rounds = session.rounds.length
  // An online game is run by its lobby: the deal, the money and the players are changed there, not here.
  const online = session.lobby !== undefined

  function setConfig(config: SessionConfig) {
    repo.saveSession({ ...session!, config })
  }

  function end() {
    const { currentSessionId: _done, ...rest } = settings
    repo.saveSession({ ...session!, endedAt: Date.now() })
    repo.saveSettings(rest)
  }

  function reopen() {
    const { endedAt: _reopened, ...rest } = session!
    repo.saveSession(rest)
    repo.saveSettings({ ...settings, currentSessionId: session!.id })
    navigate('/')
  }

  function remove() {
    if (settings.currentSessionId === session!.id) {
      const { currentSessionId: _gone, ...rest } = settings
      repo.saveSettings(rest)
    }
    repo.deleteSession(session!.id)
    navigate('/history')
  }

  return (
    <section>
      <h1 className="text-2xl font-bold">{session.name}</h1>
      <p className="mt-1 text-muted">
        {fmtDate(session.createdAt)} · {t.common.rounds(rounds)} · {ended ? t.common.ended : t.common.inProgress}
      </p>

      {online && !ended && (
        <Link
          to={`/lobby/${session.lobby}`}
          className="mt-4 flex h-11 items-center justify-center gap-2 rounded-lg bg-accent font-medium text-accent-text"
        >
          <Icon name="card" />
          {t.session.openTable}
        </Link>
      )}

      {isCurrent && (
        <Link to="/" className="mt-4 flex h-11 items-center justify-center gap-2 rounded-lg bg-accent font-medium text-accent-text">
          <Icon name="back" />
          {t.session.backToGame}
        </Link>
      )}

      {rounds > 0 && (
        <Link
          to={`/history?view=stats&session=${session.id}`}
          className="mt-3 flex h-11 items-center justify-center gap-2 rounded-lg bg-sunken font-medium"
        >
          <Icon name="stats" />
          {t.session.stats}
        </Link>
      )}

      <h2 className="mt-6 mb-2 font-semibold">{t.common.settleUp}</h2>
      <SettleUp session={session} person={person} />

      <h2 className="mt-6 mb-2 font-semibold">{t.common.scores}</h2>
      <ScoreTable session={session} person={person} onPickRound={(rid) => navigate(`/session/${session.id}/round/${rid}`)} />

      <SharePanel session={session} />

      {!ended && !online && (
        <details className="mt-6 rounded-xl bg-surface">
          <summary className="cursor-pointer px-3 py-3 font-semibold">{t.common.dealAndMoney}</summary>
          <div className="border-t border-line px-3 py-4">
            <p className="mb-4 text-sm text-muted">{t.session.settingsNote}</p>
            <ConfigEditor config={session.config} onChange={setConfig} playerCount={session.seats.length} />
            {!isConfigValid(session.config) && (
              <p className="mt-3 text-sm text-bad">{t.session.fixFormula}</p>
            )}
          </div>
        </details>
      )}

      <div className="mt-6 flex flex-wrap gap-2">
        {!ended && !online && (
          <Link to={`/session/${session.id}/seating`} className="flex h-9 items-center gap-1.5 rounded-lg bg-sunken px-3 text-sm font-medium">
            <Icon name="players" size={16} />
            {t.session.changePlayers}
          </Link>
        )}
        {!ended && <ConfirmButton label={t.session.end} onConfirm={end} icon="flag" />}
        {ended && !otherRunning && (
          <Button size="sm" className="flex items-center gap-1.5" onClick={reopen}>
            <Icon name="redeal" size={16} />
            {t.session.reopen}
          </Button>
        )}
        <ConfirmButton label={t.session.delete} onConfirm={remove} danger icon="trash" />
      </div>
    </section>
  )
}
