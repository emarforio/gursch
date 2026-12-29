import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  Euler,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  Scene,
  SpotLight,
  Texture,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three'
import { CARD_H, CARD_T, CARD_W, cardGeometry, FELT_Z, frameGeometry, RAIL, seatPoint } from './geometry'
import { Lens } from './lens'
import { Room } from './room'
import { backTexture, drawPlate, faceTexture, glowTexture, PLATE, PLATE_TEXT, plateTexture, printTexture, seeded, shadeTexture, tagTexture } from './textures'
import { PLAY_MS } from './types'
import type { Exit, Face, Scene3D } from './types'

/**
 * The table in 3D, drawn with three.js. It is given what to show (`Scene3D`)
 * and works out by itself how each card gets from where it was to where it is
 * now. It draws only while something moves, so a table where nothing happens
 * costs nothing.
 */

export type SceneOptions = {
  /** The value of a card as the language writes it. */
  label: (value: number) => string
  newTag: string
  /** A card in this player's hand was clicked. */
  onHand: (face: Face) => void
  /** A card on the felt was clicked. */
  onFront: (seat: number, face: Face) => void
}

/** How bright a card is: as it is, one that cannot be picked, or one held up, closer to the lamp. */
const PLAIN = '#ffffff'
const DIMMED = '#6d6d6d'
const CLOSE = '#c4c4c4'
type Tone = typeof PLAIN | typeof DIMMED | typeof CLOSE

/** How large a name card is on the table. */
const PLATE_W = 2.35
const PLATE_H = (PLATE_W * PLATE[1]) / PLATE[0]

type Pose = { pos: Vector3; quat: Quaternion; scale: number }

type Item = {
  key: string
  mesh: Mesh
  face: Face | 'back'
  /** Where it is going. A card in the hand is placed relative to the camera, so that it stays put when the view turns. */
  target: Pose
  held: boolean
  from: Pose
  start: number
  ms: number
  /** How high it is lifted on its way. */
  arc: number
  exit: Exit
  seat: number
  /** A card in this player's hand that can be pointed at. */
  hand: Face | null
  front: Face | null
  shade: Mesh | null
  outline: Mesh | null
  tag: Mesh | null
}

type Wanted = Pick<Item, 'key' | 'face' | 'target' | 'held' | 'exit' | 'seat' | 'hand' | 'front'> & { dealt: boolean; dim: boolean; selected: boolean; fresh: boolean; order: number }

const DEAL_MS = 700
const SHIFT_MS = 260
const STAGGER_MS = 90

/** The cards in the piles are a little larger than life, like all cards on the felt. */
const PILE = 1.2

/** The most pixels drawn to make the picture finer than the page needs. */
const MOST_PIXELS = 9_000_000

const FOV = 36
/** How high the camera looks down from, and how far it can be turned by dragging. */
const PITCH = 0.84
const YAW_MOST = 0.7
const PITCH_RANGE = [0.38, 1.35] as const
/** How far in front of the camera the hand is held. */
const HAND_DEPTH = 5
/** How far the cards in it lean back. */
const HAND_TILT = 0.1

/** Sets off gently and lands gently. */
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v))
const pose = (pos: Vector3, quat: Quaternion, scale = 1): Pose => ({ pos, quat, scale })
const samePose = (a: Pose, b: Pose) => a.pos.distanceToSquared(b.pos) < 1e-7 && Math.abs(a.quat.dot(b.quat)) > 0.999999 && Math.abs(a.scale - b.scale) < 1e-4

/** Lying on the table, turned by `angle`, with the front up or down. */
const lying = (angle: number, up: boolean) => new Quaternion().setFromEuler(new Euler(up ? -Math.PI / 2 : Math.PI / 2, 0, up ? angle : -angle))

/** A small number from a text, always the same for the same text, so cards lie a little unevenly but do not twitch. */
function wobble(key: string): number {
  let h = 7
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) % 9973
  return (h / 9973) * 2 - 1
}

export class TableScene {
  readonly canvas: HTMLCanvasElement
  private renderer: WebGLRenderer
  private scene = new Scene()
  private camera = new PerspectiveCamera(FOV, 1, 0.5, 140)
  private items = new Map<string, Item>()
  /** Cards on their way off the table. */
  private leaving: Item[] = []
  private state: Scene3D | null = null
  private frame = 0
  private size = { w: 0, h: 0 }
  private watch: ResizeObserver
  private calm = window.matchMedia('(prefers-reduced-motion: reduce)')

  private yaw = 0
  private pitch = 0
  private sway = new Vector2()
  private swayTo = new Vector2()
  private hover: Face | null = null
  /** The seat whose cards are pointed at, which are shown closer. */
  private near: number | null = null
  private pointer: Vector2 | null = null
  private press: { x: number; y: number; yaw: number; pitch: number; moved: boolean; hit: Item | null } | null = null

  private card = cardGeometry()
  private frameGeo = frameGeometry(CARD_W, CARD_H, 0.03)
  private planeGeo = new PlaneGeometry(1, 1)
  private back: MeshStandardMaterial
  private edge = new MeshStandardMaterial({ color: '#e9e4d8', roughness: 0.8 })
  private fronts = new Map<string, MeshStandardMaterial>()
  private faces = new Map<string, Texture>()
  private shadeMat = new MeshBasicMaterial({ map: shadeTexture(), transparent: true, depthWrite: false, opacity: 0.55 })
  private outlineMat = new MeshBasicMaterial({ color: '#35c08f', toneMapped: false })
  private leadMat = new MeshBasicMaterial({ color: '#fcd34d', toneMapped: false })
  private tagMat: MeshBasicMaterial
  private deck: InstancedMesh
  private discard: InstancedMesh
  private glow: Mesh
  private glowAt: { from: Vector3; to: Vector3; start: number } | null = null
  private print: Mesh
  private printed = ''
  private leads = new Group()
  private leadKey = ''
  private plates: { map: CanvasTexture; mesh: Mesh<PlaneGeometry, MeshBasicMaterial>; key: string }[] = []
  private lens: Lens
  private room: Room
  private fitted = ''

  constructor(
    private box: HTMLElement,
    private options: SceneOptions,
  ) {
    this.renderer = new WebGLRenderer({ antialias: false, powerPreference: 'high-performance' })
    const { renderer, scene } = this
    this.canvas = renderer.domElement
    renderer.toneMapping = ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.12
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = PCFShadowMap

    this.back = new MeshStandardMaterial({ map: backTexture(), roughness: 0.42 })
    this.tagMat = new MeshBasicMaterial({ map: tagTexture(options.newTag), toneMapped: false })

    scene.environmentIntensity = 0.42
    scene.background = new Color('#0d0906')
    scene.fog = new Fog('#1a0f08', 40, 95)
    this.lens = new Lens(renderer)
    this.addLights()
    this.room = new Room(scene, renderer, this.draw)
    scene.add(this.camera, this.leads)

    const pile = [this.back, this.back, this.edge]
    this.deck = new InstancedMesh(this.card, pile, 260)
    this.discard = new InstancedMesh(this.card, pile, 260)
    for (const p of [this.deck, this.discard]) {
      p.castShadow = p.receiveShadow = true
      p.count = 0
      p.frustumCulled = false
      scene.add(p)
    }
    this.stack(this.deck, this.pilePoint('deck'), 0.02, 0.012)
    this.stack(this.discard, this.pilePoint('discard'), 0.5, 0.09)

    const flat = (material: Material, w: number, h: number, y: number) => {
      const mesh = new Mesh(this.planeGeo, material)
      mesh.rotation.x = -Math.PI / 2
      mesh.scale.set(w, h, 1)
      mesh.position.y = y
      mesh.visible = false
      scene.add(mesh)
      return mesh
    }
    this.glow = flat(new MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0.4 }), 3.7, 2.7, 0.003)
    this.print = flat(new MeshStandardMaterial({ transparent: true, depthWrite: false, roughness: 1 }), 4.1, 1.64, 0.002)

    this.watch = new ResizeObserver(() => this.resize())
    this.watch.observe(box)
    this.canvas.addEventListener('pointermove', this.onMove)
    this.canvas.addEventListener('pointerdown', this.onDown)
    this.canvas.addEventListener('pointerup', this.onUp)
    this.canvas.addEventListener('pointercancel', this.onLeave)
    this.canvas.addEventListener('pointerleave', this.onLeave)
    this.canvas.addEventListener('dblclick', this.onReset)
    document.addEventListener('visibilitychange', this.draw)
    this.resize()
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    this.watch.disconnect()
    document.removeEventListener('visibilitychange', this.draw)
    // Everything ever used is still in the scene or in the caches below.
    const materials = new Set<Material>([this.back, this.edge, this.shadeMat, this.outlineMat, this.leadMat, this.tagMat, ...this.fronts.values()])
    this.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return
      ;(o.geometry as BufferGeometry).dispose()
      for (const m of [o.material].flat() as Material[]) materials.add(m)
    })
    for (const m of materials) {
      for (const v of Object.values(m)) if (v instanceof Texture) v.dispose()
      m.dispose()
    }
    this.card.dispose()
    this.frameGeo.dispose()
    this.planeGeo.dispose()
    this.room.dispose()
    this.lens.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.canvas.remove()
  }

  // The room

  private addLights() {
    // A lamp above the table, warm and soft at the edge, as in a room for playing cards.
    const lamp = new SpotLight('#ffecd2', 1080, 0, 0.36, 0.9, 1.9)
    // Higher than a real one, so that a card held up to the camera is not much brighter than the rest.
    lamp.position.set(-2, 22, 1.8)
    lamp.target.position.set(0, 0, 0.2)
    lamp.castShadow = true
    lamp.shadow.mapSize.set(2048, 2048)
    lamp.shadow.camera.near = 12
    lamp.shadow.camera.far = 34
    lamp.shadow.radius = 5
    lamp.shadow.bias = -0.0002
    lamp.shadow.normalBias = 0.012
    // From where the player sits, so the hand and the backs of the others' cards can be read.
    const front = new DirectionalLight('#e6edff', 1.05)
    front.position.set(1.5, 6, 11)
    this.scene.add(...Room.lamps(), lamp, lamp.target, front, front.target, new HemisphereLight('#ffeedd', '#2a1a10', 0.35))
  }

  // The piles

  private pilePoint(pile: 'deck' | 'discard'): Vector3 {
    return new Vector3(pile === 'deck' ? -0.72 : 0.72, 0, -0.1)
  }

  /** Places every card a pile can have, so that only their number changes. */
  private stack(mesh: InstancedMesh, base: Vector3, turn: number, shift: number) {
    const random = seeded(mesh === this.deck ? 5 : 9)
    const m = new Matrix4()
    for (let i = 0; i < 260; i++) {
      const at = new Vector3(base.x + (random() - 0.5) * 2 * shift, (i + 0.5) * CARD_T * 1.15, base.z + (random() - 0.5) * 2 * shift)
      mesh.setMatrixAt(i, m.compose(at, lying((random() - 0.5) * 2 * turn, false), new Vector3(PILE, PILE, 1)))
    }
    mesh.instanceMatrix.needsUpdate = true
  }

  /** The pile grows as cards land on it, not when they set off. */
  private countDiscard() {
    const coming = this.leaving.filter((item) => item.exit === 'discard').length
    this.discard.count = clamp((this.state?.piles?.discard ?? 0) - coming, 0, 260)
  }

  private onPile(pile: 'deck' | 'discard'): Pose {
    const at = this.pilePoint(pile)
    at.y = (this.state?.piles?.[pile] ?? 0) * CARD_T * 1.15 + 0.02
    return pose(at, lying(0, false), PILE)
  }

  // Materials

  /** `large` is for the felt, where the value has to be read from across the table. */
  private front(face: Face, tone: Tone, large: boolean): MeshStandardMaterial {
    const key = `${large ? 'L' : ''}${face[0] === 'c' ? `c${Number(face.slice(1)) % 52}` : face}`
    let m = this.fronts.get(key + tone)
    if (!m) {
      const map = this.faces.get(key) ?? faceTexture(face, this.options.label, large)
      this.faces.set(key, map)
      m = new MeshStandardMaterial({ map, roughness: 0.62, color: tone })
      this.fronts.set(key + tone, m)
    }
    return m
  }

  private paint(item: Item, dim: boolean) {
    item.mesh.material = [item.face === 'back' ? this.back : this.front(item.face, dim ? DIMMED : item.front !== null && item.seat === this.near ? CLOSE : PLAIN, !item.held), this.back, this.edge]
  }

  // Where everything goes

  /**
   * Where someone else holds their cards, and how they and the name board behind
   * them are turned: up towards the camera and a little towards the middle. As
   * both are turned the same way they never cut into each other.
   */
  private holding(seat: number, count: number) {
    const [x, z] = seatPoint(seat, count, 1)
    const len = Math.hypot(x, z)
    const s = count > 8 ? 0.86 : count > 6 ? 0.96 : 1.1
    const out = new Vector3((-x / len) * 0.3, 0.78, 0.9 - (z / len) * 0.12).normalize()
    const right = new Vector3().crossVectors(new Vector3(0, 1, 0), out).normalize()
    const up = new Vector3().crossVectors(out, right)
    // Outside the edge of the table and high enough that the lowest corner clears it. Those at the near side are
    // further out, not to hide what lies on the felt, and there the table is no longer in the way.
    const near = Math.max(0, z / FELT_Z)
    const far = RAIL + 0.5 + near * 1.15
    const middle = new Vector3(x + (x / len) * far, 1.12 * s - Math.max(0, near - 0.6) * 2, z + (z / len) * far)
    return { s, out, right, up, middle }
  }

  /** The cards someone else holds: a small fan above the edge, seen from the back. */
  private heldPose(seat: number, count: number, k: number, total: number): Pose {
    const { s, out, right, up, middle } = this.holding(seat, count)
    // The front of a card is +Z, so its back faces the camera when +Z points away from it.
    const quat = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right.clone().negate(), up, out.clone().negate()))
    const step = Math.min(0.13, 0.95 / Math.max(total - 1, 1))
    const a = (k - (total - 1) / 2) * step
    const r = 1.6 * s
    const pos = middle
      .clone()
      .addScaledVector(right, -r * Math.sin(a))
      .addScaledVector(up, r * Math.cos(a) - r)
      .addScaledVector(out, k * 0.008)
    return pose(pos, quat.multiply(new Quaternion().setFromEuler(new Euler(0, 0, -a))), 0.92 * s)
  }

  /** The name board standing behind someone's cards, or behind this player's own hand, which is held in front of the camera. */
  private platePose(seat: number, count: number): Pose {
    /** From the middle of the board down to where its text ends. */
    const below = PLATE_H * (PLATE_TEXT / PLATE[1] - 0.5)
    if (seat === 0 && this.state?.own != null) {
      const height = this.handHeight
      const s = (height * 0.86) / PLATE_W
      // Its text just above the top of the cards in the middle, and in the same plane as them.
      const y = -this.view.h + height * 0.93 + below * s
      return pose(new Vector3(0, y, -HAND_DEPTH - 0.05 - (y + this.view.h) * Math.tan(HAND_TILT)), new Quaternion().setFromEuler(new Euler(-HAND_TILT, 0, 0)), s)
    }
    const { s, out, right, up, middle } = this.holding(seat, count)
    const pos = middle.clone().addScaledVector(up, (CARD_H * 0.46 + 0.05 + below * 0.86) * s).addScaledVector(out, -0.07)
    return pose(pos, new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, up, out)), s * 0.86)
  }

  private setPlates(state: Scene3D) {
    while (this.plates.length > state.seats.length) {
      const gone = this.plates.pop()!
      this.scene.remove(gone.mesh)
      gone.map.dispose()
      gone.mesh.traverse((o) => ((o as Mesh).material as Material).dispose())
    }
    state.seats.forEach(({ plate }, i) => {
      let p = this.plates[i]
      if (!p) {
        const map = plateTexture()
        // Drawn before the cards and without its depth, so that a card on its way past never disappears into it. Its depth
        // comes last, for the lens.
        const mesh = new Mesh(this.planeGeo, new MeshBasicMaterial({ map, color: new Color().setRGB(0.92, 0.77, 0.58), alphaTest: 0.5, depthWrite: false }))
        mesh.renderOrder = 1
        const depth = new Mesh(this.planeGeo, new MeshBasicMaterial({ map, alphaTest: 0.5, colorWrite: false }))
        depth.renderOrder = 3
        mesh.add(depth)
        this.scene.add(mesh)
        p = { map, mesh, key: '' }
        this.plates.push(p)
      }
      const key = JSON.stringify(plate)
      if (key === p.key) return
      p.key = key
      const held = p
      drawPlate(held.map, plate, null)
      if (!plate.picture) return
      const img = new Image()
      img.onload = () => {
        // Something newer may have been drawn in the meantime.
        if (held.key !== key) return
        drawPlate(held.map, plate, img)
        this.draw()
      }
      img.src = plate.picture
    })
  }

  private placePlates() {
    const count = this.plates.length
    this.plates.forEach(({ mesh }, i) => {
      const own = i === 0 && this.state?.own != null
      const at = own ? this.inWorld(this.platePose(i, count)) : this.platePose(i, count)
      mesh.position.copy(at.pos)
      mesh.quaternion.copy(at.quat)
      mesh.scale.set(PLATE_W * at.scale, PLATE_H * at.scale, 1)
      mesh.castShadow = false
    })
  }

  /** How much of the hand's part of the view is taken: the half height and width of the view where the hand is held. */
  private get view() {
    const h = HAND_DEPTH * Math.tan((FOV * Math.PI) / 360)
    return { h, w: h * this.camera.aspect }
  }

  /** How tall the cards in the hand are, less in a narrow window. */
  private get handHeight() {
    return Math.min(this.view.h * 0.56, this.view.w * 0.55)
  }

  /** This player's hand: a fan along the bottom of the view, in more rows when it is large. Relative to the camera. */
  private handPose(k: number, total: number, lift: number): Pose {
    const { h, w } = this.view
    const height = this.handHeight * (total > 40 ? 0.75 : 1)
    const s = height / CARD_H
    const cw = CARD_W * s
    const room = Math.min(1.72 * w, 9 * cw) - cw
    // Every value has to show, so a row holds only as many as leave the corner of each one free.
    const perRow = Math.max(5, Math.floor(room / (0.23 * cw)) + 1)
    const rows = Math.ceil(total / perRow)
    const each = Math.ceil(total / rows)
    const row = Math.floor(k / each)
    const n = Math.min(each, total - row * each)
    const i = k - row * each
    const step = Math.min(0.66 * cw, room / Math.max(n - 1, 1))
    const radius = Math.max(3.4 * height, (step * (n - 1)) / 0.62)
    const a = ((i - (n - 1) / 2) * step) / radius
    const up = -h + height * 0.41 + (rows - 1 - row) * height * 0.36 + lift * height
    const y = up + radius * Math.cos(a) - radius
    // All tilted back in the same plane, one just in front of the other, so that a lifted card never covers the value of the next.
    const pos = new Vector3((radius + lift * height) * Math.sin(a), y, -HAND_DEPTH + (row * each + i) * 0.006 - (y + h) * Math.tan(HAND_TILT))
    return pose(pos, new Quaternion().setFromEuler(new Euler(-HAND_TILT, 0, -a, 'XYZ')), s)
  }

  private frontSpot(seat: number, count: number) {
    const own = seat === 0
    const [x, z] = seatPoint(seat, count, count > 8 ? 0.68 : 0.64)
    const s = count <= 4 ? 2 : count <= 6 ? 1.8 : count <= 8 ? 1.55 : 1.36
    // As wide as the way to the neighbours allows, and clear of the piles.
    const [nx, nz] = seatPoint(seat + 1, count, 0.62)
    let wide = count === 2 ? 5 : Math.max(Math.hypot(nx - x, nz - z) * 0.94, CARD_W * s * 1.3)
    if (Math.abs(z) < 1.2) wide = Math.min(wide, 2 * (Math.abs(x) - 1.3))
    return { x, z: own ? z - 0.45 : z, s, wide: Math.min(wide, 4.4) }
  }

  private frontPose(seat: number, count: number, k: number, total: number, key: string, selected: boolean): Pose {
    const { x, z, s, wide } = this.frontSpot(seat, count)
    const w = CARD_W * s
    const step = Math.min(w * 1.06, (wide - w) / Math.max(total - 1, 1))
    const lies = new Vector3(x + (k - (total - 1) / 2) * step, CARD_T + k * 0.0075, z + wobble(key) * 0.025)
    if (selected) lies.add(new Vector3(0, 0.12, -0.18))
    // Turned a little towards the player, but always readable from here.
    const flat = pose(lies, lying(-x * 0.012 + wobble(key) * 0.035, true), s)
    if (seat !== this.near) return flat
    // A close-up: the whole row comes up towards the camera and faces it. Its middle stays where it was in the picture.
    const middle = new Vector3(x, 0, z)
    const facing = this.camera.quaternion.clone()
    const by = new Vector3((k - (total - 1) / 2) * step, 0, k * 0.012).applyQuaternion(facing)
    return pose(middle.lerp(this.camera.position, 0.33).add(by), facing, s)
  }

  // Changes

  update(state: Scene3D) {
    const before = this.state
    this.state = state
    const now = performance.now()
    const first = before === null
    const count = state.seats.length
    this.room.setPlayers(count)
    this.room.setMoney(state.seats.map((s) => s.money))
    this.setPlates(state)

    const wanted: Wanted[] = []
    const add = (w: Partial<Wanted> & Pick<Wanted, 'key' | 'face' | 'target' | 'seat'>) =>
      wanted.push({ held: false, exit: 'discard', hand: null, front: null, dealt: false, dim: false, selected: false, fresh: false, order: 0, ...w })

    state.own?.forEach((c, k) => {
      const lift = c.selected ? 0.24 : c.face === this.hover && !c.disabled ? 0.07 : 0
      add({ key: c.face, face: c.face, target: this.handPose(k, state.own!.length, lift), held: true, seat: 0, hand: c.face, dim: c.disabled, selected: c.selected, fresh: c.fresh, order: k })
    })
    const mine = new Set(state.own?.map((c) => c.face))
    state.seats.forEach((seat, i) => {
      for (let k = 0; k < seat.held; k++) add({ key: `held:${seat.id}:${k}`, face: 'back', target: this.heldPose(i, count, k, seat.held), seat: i, order: k })
      seat.front.forEach((c, k) => {
        // The same face can lie in front of several players when only values are known.
        const key = c.face[0] !== 'c' ? `${c.face}:${seat.id}:${k}` : c.copy || mine.has(c.face) ? `copy:${c.face}` : c.face
        add({ key, face: c.face, target: this.frontPose(i, count, k, seat.front.length, key, c.selected ?? false), seat: i, exit: seat.exit, dealt: seat.dealt, front: c.face, selected: c.selected ?? false, order: k })
      })
    })

    const keys = new Set(wanted.map((w) => w.key))
    // How many cards have just been laid down by each player, which come out of their hand and not from the deck.
    const laid = new Map<number, number>()
    for (const w of wanted) if (w.front && !w.dealt && !this.items.has(w.key)) laid.set(w.seat, (laid.get(w.seat) ?? 0) + 1)
    const seatsBefore = before?.seats.map((s) => s.id).join()
    const sameTable = seatsBefore === state.seats.map((s) => s.id).join()

    for (const [key, item] of this.items) {
      if (keys.has(key)) continue
      this.items.delete(key)
      const played = item.face === 'back' && (laid.get(item.seat) ?? 0) > 0
      if (played) laid.set(item.seat, laid.get(item.seat)! - 1)
      // A card someone plays turns up on the felt by itself, so the one in their hand is simply gone.
      if (played || first || !sameTable || this.calm.matches) this.remove(item)
      else this.send(item, now)
    }

    let dealt = 0
    for (const w of wanted) {
      let item = this.items.get(w.key)
      if (!item) {
        item = this.make(w)
        this.items.set(w.key, item)
        const settle = first || !sameTable || this.calm.matches
        if (settle) {
          item.from = w.target
          item.ms = 0
        } else if (w.front && !w.dealt) {
          const own = w.seat === 0 && state.own !== null
          item.from = own ? this.inWorld(this.handPose(0, 1, 0)) : this.heldPose(w.seat, count, 0, 1)
          item.ms = PLAY_MS
          item.arc = 0.9
          item.start = now
        } else {
          item.from = this.onPile('deck')
          item.ms = DEAL_MS
          item.arc = 0.7
          item.start = now + dealt++ * STAGGER_MS
        }
        item.target = w.target
      } else if (!samePose(item.target, w.target) || item.held !== w.held) {
        const landed = item.held && !w.held
        item.from = this.poseOf(item)
        item.start = now
        item.ms = this.calm.matches ? 0 : landed ? PLAY_MS : SHIFT_MS
        item.arc = landed ? 0.7 : 0
        item.target = w.target
      }
      item.held = w.held
      item.exit = w.exit
      item.seat = w.seat
      item.hand = w.hand
      item.front = w.front
      this.paint(item, w.dim)
      this.dress(item, w)
    }

    this.setLeads(state)
    this.setGlow(state, now)
    this.setPrint(state.print)
    this.deck.count = Math.min(260, state.piles?.deck ?? 0)
    this.countDiscard()
    this.draw()
  }

  private make(w: Wanted): Item {
    const mesh = new Mesh<BufferGeometry, Material[]>(this.card, [])
    mesh.renderOrder = 2
    this.scene.add(mesh)
    const { key, face, target, held, exit, seat, hand, front } = w
    const item: Item = { key, mesh, face, target, held, from: target, start: 0, ms: 0, arc: 0, exit, seat, hand, front, shade: null, outline: null, tag: null }
    mesh.userData.item = item
    return item
  }

  /** The outline of a picked card, the "New" marker, and the shade under a card in the hand. */
  private dress(item: Item, { selected, fresh, held, face }: Wanted) {
    const part = (now: Mesh | null, show: boolean, make: () => Mesh): Mesh | null => {
      if (show && !now) {
        const mesh = make()
        mesh.renderOrder = 2
        item.mesh.add(mesh)
        return mesh
      }
      if (!show && now) item.mesh.remove(now)
      return show ? now : null
    }
    const held2 = held || face === 'back'
    item.mesh.castShadow = !held && (item.front === null || item.seat !== this.near)
    item.mesh.receiveShadow = !held2
    item.outline = part(item.outline, selected, () => new Mesh(this.frameGeo, this.outlineMat))
    item.tag = part(item.tag, fresh, () => {
      const mesh = new Mesh(this.planeGeo, this.tagMat)
      mesh.scale.set(0.19, 0.086, 1)
      mesh.position.set(-CARD_W / 2 + 0.098, 0.13, CARD_T / 2 + 0.0008)
      return mesh
    })
    item.shade = part(item.shade, held, () => {
      const mesh = new Mesh(this.planeGeo, this.shadeMat)
      mesh.scale.set(CARD_W * 1.36, CARD_H * 1.24, 1)
      mesh.position.set(-0.02, -0.01, -CARD_T / 2 - 0.0006)
      return mesh
    })
  }

  private remove(item: Item) {
    this.scene.remove(item.mesh)
  }

  /** Sends a card off the table. */
  private send(item: Item, now: number) {
    const state = this.state!
    item.from = this.poseOf(item)
    // One after the other when several go at once.
    item.start = now + this.leaving.length * 35
    item.ms = DEAL_MS
    item.arc = 0.5
    if (item.exit === 'hand') {
      const own = item.seat === 0 && state.own !== null
      item.target = own ? this.inWorld(this.handPose(0, 1, -0.4)) : this.heldPose(item.seat, state.seats.length, 0, 1)
    } else {
      // Each lands on top of the one before.
      item.target = this.onPile('discard')
      item.target.pos.y += this.leaving.length * CARD_T * 1.6
      item.target.quat.copy(lying(wobble(item.key) * 0.4, false))
    }
    item.held = false
    item.hand = item.front = null
    this.dress(item, { ...item, dealt: false, dim: false, selected: false, fresh: false, order: 0 })
    this.leaving.push(item)
  }

  /** The amber frame round the cards that lead the trick. */
  private setLeads(state: Scene3D) {
    const count = state.seats.length
    const key = state.seats.map((s) => (s.lead ? s.front.length : 0)).join()
    if (key + count === this.leadKey) return
    this.leadKey = key + count
    for (const o of [...this.leads.children]) {
      ;((o as Mesh).geometry as BufferGeometry).dispose()
      this.leads.remove(o)
    }
    state.seats.forEach((seat, i) => {
      const n = seat.front.length
      if (!seat.lead || n === 0) return
      const { x, z, s, wide } = this.frontSpot(i, count)
      const w = CARD_W * s
      const width = w + Math.min(w * 1.06, (wide - w) / Math.max(n - 1, 1)) * (n - 1)
      const mesh = new Mesh(frameGeometry(width + 0.14, CARD_H * s + 0.14, 0.05), this.leadMat)
      mesh.quaternion.copy(lying(-x * 0.012, true))
      mesh.position.set(x, 0.004, z)
      this.leads.add(mesh)
    })
  }

  /** A pool of light on the felt in front of whoever has the turn, which moves on to the next. */
  private setGlow(state: Scene3D, now: number) {
    if (state.turn === null) {
      this.glow.visible = false
      this.glowAt = null
      return
    }
    const [x, z] = seatPoint(state.turn, state.seats.length, 0.72)
    const to = new Vector3(x, 0.003, z)
    if (this.glowAt?.to.equals(to)) return
    this.glowAt = { from: this.glow.visible && !this.calm.matches ? this.glow.position.clone() : to, to, start: now }
    this.glow.visible = true
  }

  private setPrint(lines: string[]) {
    const key = lines.join('\n')
    if (key === this.printed) return
    this.printed = key
    const material = this.print.material as MeshStandardMaterial
    material.map?.dispose()
    material.map = lines.length ? printTexture(lines) : null
    material.needsUpdate = true
    this.print.visible = lines.length > 0
  }

  // Drawing

  private inWorld(p: Pose): Pose {
    this.camera.updateMatrixWorld()
    return pose(p.pos.clone().applyMatrix4(this.camera.matrixWorld), this.camera.quaternion.clone().multiply(p.quat), p.scale)
  }

  private poseOf = ({ mesh }: Item): Pose => pose(mesh.position.clone(), mesh.quaternion.clone(), mesh.scale.x)

  /** Moves a card to where it is at this moment. Returns whether it is still on its way. */
  private place(item: Item, now: number): boolean {
    const target = item.held ? this.inWorld(item.target) : item.target
    const t = item.ms === 0 ? 1 : clamp((now - item.start) / item.ms, 0, 1)
    const e = ease(t)
    item.mesh.position.lerpVectors(item.from.pos, target.pos, e)
    item.mesh.position.y += item.arc * Math.sin(Math.PI * e)
    item.mesh.quaternion.slerpQuaternions(item.from.quat, target.quat, e)
    item.mesh.scale.setScalar(item.from.scale + (target.scale - item.from.scale) * e)
    return t < 1
  }

  private aim() {
    const own = this.state?.own != null
    const aspect = this.camera.aspect
    // Far enough away for everyone at the sides, and for the hand below the table.
    const half = Math.max(9.3 / aspect, own ? 6.3 : 6.4)
    const d = half / Math.tan((FOV * Math.PI) / 360)
    const pitch = clamp(PITCH + this.pitch + this.sway.y * 0.025, ...PITCH_RANGE)
    const yaw = this.yaw + this.sway.x * 0.045
    const target = new Vector3(0, 0, own ? half * 0.13 : 0.75)
    this.camera.position.set(target.x + d * Math.sin(yaw) * Math.cos(pitch), d * Math.sin(pitch), target.z + d * Math.cos(yaw) * Math.cos(pitch))
    this.camera.lookAt(target)
    this.camera.updateMatrixWorld()
  }

  /** Asks for the next picture. */
  draw = () => {
    if (!this.frame && !document.hidden) this.frame = requestAnimationFrame(this.render)
  }

  private render = () => {
    this.frame = 0
    if (!this.state || this.size.w === 0) return
    this.fit()
    const now = performance.now()
    let moving = false
    if (this.sway.distanceToSquared(this.swayTo) > 1e-5) {
      this.sway.lerp(this.swayTo, 0.08)
      moving = true
    }
    this.aim()
    this.placePlates()
    for (const item of this.items.values()) if (this.place(item, now)) moving = true
    this.leaving = this.leaving.filter((item) => {
      const going = this.place(item, now)
      if (!going) this.remove(item)
      return going
    })
    this.countDiscard()
    if (this.leaving.length) moving = true
    if (this.glowAt) {
      const t = clamp((now - this.glowAt.start) / 450, 0, 1)
      this.glow.position.lerpVectors(this.glowAt.from, this.glowAt.to, ease(t))
      if (t < 1) moving = true
    }
    this.point()
    this.lens.render(this.scene, this.camera, this.camera.position.length())
    this.marks()
    if (moving) this.draw()
  }

  /** Always at least twice as many pixels as the page has at normal density, so that print is sharp and edges are smooth. */
  private fit() {
    const { w, h } = this.size
    const ratio = Math.max(window.devicePixelRatio, Math.min(2, Math.sqrt(MOST_PIXELS / (w * h))))
    const key = `${w} ${h} ${ratio}`
    if (key === this.fitted) return
    this.fitted = key
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(w, h)
    this.lens.setSize(w, h, ratio)
  }

  private resize() {
    const w = this.box.clientWidth
    const h = this.box.clientHeight
    if (w === 0 || h === 0) return
    this.size = { w, h }
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    if (this.state) this.update(this.state)
  }

  /** Tells the page where the seats, cards and piles are, for the names and tags on top. */
  private marks() {
    const { w, h } = this.size
    const count = this.state!.seats.length
    const mark = (name: string, v: Vector3) => {
      v.project(this.camera)
      const x = ((v.x + 1) / 2) * w
      const y = ((1 - v.y) / 2) * h
      this.box.style.setProperty(`--${name}-x`, `${x.toFixed(1)}px`)
      this.box.style.setProperty(`--${name}-y`, `${y.toFixed(1)}px`)
      return [x, y] as const
    }
    for (let i = 0; i < count; i++) {
      // The part of the name board above the cards: its middle, its size and how it is turned.
      const plate = this.plates[i]!.mesh
      const corner = (x: number, y: number) => plate.localToWorld(new Vector3(x, 0.5 - y / PLATE[1], 0))
      const [left, high] = mark('corner', corner(-0.5, PLATE_TEXT / 2))
      const [right, low] = mark('corner', corner(0.5, PLATE_TEXT / 2))
      const [topX, topY] = mark('corner', corner(0, 0))
      const [endX, endY] = mark('corner', corner(0, PLATE_TEXT))
      mark(`seat${i}`, corner(0, PLATE_TEXT / 2))
      this.box.style.setProperty(`--seat${i}-w`, `${Math.hypot(right - left, low - high).toFixed(1)}px`)
      this.box.style.setProperty(`--seat${i}-h`, `${Math.hypot(endX - topX, endY - topY).toFixed(1)}px`)
      this.box.style.setProperty(`--seat${i}-turn`, `${Math.atan2(low - high, right - left).toFixed(4)}rad`)
      const spot = this.frontSpot(i, count)
      mark(`cards${i}`, new Vector3(spot.x, 0, spot.z))
      mark(`above${i}`, new Vector3(spot.x, 0, spot.z - (CARD_H * spot.s) / 2 - 0.16))
    }
    for (const pile of ['deck', 'discard'] as const) mark(pile, this.pilePoint(pile).add(new Vector3(0, 0, (CARD_H * PILE) / 2 - 0.16)))
  }

  // Pointing

  private hit(at: Vector2): Item | null {
    const ray = new Raycaster()
    ray.setFromCamera(at, this.camera)
    const cards: Object3D[] = []
    for (const item of this.items.values()) if (item.hand || item.front) cards.push(item.mesh)
    return (ray.intersectObjects(cards, false)[0]?.object.userData.item as Item | undefined) ?? null
  }

  private toView(e: PointerEvent): Vector2 {
    const r = this.canvas.getBoundingClientRect()
    return new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2)
  }

  /** Lifts the card being pointed at a little. */
  private point() {
    if (!this.pointer || this.press?.moved) return
    const hit = this.hit(this.pointer)
    const card = hit?.hand ? this.state?.own?.find((c) => c.face === hit.hand) : undefined
    this.canvas.style.cursor = (card && !card.disabled) || hit?.front ? 'pointer' : 'grab'
    this.setHover(card && !card.disabled ? card.face : null, hit?.front && !this.press ? hit.seat : null)
  }

  /** Also used when a card is reached with the keyboard. */
  setHover(face: Face | null, near: number | null = null) {
    if (face === this.hover && near === this.near) return
    this.hover = face
    this.near = near
    if (this.state) this.update(this.state)
  }

  private onMove = (e: PointerEvent) => {
    this.pointer = this.toView(e)
    const press = this.press
    if (press) {
      const [dx, dy] = [e.clientX - press.x, e.clientY - press.y]
      if (!press.moved && Math.hypot(dx, dy) > 5) press.moved = true
      if (press.moved && !press.hit?.hand) {
        this.yaw = clamp(press.yaw - dx * 0.004, -YAW_MOST, YAW_MOST)
        this.pitch = clamp(press.pitch + dy * 0.004, PITCH_RANGE[0] - PITCH, PITCH_RANGE[1] - PITCH)
        this.canvas.style.cursor = 'grabbing'
      }
    } else if (!this.calm.matches && e.pointerType === 'mouse') this.swayTo.copy(this.pointer)
    this.draw()
  }

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0) return
    this.pointer = this.toView(e)
    this.press = { x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch, moved: false, hit: this.hit(this.pointer) }
    this.canvas.setPointerCapture(e.pointerId)
  }

  private onUp = () => {
    const press = this.press
    this.press = null
    // A small slip of the mouse on a card in the hand is still a click.
    if (press?.hit?.hand) this.options.onHand(press.hit.hand)
    else if (press?.hit?.front && !press.moved) this.options.onFront(press.hit.seat, press.hit.front)
    this.draw()
  }

  private onLeave = () => {
    this.press = null
    this.pointer = null
    this.swayTo.set(0, 0)
    this.setHover(null)
    this.draw()
  }

  /** Back to the view from the chair. */
  private onReset = () => {
    this.yaw = this.pitch = 0
    this.draw()
  }
}
