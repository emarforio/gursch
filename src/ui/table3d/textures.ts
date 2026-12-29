import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three'
import { suitOf, valueOf } from '../../domain/game/cards'
import type { Face } from './types'

/** Everything printed on the 3D table, and its cloth, drawn here. The other materials are photographs, see room.ts. */

type Ctx = CanvasRenderingContext2D

function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const el = document.createElement('canvas')
  el.width = w
  el.height = h
  return [el, el.getContext('2d')!]
}

function texture(el: HTMLCanvasElement, color = true, repeat?: [number, number]): CanvasTexture {
  const tex = new CanvasTexture(el)
  if (color) tex.colorSpace = SRGBColorSpace
  if (repeat) {
    tex.wrapS = tex.wrapT = RepeatWrapping
    tex.repeat.set(...repeat)
  }
  tex.anisotropy = 16
  return tex
}

/** The same numbers every time, so the wood looks the same on every visit. */
export function seeded(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 16807 + 11) % 2147483647
    return s / 2147483647
  }
}

// Cards

/** A card is drawn on a sheet of this size, and printed this much finer. */
const W = 400
const H = 560
const FINE = 1.75
const RED = '#b8261d'
const BLACK = '#17181a'
const FONT = 'Georgia, "Times New Roman", "Liberation Serif", serif'

/** A suit, `size` high, round the point it is drawn at. */
function pip(g: Ctx, suit: number, x: number, y: number, size: number, flip = false) {
  g.save()
  g.translate(x, y)
  g.scale(size / 100, (flip ? -size : size) / 100)
  g.beginPath()
  if (suit === 1) {
    g.moveTo(0, 48)
    g.bezierCurveTo(-14, 24, -46, 6, -46, -20)
    g.bezierCurveTo(-46, -52, -8, -54, 0, -24)
    g.bezierCurveTo(8, -54, 46, -52, 46, -20)
    g.bezierCurveTo(46, 6, 14, 24, 0, 48)
  } else if (suit === 2) {
    g.moveTo(0, -50)
    g.quadraticCurveTo(16, -20, 38, 0)
    g.quadraticCurveTo(16, 20, 0, 50)
    g.quadraticCurveTo(-16, 20, -38, 0)
    g.quadraticCurveTo(-16, -20, 0, -50)
  } else {
    if (suit === 0) {
      g.moveTo(0, -50)
      g.bezierCurveTo(12, -26, 46, -10, 46, 14)
      g.bezierCurveTo(46, 42, 12, 42, 3, 20)
      g.lineTo(-3, 20)
      g.bezierCurveTo(-12, 42, -46, 42, -46, 14)
      g.bezierCurveTo(-46, -10, -12, -26, 0, -50)
    } else {
      for (const [cx, cy] of [[0, -26], [-24, 10], [24, 10]] as const) {
        g.moveTo(cx + 22, cy)
        g.arc(cx, cy, 22, 0, 2 * Math.PI)
      }
      g.rect(-7, -14, 14, 34)
    }
    // The stem of a spade or a club, filled by itself so that the two shapes do not cancel out where they meet.
    g.fill()
    g.beginPath()
    g.moveTo(-4, 8)
    g.quadraticCurveTo(-3, 38, -18, 49)
    g.lineTo(18, 49)
    g.quadraticCurveTo(3, 38, 4, 8)
  }
  g.fill()
  g.restore()
}

/** Where the pips lie on 2 to 10, in columns (-1 to 1) and from the top (0) to the bottom (1). */
const L = (ys: number[]): [number, number][] => ys.flatMap((y): [number, number][] => [[-1, y], [1, y]])
const PIPS: Record<number, [number, number][]> = {
  2: [[0, 0], [0, 1]],
  3: [[0, 0], [0, 0.5], [0, 1]],
  4: L([0, 1]),
  5: [...L([0, 1]), [0, 0.5]],
  6: L([0, 0.5, 1]),
  7: [...L([0, 0.5, 1]), [0, 0.25]],
  8: [...L([0, 0.5, 1]), [0, 0.25], [0, 0.75]],
  9: [...L([0, 1 / 3, 2 / 3, 1]), [0, 0.5]],
  10: [...L([0, 1 / 3, 2 / 3, 1]), [0, 1 / 6], [0, 5 / 6]],
}

function paper(g: Ctx) {
  g.fillStyle = '#fbf9f3'
  g.fillRect(0, 0, W, H)
}

/** The value and suit in a corner, large as on cards made to be read across a table. */
function corner(g: Ctx, label: string, suit: number) {
  g.font = `bold ${label.length > 1 ? 112 : 130}px ${FONT}`
  g.textAlign = 'center'
  g.textBaseline = 'alphabetic'
  g.save()
  g.translate(54, 112)
  if (label.length > 1) g.scale(0.7, 1)
  g.fillText(label, 0, 0)
  g.restore()
  pip(g, suit, 54, 168, 72)
}

function polygon(g: Ctx, points: number[], fill: string) {
  g.beginPath()
  for (let i = 0; i < points.length; i += 2) g.lineTo(points[i]!, points[i + 1]!)
  g.closePath()
  g.fillStyle = fill
  g.fill()
  g.stroke()
}

/** The upper half of a jack, queen or king, with the middle of the card at 0, 0. The lower half is the same turned round. */
function courtHalf(g: Ctx, value: number, red: boolean) {
  const main = red ? '#b3261e' : '#1f3a68'
  const other = red ? '#1f3a68' : '#b3261e'
  const gold = '#e3b341'
  const skin = '#f4dcc0'
  const hair = value === 12 ? '#8a5a2b' : value === 13 ? '#6d6a66' : '#b07a35'
  g.lineWidth = 3
  g.strokeStyle = BLACK
  g.lineJoin = 'round'

  // Robe, with a wide collar and a band of diamonds.
  polygon(g, [-112, 4, -112, -52, -74, -92, -26, -104, 26, -104, 74, -92, 112, -52, 112, 4], main)
  polygon(g, [-112, 4, -112, -52, -74, -92, -58, 4], gold)
  polygon(g, [112, 4, 112, -52, 74, -92, 58, 4], gold)
  polygon(g, [-100, 4, -100, -46, -78, -68, -68, 4], other)
  polygon(g, [100, 4, 100, -46, 78, -68, 68, 4], other)
  polygon(g, [-40, -104, 0, -22, 40, -104, 24, -110, -24, -110], gold)
  polygon(g, [-26, -108, 0, -50, 26, -108], value === 13 ? '#fbf9f3' : other)
  for (let y = -34; y <= 0; y += 17) {
    polygon(g, [0, y - 9, 8, y, 0, y + 9, -8, y], gold)
    for (const x of [-30, 30]) polygon(g, [x, y - 6, x + 6, y, x, y + 6, x - 6, y], '#fbf9f3')
  }

  // Hair behind the face: long for a queen, curled at the ends for the others.
  g.fillStyle = hair
  g.beginPath()
  const long = value === 12 ? -84 : -112
  g.moveTo(-36, -176)
  g.bezierCurveTo(-60, -150, -44, long - 20, -56, long)
  g.quadraticCurveTo(-34, long + 10, -24, long - 12)
  g.lineTo(24, long - 12)
  g.quadraticCurveTo(34, long + 10, 56, long)
  g.bezierCurveTo(44, long - 20, 60, -150, 36, -176)
  g.closePath()
  g.fill()
  g.stroke()

  // Neck and face.
  polygon(g, [-13, -122, -15, -98, 0, -86, 15, -98, 13, -122], skin)
  g.beginPath()
  g.ellipse(0, -148, 29, 36, 0, 0, 2 * Math.PI)
  g.fillStyle = skin
  g.fill()
  g.stroke()
  g.lineWidth = 2.5
  g.beginPath()
  for (const s of [-1, 1]) {
    g.moveTo(s * 18, -160)
    g.quadraticCurveTo(s * 12, -165, s * 6, -160)
    g.moveTo(s * 17, -152)
    g.quadraticCurveTo(s * 12, -156, s * 7, -152)
  }
  g.moveTo(1, -154)
  g.lineTo(-4, -140)
  g.lineTo(2, -138)
  g.stroke()
  g.fillStyle = BLACK
  for (const s of [-1, 1]) {
    g.beginPath()
    g.arc(s * 12, -152, 2.6, 0, 2 * Math.PI)
    g.fill()
  }
  g.fillStyle = '#a5352b'
  g.beginPath()
  g.ellipse(0, -128, value === 12 ? 6 : 8, 2.8, 0, 0, 2 * Math.PI)
  g.fill()
  g.lineWidth = 3

  if (value === 13) {
    // Beard and moustache.
    g.fillStyle = hair
    g.beginPath()
    g.moveTo(-29, -146)
    g.bezierCurveTo(-30, -104, -10, -92, 0, -84)
    g.bezierCurveTo(10, -92, 30, -104, 29, -146)
    g.bezierCurveTo(20, -132, 14, -137, 0, -137)
    g.bezierCurveTo(-14, -137, -20, -132, -29, -146)
    g.fill()
    g.stroke()
    g.fillStyle = '#a5352b'
    g.fillRect(-7, -128, 14, 4)
    // Crown with points and stones.
    polygon(g, [-38, -174, -46, -218, -24, -196, -14, -226, 0, -198, 14, -226, 24, -196, 46, -218, 38, -174], gold)
    polygon(g, [-38, -186, 38, -186, 38, -172, -38, -172], other)
    g.fillStyle = main
    for (const x of [-46, -14, 14, 46]) {
      g.beginPath()
      g.arc(x, x === -46 || x === 46 ? -219 : -227, 5, 0, 2 * Math.PI)
      g.fill()
      g.stroke()
    }
    // Sword.
    polygon(g, [86, 4, 86, -186, 92, -202, 98, -186, 98, 4], '#d9dde0')
    polygon(g, [70, -84, 114, -84, 114, -74, 70, -74], gold)
  } else if (value === 12) {
    // Crown with round arches, and a flower in the hand.
    polygon(g, [-32, -176, -36, -200, 36, -200, 32, -176], gold)
    for (const x of [-24, 0, 24]) {
      g.beginPath()
      g.arc(x, -203, 11, Math.PI, 0)
      g.fillStyle = main
      g.fill()
      g.stroke()
    }
    g.strokeStyle = '#2f6b3c'
    g.lineWidth = 5
    g.beginPath()
    g.moveTo(-86, 0)
    g.quadraticCurveTo(-94, -50, -84, -104)
    g.stroke()
    g.strokeStyle = BLACK
    g.lineWidth = 2.5
    for (let i = 0; i < 6; i++) {
      g.beginPath()
      g.arc(-84 + 12 * Math.cos((i * Math.PI) / 3), -116 + 12 * Math.sin((i * Math.PI) / 3), 9, 0, 2 * Math.PI)
      g.fillStyle = red ? '#e58e86' : '#fbf9f3'
      g.fill()
      g.stroke()
    }
    g.beginPath()
    g.arc(-84, -116, 8, 0, 2 * Math.PI)
    g.fillStyle = gold
    g.fill()
    g.stroke()
  } else {
    // A flat cap with a feather, and a halberd.
    g.beginPath()
    g.moveTo(-42, -172)
    g.bezierCurveTo(-52, -206, 40, -216, 44, -176)
    g.closePath()
    g.fillStyle = main
    g.fill()
    g.stroke()
    polygon(g, [-42, -178, 44, -182, 42, -170, -40, -168], gold)
    g.beginPath()
    g.moveTo(22, -190)
    g.bezierCurveTo(40, -232, 74, -222, 80, -188)
    g.bezierCurveTo(62, -204, 48, -200, 22, -190)
    g.fillStyle = '#fbf9f3'
    g.fill()
    g.stroke()
    polygon(g, [-94, 4, -94, -190, -87, -190, -87, 4], '#7a5230')
    polygon(g, [-90, -216, -80, -188, -62, -178, -74, -150, -90, -162, -104, -176], '#d9dde0')
  }
}

function court(g: Ctx, value: number, suit: number) {
  const red = suit === 1 || suit === 2
  const [x, y, w, h] = [102, 48, 196, 464]
  g.fillStyle = '#fdf6e3'
  g.fillRect(x, y, w, h)
  for (const turn of [0, Math.PI]) {
    g.save()
    g.translate(W / 2, H / 2)
    g.rotate(turn)
    g.beginPath()
    g.rect(-w / 2, -h / 2, w, h / 2)
    g.clip()
    g.scale(0.87, 0.94)
    courtHalf(g, value, red)
    g.fillStyle = red ? RED : BLACK
    pip(g, suit, -78, value === 11 ? -128 : -206, 44)
    g.restore()
  }
  g.fillStyle = '#e3b341'
  g.strokeStyle = BLACK
  g.lineWidth = 2.5
  g.fillRect(x, H / 2 - 5, w, 10)
  g.strokeRect(x, H / 2 - 5, w, 10)
  g.strokeStyle = '#1f3a68'
  g.lineWidth = 3.5
  g.strokeRect(x, y, w, h)
}

/**
 * The front of a card with a very large value in the corner, as on cards made
 * for people who see badly. Used on the felt, where the others' cards are small.
 */
function jumbo(g: Ctx, text: string, value: number, suit: number, ink: string) {
  if (value > 10 && value < 14) {
    g.save()
    g.translate(138, 128)
    g.scale(0.8, 0.8)
    court(g, value, suit)
    g.restore()
  }
  g.fillStyle = ink
  g.textAlign = 'left'
  g.textBaseline = 'alphabetic'
  g.font = `bold ${text.length > 1 ? 218 : 262}px ${FONT}`
  g.save()
  g.translate(16, 200)
  if (text.length > 1) g.scale(0.78, 1)
  g.fillText(text, 0, 0)
  g.restore()
  pip(g, suit, 88, 294, 136)
  if (value <= 10 || value === 14) pip(g, suit, 262, 396, 246)
}

/** The front of a card. `label` gives the value as the language writes it. */
export function faceTexture(face: Face, label: (value: number) => string, large = false): CanvasTexture {
  const [el, g] = canvas(W * FINE, H * FINE)
  g.scale(FINE, FINE)
  paper(g)
  const n = Number(face.slice(1))
  if (face[0] === 'c') {
    const value = valueOf(n)
    const suit = suitOf(n)
    const ink = suit === 1 || suit === 2 ? RED : BLACK
    g.fillStyle = ink
    if (large) {
      jumbo(g, label(value), value, suit, ink)
      return texture(el)
    }
    if (value > 10 && value < 14) court(g, value, suit)
    else if (value === 14) pip(g, suit, W / 2, H / 2, suit === 0 ? 210 : 160)
    else for (const [x, y] of PIPS[value]!) pip(g, suit, W / 2 + 4 + x * 64, 92 + y * 376, 70, y > 0.5)
    g.fillStyle = ink
    for (const turn of [0, Math.PI]) {
      g.save()
      g.translate(W / 2, H / 2)
      g.rotate(turn)
      g.translate(-W / 2, -H / 2)
      corner(g, label(value), suit)
      g.restore()
    }
  } else {
    // Only the value or the sum was recorded, so there is no suit to show.
    const text = face[0] === 'v' ? label(n) : String(n)
    g.fillStyle = BLACK
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = `bold ${text.length > 2 ? 170 : text.length > 1 ? 220 : 290}px ${FONT}`
    g.fillText(text, W / 2, H / 2 + 12)
    g.strokeStyle = 'rgba(23,24,26,0.35)'
    g.lineWidth = 4
    g.strokeRect(30, 30, W - 60, H - 60)
  }
  return texture(el)
}

/** The back: a dark red lattice with a white edge, the same either way up. */
export function backTexture(): CanvasTexture {
  const [el, g] = canvas(W * FINE, H * FINE)
  g.scale(FINE, FINE)
  paper(g)
  const m = 24
  g.save()
  g.beginPath()
  g.roundRect(m, m, W - 2 * m, H - 2 * m, 16)
  g.clip()
  g.fillStyle = '#7d1f24'
  g.fillRect(0, 0, W, H)
  g.strokeStyle = 'rgba(251,238,214,0.62)'
  g.lineWidth = 3
  for (let i = -H; i < W + H; i += 32) {
    g.beginPath()
    g.moveTo(W / 2 + i - H, 0)
    g.lineTo(W / 2 + i, H)
    g.moveTo(W / 2 + i, 0)
    g.lineTo(W / 2 + i - H, H)
    g.stroke()
  }
  g.fillStyle = 'rgba(251,238,214,0.8)'
  for (let y = 0; y <= H; y += 32) {
    for (let x = 0; x <= W; x += 32) {
      g.beginPath()
      g.arc(x + 8, y + 8, 3.6, 0, 2 * Math.PI)
      g.fill()
    }
  }
  g.restore()
  g.strokeStyle = '#7d1f24'
  g.lineWidth = 5
  g.beginPath()
  g.roundRect(m + 14, m + 14, W - 2 * m - 28, H - 2 * m - 28, 10)
  g.stroke()
  // A medallion with the four suits.
  g.beginPath()
  g.ellipse(W / 2, H / 2, 84, 84, 0, 0, 2 * Math.PI)
  g.fillStyle = '#fbeed6'
  g.fill()
  g.lineWidth = 7
  g.stroke()
  g.fillStyle = '#7d1f24'
  for (let s = 0; s < 4; s++) {
    g.save()
    g.translate(W / 2, H / 2)
    g.rotate((s * Math.PI) / 2)
    pip(g, s, 0, -42, 48)
    g.restore()
  }
  return texture(el)
}

/** The "New" marker on a card just got in a trade. */
export function tagTexture(text: string): CanvasTexture {
  const [el, g] = canvas(160, 72)
  g.fillStyle = '#fbbf24'
  g.fillRect(0, 0, 160, 72)
  g.fillStyle = '#000'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = 'bold 50px system-ui, sans-serif'
  g.fillText(text.toUpperCase(), 80, 39, 148)
  return texture(el)
}

/** A soft dark edge, laid under a card in the hand to lift it off the one behind. */
export function shadeTexture(): CanvasTexture {
  const [el, g] = canvas(128, 168)
  g.filter = 'blur(9px)'
  g.fillStyle = 'rgba(0,0,0,0.75)'
  g.beginPath()
  g.roundRect(18, 18, 92, 132, 10)
  g.fill()
  return texture(el)
}

/** A round pool of light. */
export function glowTexture(): CanvasTexture {
  const [el, g] = canvas(256, 256)
  const fade = g.createRadialGradient(128, 128, 10, 128, 128, 126)
  fade.addColorStop(0, 'rgba(255,196,84,0.85)')
  fade.addColorStop(0.55, 'rgba(255,186,64,0.42)')
  fade.addColorStop(1, 'rgba(255,180,50,0)')
  g.fillStyle = fade
  g.fillRect(0, 0, 256, 256)
  return texture(el)
}

/** Text printed on the felt. The font shrinks until each line fits. */
export function printTexture(lines: string[]): CanvasTexture {
  const [el, g] = canvas(1400, 560)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = 'rgba(242,245,239,0.92)'
  const sizes = [62, 132, 60, 60]
  const total = lines.reduce((sum, _, i) => sum + (sizes[i] ?? 60) * 1.3, 0)
  let y = 280 - total / 2
  lines.forEach((line, i) => {
    let size = sizes[i] ?? 60
    const height = size * 1.3
    const font = () => (g.font = `${i === 0 ? 600 : 700} ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`)
    font()
    while (size > 28 && g.measureText(line).width > 1340) {
      size -= 2
      font()
    }
    g.fillText(line, 700, y + height / 2, 1380)
    y += height
  })
  return texture(el)
}

// Materials

/** Wool: short fibres in every direction. */
export function feltTexture(): CanvasTexture {
  const S = 1024
  const random = seeded(7)
  const [el, g] = canvas(S, S)
  g.fillStyle = '#17603f'
  g.fillRect(0, 0, S, S)
  for (let i = 0; i < 60000; i++) {
    const x = random() * S
    const y = random() * S
    const a = random() * Math.PI
    const len = 4 + random() * 10
    g.strokeStyle = random() > 0.5 ? 'rgba(70,150,106,0.17)' : 'rgba(4,40,24,0.2)'
    g.lineWidth = 0.9
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len)
    g.stroke()
  }
  return texture(el, true, [1, 1])
}

/** A clay chip in this colour with its value on it, and its edge with white marks. */
export function chipTextures(color: string, value: number): { face: CanvasTexture; edge: CanvasTexture } {
  const white = '#efe9da'
  const [f, g] = canvas(512, 512)
  g.scale(2, 2)
  g.fillStyle = color
  g.fillRect(0, 0, 256, 256)
  g.translate(128, 128)
  g.fillStyle = white
  for (let i = 0; i < 8; i++) {
    g.rotate(Math.PI / 4)
    g.fillRect(-14, 98, 28, 34)
  }
  g.strokeStyle = white
  g.lineWidth = 3
  g.beginPath()
  g.arc(0, 0, 90, 0, 2 * Math.PI)
  g.stroke()
  g.beginPath()
  g.arc(0, 0, 80, 0, 2 * Math.PI)
  g.fill()
  const text = value >= 1000 ? `${value / 1000}K` : String(value)
  g.fillStyle = color
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `bold ${text.length > 2 ? 78 : 104}px ${FONT}`
  g.fillText(text, 0, 6)
  const [e, h] = canvas(1024, 32)
  h.fillStyle = color
  h.fillRect(0, 0, 1024, 32)
  h.fillStyle = white
  for (let i = 0; i < 8; i++) h.fillRect(i * 128 + 36, 0, 56, 32)
  // A dark line where one chip lies on the next.
  h.fillStyle = 'rgba(0,0,0,0.55)'
  h.fillRect(0, 0, 1024, 3)
  h.fillRect(0, 29, 1024, 3)
  return { face: texture(f), edge: texture(e) }
}

// Name boards

export type Plate = {
  name: string
  /** An emoji, or a picture as a data URL. Without either the first letter of the name is used. */
  emoji?: string
  picture?: string
  /** Green on this player's turn, and grey when they are out of the trick. */
  state: 'plain' | 'turn' | 'out'
}

/** The size of a name board on the sheet it is drawn on. The part below `PLATE_TEXT` is hidden behind the cards. */
export const PLATE = [860, 330] as const
export const PLATE_TEXT = 250

/** Draws a name board. Can be called again on the same sheet when it changes. */
export function drawPlate(tex: CanvasTexture, plate: Plate, picture: HTMLImageElement | null) {
  const el = tex.image as HTMLCanvasElement
  const g = el.getContext('2d')!
  const [w, h] = PLATE
  const turn = plate.state === 'turn'
  const out = plate.state === 'out'
  g.clearRect(0, 0, w, h)
  g.fillStyle = turn ? '#14573f' : out ? '#a39d90' : '#f3ecdc'
  g.beginPath()
  g.roundRect(0, 0, w, h, 44)
  g.fill()
  g.strokeStyle = turn ? '#f2c14e' : out ? '#7d7464' : '#b08d4a'
  g.lineWidth = turn ? 16 : 7
  g.beginPath()
  g.roundRect(18, 18, w - 36, h - 36, 30)
  g.stroke()

  const [x, y, r] = [140, PLATE_TEXT / 2 + 8, 88]
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  if (picture) {
    g.save()
    g.beginPath()
    g.arc(x, y, r, 0, 2 * Math.PI)
    g.clip()
    g.drawImage(picture, x - r, y - r, 2 * r, 2 * r)
    g.restore()
  } else if (plate.emoji) {
    g.fillStyle = '#000'
    g.font = `152px 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif`
    g.fillText(plate.emoji, x, y + 10)
  } else {
    g.fillStyle = turn ? 'rgba(255,255,255,0.15)' : 'rgba(29,30,32,0.12)'
    g.beginPath()
    g.arc(x, y, r, 0, 2 * Math.PI)
    g.fill()
    g.fillStyle = turn ? '#fff' : '#3d3a34'
    g.font = `bold 100px ${FONT}`
    g.fillText([...plate.name][0]?.toUpperCase() ?? '?', x, y + 7)
  }

  // The name, over two lines when that makes it larger.
  const left = 256
  const room = w - left - 48
  const words = plate.name.split(' ')
  const font = (size: number) => (g.font = `bold ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`)
  g.textAlign = 'left'
  g.fillStyle = turn ? '#ffffff' : '#1d1e20'
  const fit = (lines: string[], most: number) => {
    font(most)
    return Math.min(most, Math.floor((most * room) / Math.max(...lines.map((l) => g.measureText(l).width), 1)))
  }
  let lines = [plate.name]
  let size = fit(lines, 136)
  for (let i = 1; i < words.length; i++) {
    const two = [words.slice(0, i).join(' '), words.slice(i).join(' ')]
    const s = fit(two, 94)
    if (s > size) [lines, size] = [two, s]
  }
  font(size)
  lines.forEach((line, i) => g.fillText(line, left, y + 4 + (i - (lines.length - 1) / 2) * size * 1.04))
  tex.needsUpdate = true
}

export function plateTexture(): CanvasTexture {
  return texture(canvas(...PLATE)[0])
}

// The crowd

/** One of the people watching, out of focus as a camera would see them: a shape, a face and clothes, and nothing more. */
export function onlookerTexture(random: () => number): CanvasTexture {
  const [el, g] = canvas(256, 512)
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!
  const skin = pick(['#d9a27c', '#b97c55', '#8a573a', '#e3b391', '#6a4029'])
  const hair = pick(['#17100d', '#2c1b11', '#5d3a1c', '#a27a3f', '#77736f', '#1d1310'])
  const cloth = pick(['#15161c', '#1b2030', '#26262b', '#4a1218', '#12131a', '#2d2417', '#b9ae9a', '#5c1a2c', '#1c2a24', '#17171c'])
  const wide = 0.9 + random() * 0.2
  const lean = (random() - 0.5) * 16
  const oval = (x: number, y: number, rx: number, ry: number, fill: string, turn = 0) => {
    g.fillStyle = fill
    g.beginPath()
    g.ellipse(x, y, rx, ry, turn, 0, 2 * Math.PI)
    g.fill()
  }
  g.filter = 'blur(6px)'
  // Body and arms, lit from the table in front of them.
  const light = g.createLinearGradient(0, 110, 0, 500)
  light.addColorStop(0, 'rgba(255,206,150,0.34)')
  light.addColorStop(0.5, 'rgba(255,190,120,0.08)')
  light.addColorStop(1, 'rgba(0,0,0,0.55)')
  const body = new Path2D()
  body.moveTo(128 - 28, 122)
  body.bezierCurveTo(128 - 84 * wide, 134, 128 - 92 * wide, 190, 128 - 84 * wide, 300)
  body.lineTo(128 - 66 * wide, 505)
  body.lineTo(128 + 66 * wide, 505)
  body.lineTo(128 + 84 * wide, 300)
  body.bezierCurveTo(128 + 92 * wide, 190, 128 + 84 * wide, 134, 128 + 28, 122)
  g.fillStyle = cloth
  g.fill(body)
  g.fillStyle = light
  g.fill(body)
  // An open jacket with a shirt, or something held up in front.
  const kind = random()
  if (kind < 0.45) {
    g.fillStyle = pick(['#d9d2c4', '#8f8a80', '#c9b99a'])
    g.beginPath()
    g.moveTo(112, 124)
    g.lineTo(144, 124)
    g.lineTo(130, 214)
    g.fill()
  } else if (kind < 0.68) {
    for (const s of [-1, 1]) oval(128 + s * 26, 226, 15, 13, skin)
    if (kind < 0.56) {
      // A phone, filming.
      g.fillStyle = '#bcd6ff'
      g.fillRect(110, 196, 38, 24)
    }
  }
  // Head and hair.
  const x = 128 + lean
  if (random() < 0.4) oval(x, 92, 47, 66, hair)
  g.fillStyle = skin
  g.fillRect(x - 15, 96, 30, 36)
  oval(x, 72, 33, 43, skin)
  oval(x, 47, 37, 27, hair)
  oval(x + 6, 82, 17, 20, 'rgba(255,214,170,0.35)')
  return texture(el)
}
