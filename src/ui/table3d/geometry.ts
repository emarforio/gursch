import { BufferGeometry, Float32BufferAttribute, Path, Shape, ShapeGeometry } from 'three'

/** The size of a card, and of everything else measured by it: a card is about 63 mm wide. */
export const CARD_W = 0.7
export const CARD_H = 0.98
export const CARD_T = 0.0045

/** The felt, half its width and half its depth. */
export const FELT_X = 5
export const FELT_Z = 3.75
/** The width of the padded edge outside the felt. */
export const RAIL = 0.72

export type XZ = readonly [x: number, z: number]

/** A point on the felt's edge scaled by `k`, for the nth of `count` seats, clockwise from the bottom. */
export function seatPoint(i: number, count: number, k = 1): XZ {
  const angle = Math.PI / 2 + (i * 2 * Math.PI) / count
  return [FELT_X * k * Math.cos(angle), FELT_Z * k * Math.sin(angle)]
}

function roundedRect<T extends Path>(path: T, w: number, h: number, r: number): T {
  const [x, y] = [w / 2, h / 2]
  path.moveTo(-x + r, -y)
  path.lineTo(x - r, -y)
  path.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false)
  path.lineTo(x, y - r)
  path.absarc(x - r, y - r, r, 0, Math.PI / 2, false)
  path.lineTo(-x + r, y)
  path.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false)
  path.lineTo(-x, -y + r)
  path.absarc(-x + r, -y + r, r, Math.PI, 1.5 * Math.PI, false)
  return path
}

/** A card facing +Z with its top at +Y. Its three parts, the front, the back and the edge, take a material each. */
export function cardGeometry(): BufferGeometry {
  const rim = roundedRect(new Shape(), CARD_W, CARD_H, 0.045).getPoints(5)
  const z = CARD_T / 2
  const pos: number[] = []
  const normal: number[] = []
  const uv: number[] = []
  const point = (x: number, y: number, side: 1 | -1) => {
    pos.push(x, y, side * z)
    normal.push(0, 0, side)
    // The back is seen from behind, so it is mirrored to read the right way.
    uv.push(0.5 + (side * x) / CARD_W, 0.5 + y / CARD_H)
  }
  for (const side of [1, -1] as const) {
    for (let i = 0; i < rim.length; i++) {
      const a = rim[i]!
      const b = rim[(i + 1) % rim.length]!
      point(0, 0, side)
      const [p, q] = side === 1 ? [a, b] : [b, a]
      point(p.x, p.y, side)
      point(q.x, q.y, side)
    }
  }
  const face = rim.length * 3
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i]!
    const b = rim[(i + 1) % rim.length]!
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
    const n = [(b.y - a.y) / len, -(b.x - a.x) / len, 0]
    for (const [p, s] of [[a, -1], [b, -1], [b, 1], [a, -1], [b, 1], [a, 1]] as const) {
      pos.push(p.x, p.y, s * z)
      normal.push(...n)
      uv.push(0, 0)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3))
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  g.addGroup(0, face, 0)
  g.addGroup(face, face, 1)
  g.addGroup(face * 2, rim.length * 6, 2)
  return g
}

/** A flat frame with rounded corners round an area of this size. */
export function frameGeometry(w: number, h: number, thick: number): ShapeGeometry {
  const shape = roundedRect(new Shape(), w + thick * 2, h + thick * 2, 0.045 + thick)
  shape.holes.push(roundedRect(new Path(), w, h, 0.045))
  return new ShapeGeometry(shape, 6)
}

/**
 * A profile led round the felt's edge. The profile is given as how far out from
 * the edge and how high each point is, going round so that the outside is to the left.
 */
export function sweep(profile: XZ[], uRepeat: number, segments = 160): BufferGeometry {
  const pos: number[] = []
  const normal: number[] = []
  const uv: number[] = []
  const index: number[] = []
  const rows = profile.length
  // How far along the profile each point is, so the texture is not stretched.
  const along = [0]
  for (let j = 1; j < rows; j++) along.push(along[j - 1]! + Math.hypot(profile[j]![0] - profile[j - 1]![0], profile[j]![1] - profile[j - 1]![1]))
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * 2 * Math.PI
    const [cos, sin] = [Math.cos(a), Math.sin(a)]
    const len = Math.hypot(cos / FELT_X, sin / FELT_Z)
    const [ox, oz] = [cos / FELT_X / len, sin / FELT_Z / len]
    for (let j = 0; j < rows; j++) {
      const [out, y] = profile[j]!
      pos.push(FELT_X * cos + ox * out, y, FELT_Z * sin + oz * out)
      const before = profile[Math.max(j - 1, 0)]!
      const after = profile[Math.min(j + 1, rows - 1)]!
      const [dx, dy] = [after[0] - before[0], after[1] - before[1]]
      const d = Math.hypot(dx, dy) || 1
      normal.push((ox * -dy) / d, dx / d, (oz * -dy) / d)
      uv.push((i / segments) * uRepeat, along[j]!)
      if (i < segments && j < rows - 1) {
        const k = i * rows + j
        index.push(k, k + rows, k + 1, k + 1, k + rows, k + rows + 1)
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3))
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  return g
}
