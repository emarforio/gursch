import { useRef, useState } from 'react'
import { EMOTES } from '../../domain/game/emotes'
import type { Emote } from '../../domain/game/emotes'
import { useT } from '../../i18n'
import { Felt, onEllipse, seatAngle } from '../components/Felt'
import { EmoteBubbles, EmoteFace, EmoteGrid } from '../online/Emotes'
import type { Shown } from '../online/Emotes'

/**
 * A page for looking at the emotes, at /emotes. Nothing links to it: it is for
 * whoever draws them. It uses the same parts as the table.
 */
export function EmotesPage() {
  const t = useT()
  const [shown, setShown] = useState<Shown>({})
  const count = useRef(0)
  const seat = () => onEllipse(seatAngle(0, 1), 36, 0)

  function play(emote: Emote) {
    const n = ++count.current
    setShown({ me: { emote, n } })
    setTimeout(() => setShown((s) => (s.me?.n === n ? {} : s)), 3000)
  }

  return (
    <section>
      <h1 className="text-2xl font-bold">{t.play.emotes}</h1>
      <div className="mt-4 grid items-center gap-4 sm:grid-cols-2">
        <div className="relative h-56">
          <Felt inset="inset-0" />
          <div className="absolute -translate-x-1/2 -translate-y-1/2 rounded-xl bg-surface px-4 py-2 text-center shadow-md" style={{ ...seat(), top: '65%' }}>
            <span className="block text-xl leading-none">🦊</span>
            <span className="text-sm font-semibold">{t.play.you}</span>
          </div>
          <EmoteBubbles shown={shown} seats={['me']} nameOf={() => t.play.you} place={() => ({ left: '50%', top: '65%' })} />
        </div>
        <div className="mx-auto rounded-2xl bg-surface p-2 shadow-lg ring-1 ring-line">
          <EmoteGrid onPick={play} />
        </div>
      </div>
      <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {EMOTES.map((emote) => (
          <li key={emote} className="flex flex-col items-center rounded-xl bg-surface p-3">
            <span className="text-8xl leading-none">
              <EmoteFace emote={emote} />
            </span>
            <span className="mt-2 text-sm text-muted">{t.emotes[emote]}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
