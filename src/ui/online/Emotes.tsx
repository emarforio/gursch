import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { EMOTES, gurkaOf } from '../../domain/game/emotes'
import type { Emote } from '../../domain/game/emotes'
import { useT } from '../../i18n'
import type { Dictionary } from '../../i18n'
import { Icon } from '../components/Icon'
import { Gurka } from './Gurka'

/** How long until the same player can send another. A little longer than the one second the security rules ask for. */
const COOLDOWN_MS = 1500

/** The emote each player is showing. `n` tells one from the next, also when it is the same emote. */
export type Shown = Record<string, { emote: string; n: number }>

/** An emote as large as the text it stands in: a cucumber, drawn a little larger as it has more in it, or an emoji. */
export function EmoteFace({ emote }: { emote: string }) {
  const gurka = gurkaOf(emote)
  return gurka ? <Gurka name={gurka} className="block h-[1.3em] w-[1.3em]" /> : <span className="color-emoji">{emote}</span>
}

/** Follows the emotes in a lobby, each shown for a moment. Pass null when there is no game to follow. `me` is this player, when at the table. */
export function useEmotes(code: string | null, me: string | null = null): Shown {
  const [shown, setShown] = useState<Shown>({})
  useEffect(() => {
    if (!code) return
    let stop = () => {}
    let cancelled = false
    let count = 0
    import('../../data/emotes')
      .then((mod) => {
        if (cancelled) return
        stop = mod.watchEmotes(code, me, (uid, emote) => {
          const n = ++count
          setShown((s) => ({ ...s, [uid]: { emote, n } }))
          setTimeout(() => setShown((s) => Object.fromEntries(Object.entries(s).filter(([, x]) => x.n !== n))), mod.SHOWN_MS)
        })
      })
      .catch(() => {})
    return () => {
      cancelled = true
      stop()
      setShown({})
    }
  }, [code, me])
  return shown
}

/** What an emote is called, for screen readers. */
const labelOf = (t: Dictionary, emote: string) => (EMOTES as readonly string[]).includes(emote) ? t.emotes[emote as Emote] : emote

type BubblesProps = {
  shown: Shown
  seats: string[]
  nameOf: (id: string) => string
  /** Where the middle of each seat is. */
  place: (index: number) => CSSProperties
  /** For the large table on a wall screen. */
  big?: boolean
}

/** The emotes above the seats. They lie on top of the table and take no taps, so nothing moves or gets in the way. */
export function EmoteBubbles({ shown, seats, nameOf, place, big = false }: BubblesProps) {
  const t = useT()
  return (
    <div role="status" className="pointer-events-none">
      {seats.map((id, i) => {
        const showing = shown[id]
        if (!showing) return null
        return (
          <div key={`${id}:${showing.n}`} className={`absolute z-10 -translate-x-1/2 ${big ? '-translate-y-[calc(100%+3rem)]' : '-translate-y-[calc(100%+1.75rem)]'}`} style={place(i)}>
            <span className="sr-only">
              {nameOf(id)}: {labelOf(t, showing.emote)}
            </span>
            <span aria-hidden className={`emote relative block rounded-2xl bg-white leading-none shadow-lg ring-1 ring-black/15 ${big ? 'p-3 text-7xl' : 'p-1.5 text-4xl'}`}>
              <EmoteFace emote={showing.emote} />
              <span aria-hidden className="absolute -bottom-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 bg-white" />
            </span>
          </div>
        )
      })}
    </div>
  )
}

/** All the emotes to pick from. */
export function EmoteGrid({ onPick }: { onPick: (emote: Emote) => void }) {
  const t = useT()
  return (
    <div role="group" aria-label={t.play.emotes} className="grid w-max grid-cols-4 gap-1">
      {EMOTES.map((emote) => (
        <button
          key={emote}
          type="button"
          aria-label={t.emotes[emote]}
          title={t.emotes[emote]}
          onClick={() => onPick(emote)}
          className="grid h-12 w-12 place-items-center rounded-lg text-3xl leading-none hover:bg-sunken active:bg-sunken"
        >
          <EmoteFace emote={emote} />
        </button>
      ))}
    </div>
  )
}

/** The button in the corner of the table and the emotes it opens. */
export function EmoteTray({ code, me }: { code: string; me: string }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [resting, setResting] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  // A tap anywhere else, or Escape, closes the tray.
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  function send(emote: Emote) {
    setOpen(false)
    setResting(true)
    timer.current = setTimeout(() => setResting(false), COOLDOWN_MS)
    // A lost emote is not worth an error message.
    import('../../data/emotes').then((mod) => mod.sendEmote(code, me, emote)).catch(() => {})
  }

  return (
    <div ref={box} className="absolute right-0 bottom-0 z-20">
      {open && (
        <div className="absolute right-0 bottom-full mb-2 rounded-2xl bg-surface p-2 shadow-lg ring-1 ring-line">
          <EmoteGrid onPick={send} />
        </div>
      )}
      <button
        type="button"
        disabled={resting}
        aria-label={t.play.emotes}
        aria-expanded={open}
        title={t.play.emotes}
        onClick={() => setOpen(!open)}
        className="grid h-11 w-11 place-items-center rounded-full bg-surface shadow-md ring-1 ring-line disabled:opacity-40"
      >
        <Icon name="smile" />
      </button>
    </div>
  )
}
