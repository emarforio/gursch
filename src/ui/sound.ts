import { useSyncExternalStore } from 'react'

/**
 * Small table sounds made with the Web Audio API, so there are no files to
 * load: a whoosh when cards are dealt, a soft snap when cards are played, two
 * falling notes when a trade is declined and a ping when it is your turn. Sound can be turned off; the choice is saved on
 * the device under `gursch.v1.sound`.
 */

const KEY = 'gursch.v1.sound'
const listeners = new Set<() => void>()

function readOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}

let on = readOn()

export function setSoundOn(value: boolean) {
  on = value
  try {
    localStorage.setItem(KEY, value ? 'on' : 'off')
  } catch {
    // Not essential: sound is on again next time.
  }
  listeners.forEach((l) => l())
  if (value) unlock()
}

export function useSoundOn(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => on,
  )
}

let ctx: AudioContext | null = null

/** Browsers only allow sound after the user has touched the page, so the audio starts on the first tap. */
function unlock() {
  if (typeof AudioContext === 'undefined') return
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume()
}

if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', unlock, { passive: true })
  window.addEventListener('keydown', unlock)
}

function ready(): AudioContext | null {
  if (!on || !ctx || ctx.state !== 'running') return null
  return ctx
}

/** A burst of noise through a band-pass filter that sweeps, like a card sliding across the table. */
function noise(a: AudioContext, at: number, length: number, from: number, to: number, volume: number) {
  const buffer = a.createBuffer(1, Math.ceil(a.sampleRate * length), a.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  const src = a.createBufferSource()
  src.buffer = buffer
  const filter = a.createBiquadFilter()
  filter.type = 'bandpass'
  filter.Q.value = 1.2
  filter.frequency.setValueAtTime(from, at)
  filter.frequency.exponentialRampToValueAtTime(to, at + length)
  const gain = a.createGain()
  gain.gain.setValueAtTime(0.0001, at)
  gain.gain.exponentialRampToValueAtTime(volume, at + length * 0.3)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
  src.connect(filter).connect(gain).connect(a.destination)
  src.start(at)
  src.stop(at + length)
}

/** One note that starts quickly and fades out. */
function note(a: AudioContext, type: OscillatorType, freq: number, at: number, length: number, volume: number, attack: number) {
  const osc = a.createOscillator()
  osc.type = type
  osc.frequency.value = freq
  const gain = a.createGain()
  gain.gain.setValueAtTime(0.0001, at)
  gain.gain.exponentialRampToValueAtTime(volume, at + attack)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
  osc.connect(gain).connect(a.destination)
  osc.start(at)
  osc.stop(at + length)
}

/** Cards being dealt: a few quick whooshes. */
export function playDeal(cards = 4) {
  const a = ready()
  if (!a) return
  const n = Math.min(Math.max(cards, 1), 6)
  for (let i = 0; i < n; i++) noise(a, a.currentTime + i * 0.07, 0.16, 900, 3200, 0.25)
}

/** Cards put on the table, after `delay` seconds when they are still on their way. */
export function playCard(delay = 0) {
  const a = ready()
  if (!a) return
  noise(a, a.currentTime + delay, 0.06, 2500, 1200, 0.3)
}

/** A set taking the lead: three quick rising notes for a troffel, a small fanfare for a foffel. A doffel is common, so it only has the snap of its cards. */
export function playSet(size: 2 | 3 | 4) {
  const a = ready()
  if (!a || size === 2) return
  const notes = size === 3 ? [523.25, 659.25, 783.99] : [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5]
  const step = size === 3 ? 0.09 : 0.12
  notes.forEach((freq, i) => {
    const last = i === notes.length - 1
    note(a, 'triangle', freq, a.currentTime + i * step, last ? (size === 3 ? 0.45 : 0.9) : 0.16, 0.22, 0.015)
  })
}

/** How long the sound of a declined trade is the only one to be heard, in seconds. */
export const DECLINED_LENGTH = 0.45

/** A suggested open trade declined: two low, falling notes. */
export function playDeclined() {
  const a = ready()
  if (!a) return
  note(a, 'triangle', 311.13, a.currentTime, 0.18, 0.28, 0.015)
  note(a, 'triangle', 233.08, a.currentTime + 0.15, 0.4, 0.28, 0.015)
}

/** Your turn: a short, clear ping, after `delay` seconds when another sound comes first. Phones that can also vibrate briefly. */
export function playTurn(delay = 0) {
  if (on && typeof navigator.vibrate === 'function') navigator.vibrate(60)
  const a = ready()
  if (!a) return
  const at = a.currentTime + delay
  note(a, 'sine', 1318.5, at, 0.5, 0.2, 0.01)
  note(a, 'sine', 1760, at + 0.09, 0.5, 0.2, 0.01)
}
