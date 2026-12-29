import {
  BufferGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  EquirectangularReflectionMapping,
  Group,
  LatheGeometry,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  TextureLoader,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three'
import type { Scene, Texture, WebGLRenderer } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { FELT_X, FELT_Z, RAIL, seatPoint, sweep } from './geometry'
import type { XZ } from './geometry'
import { chipStacks } from './chips'
import { chipTextures, feltTexture, onlookerTexture, seeded } from './textures'

/**
 * The room, the table and the things on it. The materials and the furniture
 * are photographed and modelled from real ones, by Poly Haven (CC0), and lie in
 * public/table3d. The table is there at once in plain colours, and gets them
 * as they arrive. Without them it is only plainer.
 */

const FILES = '/table3d/'
const FLOOR = -8
/** The stage, half its width and depth, and how high it is over the floor of the hall. */
const STAGE_X = 12.6
const STAGE_Z = 11.4
const DROP = 12.5

export class Room {
  private felt: MeshPhysicalMaterial
  private leather = new MeshPhysicalMaterial({ color: '#2b1812', roughness: 0.6 })
  private wood = new MeshPhysicalMaterial({ color: '#5a2c1a', roughness: 0.45, clearcoat: 0.65, clearcoatRoughness: 0.12 })
  private floor = new MeshStandardMaterial({ color: '#4a3120', roughness: 0.6 })
  private rug = new MeshStandardMaterial({ color: '#6d2024', roughness: 1 })
  private wall = new MeshStandardMaterial({ color: '#1f3a31', roughness: 0.95 })
  private leg: BufferGeometry | null = null
  private models: Object3D | null = null
  private chairs = new Group()
  private bank = new Group()
  private money = ''
  private laid = 0
  private gone = false
  private loose: { dispose(): void }[] = []

  constructor(
    private scene: Scene,
    private renderer: WebGLRenderer,
    /** Called when something has arrived, so that it is drawn. */
    private changed: () => void,
  ) {
    this.felt = new MeshPhysicalMaterial({ map: feltTexture(), roughness: 1, sheen: 0.35, sheenRoughness: 0.55, sheenColor: new Color('#4f9a74') })
    this.build()
    scene.add(this.chairs, this.bank)
    this.load()
  }

  private solid(geometry: BufferGeometry, material: Material, y = 0, casts = true) {
    const mesh = new Mesh(geometry, material)
    mesh.position.y = y
    mesh.castShadow = casts
    mesh.receiveShadow = true
    this.scene.add(mesh)
    return mesh
  }

  private build() {
    const { wood, leather } = this
    // The felt, with the cloth the same size in both directions.
    const top = new CircleGeometry(1, 128)
    top.rotateX(-Math.PI / 2)
    top.scale(FELT_X + 0.05, 1, FELT_Z + 0.05)
    const p = top.getAttribute('position')
    const uv = top.getAttribute('uv')
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 2.4, p.getZ(i) / 2.4)
    this.solid(top, this.felt, 0, false)
    // A line printed on it, inside the edge.
    this.solid(sweep([[-0.42, 0.0015], [-0.385, 0.0015]], 1), new MeshStandardMaterial({ color: '#d9c48a', roughness: 0.9, transparent: true, opacity: 0.55 }), 0, false)

    // The padded leather edge, a seam, and the varnished wood outside it.
    const pad: XZ[] = Array.from({ length: 25 }, (_, i) => {
      const a = Math.PI - (i / 24) * Math.PI
      return [RAIL / 2 + (RAIL / 2) * Math.cos(a), 0.27 * Math.sin(a) ** 0.75 - 0.01]
    })
    this.solid(sweep(pad, 12), leather)
    this.solid(sweep([[RAIL - 0.03, 0.02], [RAIL - 0.01, 0.055], [RAIL + 0.02, 0.055], [RAIL + 0.04, 0.02]], 1), new MeshStandardMaterial({ color: '#b08d4a', metalness: 1, roughness: 0.28 }))
    this.solid(
      sweep([[RAIL + 0.02, 0], [RAIL + 0.05, 0.05], [RAIL + 0.09, 0.075], [RAIL + 0.27, 0.075], [RAIL + 0.33, 0.045], [RAIL + 0.35, -0.02], [RAIL + 0.35, -0.12], [RAIL + 0.31, -0.17], [RAIL + 0.31, -0.42], [RAIL + 0.2, -0.52], [RAIL - 0.6, -0.55]], 7),
      wood,
    )

    // Solid underneath, so that the lamp does not shine through the cloth onto the floor.
    this.solid(new CylinderGeometry(1, 1, 0.34, 96).scale(FELT_X + 0.3, 1, FELT_Z + 0.3), wood, -0.2)

    this.leg = new LatheGeometry(
      // Turned wood.
      [[2.6, 0], [2.62, 0.2], [2.3, 0.42], [1.3, 0.7], [0.75, 1.3], [0.62, 2.2], [0.95, 3.2], [1.12, 4], [0.85, 4.9], [0.6, 5.4], [0.8, 5.7], [0.7, 6], [1.4, 6.9], [1.9, 7.4]].map(([x, y]) => new Vector2(x, y)),
      48,
    )
    this.solid(this.leg, wood, FLOOR)

    // The table stands on a stage, with a rope along its edge and the crowd on the floor below.
    const oval = (x: number, z: number, h: number, y: number, m: Material) => {
      const g = new CylinderGeometry(1, 1, h, 96)
      // The boards their real size, instead of one picture over the whole stage.
      const at = g.getAttribute('position')
      const uv = g.getAttribute('uv')
      const up = g.getAttribute('normal')
      for (let i = 0; i < at.count; i++) if (up.getY(i) > 0.5) uv.setXY(i, at.getX(i) * x / 70, at.getZ(i) * z / 70)
      return this.solid(g.scale(x, 1, z), m, y - h / 2, false)
    }
    oval(STAGE_X, STAGE_Z, DROP, FLOOR, this.floor)
    oval(STAGE_X + 0.15, STAGE_Z + 0.15, 0.5, FLOOR - 0.05, wood)
    oval(10.6, 9.6, 0.08, FLOOR + 0.05, new MeshStandardMaterial({ color: '#57401f', roughness: 1 }))
    oval(10.2, 9.2, 0.12, FLOOR + 0.1, this.rug)
    this.rope()

    const low = FLOOR - DROP
    const floor = this.solid(new PlaneGeometry(140, 140), this.floor, low, false)
    floor.rotation.x = -Math.PI / 2
    // The walls of the hall far behind.
    for (const [x, z, turn] of [[0, -58, 0], [-58, 0, Math.PI / 2], [58, 0, -Math.PI / 2]] as const) {
      const side = new Mesh(new PlaneGeometry(120, 70), this.wall)
      side.position.set(x, low + 35, z)
      side.rotation.y = turn
      this.scene.add(side)
    }
    this.crowd()
  }

  /** Brass posts with a velvet rope between them, round the back and the sides. */
  private rope() {
    const brass = new MeshStandardMaterial({ color: '#c79a4b', metalness: 1, roughness: 0.22 })
    const velvet = new MeshPhysicalMaterial({ color: '#6d0f18', roughness: 0.9, sheen: 1, sheenRoughness: 0.4, sheenColor: new Color('#ff6a70') })
    const post = new LatheGeometry([[0, 0], [0.95, 0], [0.95, 0.12], [0.3, 0.3], [0.13, 0.5], [0.13, 7.2], [0.26, 7.3], [0.26, 7.5], [0.13, 7.6], [0.3, 7.85], [0.26, 8.1], [0, 8.25]].map(([x, y]) => new Vector2(x, y)), 24)
    const count = 11
    const spot = (i: number) => {
      const a = Math.PI + ((i - 1) / (count - 3)) * Math.PI
      return new Vector3((STAGE_X - 0.9) * Math.cos(a), FLOOR, (STAGE_Z - 0.9) * Math.sin(a))
    }
    for (let i = 0; i < count; i++) {
      const at = spot(i)
      this.solid(i === 0 ? post : post.clone(), brass, FLOOR).position.set(at.x, FLOOR, at.z)
      if (i === count - 1) break
      const next = spot(i + 1)
      const points = Array.from({ length: 9 }, (_, k) => {
        const t = k / 8
        return at.clone().lerp(next, t).add(new Vector3(0, 7.3 - 1.7 * 4 * t * (1 - t), 0))
      })
      this.solid(new TubeGeometry(new CatmullRomCurve3(points), 24, 0.16, 10), velvet)
    }
  }

  /**
   * Everyone who has come to watch, close together on stands that rise all the way round.
   * They are pictures, painted out of focus, as they are always behind what the
   * camera looks at. Behind them are the lights of the hall.
   */
  private crowd() {
    const random = seeded(2026)
    const looks = Array.from({ length: 22 }, () => onlookerTexture(random))
    const shape = new PlaneGeometry(9.6, 19.2).translate(0, 9.6, 0)
    const low = FLOOR - DROP
    for (let row = 0; row < 10; row++) {
      // Further back it is darker.
      const shades = looks.map((map) => new MeshBasicMaterial({ map, transparent: true, depthWrite: false, color: new Color().setScalar(0.85 * 0.88 ** row), fog: false }))
      const [rx, rz] = [STAGE_X + 3.2 + row * 3.1, STAGE_Z + 3.2 + row * 3.1]
      const count = Math.round((Math.PI * (rx + rz)) / 4.1)
      for (let i = 0; i < count; i++) {
        const a = ((i + (row % 2) / 2 + (random() - 0.5) * 0.45) / count) * 2 * Math.PI
        // Nobody stands behind the camera.
        if (Math.sin(a) > 0.75) continue
        const one = new Mesh(shape, shades[Math.floor(random() * shades.length)])
        const size = 0.9 + random() * 0.16
        one.position.set(rx * Math.cos(a) + (random() - 0.5), low + row * 2.5, rz * Math.sin(a) + (random() - 0.5))
        // Turned to the camera's side of the table, as flat pictures must not be seen from the edge.
        one.rotation.y = Math.atan2(-one.position.x * 0.55, 16 - one.position.z)
        one.scale.set(random() > 0.5 ? size : -size, size, 1)
        this.scene.add(one)
      }
    }
    const lamp = new SphereGeometry(1, 12, 8)
    const colors = ['#ffb866', '#ffd9a0', '#ff9d4a', '#ffe9c9', '#ff7a5c'].map((c) => new MeshBasicMaterial({ color: new Color(c).multiplyScalar(3.2), fog: false }))
    for (let i = 0; i < 90; i++) {
      const a = Math.PI + random() * Math.PI
      const r = 46 + random() * 8
      const light = new Mesh(lamp, colors[i % colors.length])
      light.position.set(r * Math.cos(a), 12 + random() ** 1.3 * 20, r * Math.sin(a) * 0.95)
      light.scale.setScalar(0.25 + random() * 0.55)
      this.scene.add(light)
    }
  }

  // What is fetched

  private load() {
    const keep = <T extends { dispose(): void }>(x: T): T | null => {
      if (this.gone) {
        x.dispose()
        return null
      }
      this.loose.push(x)
      return x
    }
    // Something missing only makes the room plainer.
    const quiet = (e: unknown) => console.warn('Part of the 3D room could not be loaded', e)

    new HDRLoader().loadAsync(`${FILES}room.hdr`).then((hdr) => {
      if (this.gone) return hdr.dispose()
      hdr.mapping = EquirectangularReflectionMapping
      const made = new PMREMGenerator(this.renderer)
      const target = made.fromEquirectangular(hdr)
      this.scene.environment?.dispose()
      this.scene.environment = keep(target.texture)
      this.loose.push(target)
      made.dispose()
      hdr.dispose()
      this.changed()
    }, quiet)

    const textures = new TextureLoader()
    const map = (name: string, x: number, y: number, color = false) =>
      textures.loadAsync(`${FILES}${name}.webp`).then((t: Texture) => {
        t.wrapS = t.wrapT = RepeatWrapping
        t.repeat.set(x, y)
        t.anisotropy = 8
        if (color) t.colorSpace = SRGBColorSpace
        return keep(t)
      })
    const dress = async (m: MeshStandardMaterial, name: string, x: number, y: number, tint: string, depth: number, rough = true) => {
      const [color, normal, roughness] = await Promise.all([map(name, x, y, true), map(`${name}-normal`, x, y), rough ? map(`${name}-rough`, x, y) : null])
      m.map = color
      m.normalMap = normal
      m.normalScale.setScalar(depth)
      m.roughnessMap = roughness
      if (roughness) m.roughness = 1
      m.color.set(tint)
      m.needsUpdate = true
      this.changed()
    }
    dress(this.wood, 'wood', 1, 1, '#d8b49a', 0.6).catch(quiet)
    dress(this.leather, 'leather', 1, 0.55, '#8d6f62', 1.1).catch(quiet)
    dress(this.floor, 'floor', 11, 11, '#a07a5c', 1).catch(quiet)
    // The same woven pattern in two colours, for the rug and the wallpaper.
    dress(this.rug, 'rug', 2.4, 2.4, '#ff5a50', 1.6, false).catch(quiet)
    dress(this.wall, 'rug', 9, 5, '#7fd0a8', 0.8, false).catch(quiet)
    map('felt-normal', 1, 1).then((t) => {
      this.felt.normalMap = t
      this.felt.normalScale.setScalar(0.55)
      this.felt.needsUpdate = true
      this.changed()
    }, quiet)

    new GLTFLoader().loadAsync(`${FILES}room.glb`).then(({ scene }) => {
      this.models = scene
      if (this.gone) return this.disposeModels()
      scene.traverse((o) => {
        if (!(o instanceof Mesh)) return
        const m = o.material as MeshPhysicalMaterial
        // The leather of the chairs: warmer, and polished by use.
        if (m.name.includes('dining_chair')) {
          const leather = new MeshPhysicalMaterial({ map: m.map, normalMap: m.normalMap, roughnessMap: m.roughnessMap, color: '#ffc9a0', roughness: 0.85, clearcoat: 0.35, clearcoatRoughness: 0.35, envMapIntensity: 2.2 })
          leather.normalScale.setScalar(1.5)
          o.material = leather
        }
        o.castShadow = !m.transparent
        o.receiveShadow = true
      })
      const count = this.laid
      this.laid = 0
      this.setPlayers(count)
      this.changed()
    }, quiet)
  }

  /** A copy of one of the models. They are measured in metres, so `size` makes them fit the cards. */
  private model(name: string, size: number, x: number, y: number, z: number, turn = 0): Object3D | null {
    const found = this.models?.getObjectByName(name)?.clone()
    if (!found) return null
    const o = new Group().add(found)
    o.scale.setScalar(size)
    o.position.set(x, y, z)
    o.rotation.y = turn
    return o
  }

  // What goes with the players

  /** A chair for everyone but the one at the bottom, whose back would fill the view,. */
  setPlayers(count: number) {
    if (count === this.laid) return
    this.laid = count
    this.chairs.clear()
    const wide = count <= 6 ? 7.2 : count <= 8 ? 6.2 : 5.2
    for (let i = 1; i < count; i++) {
      const [x, z] = seatPoint(i, count, 1)
      const len = Math.hypot(x, z)
      const chair = this.model('dining_chair_02', wide, x + (x / len) * 2.7, FLOOR + 0.12, z + (z / len) * 2.7, Math.atan2(x, z) + Math.PI)
      if (!chair) break
      chair.scale.y = 9.4
      this.chairs.add(chair)
    }
  }

  // Chips

  private chipShape = new CylinderGeometry(0.27, 0.27, 0.05, 48)
  private chipMats = new Map<string, Material[]>()

  private chipMat(value: number, debt: boolean): Material[] {
    const key = `${value}${debt ? '-' : '+'}`
    let m = this.chipMats.get(key)
    if (!m) {
      const { face, edge } = chipTextures(debt ? '#b01c1c' : '#17171a', value)
      const side = (map: Texture) => new MeshPhysicalMaterial({ map, roughness: 0.38, clearcoat: 0.25, clearcoatRoughness: 0.3 })
      const top = side(face)
      m = [side(edge), top, top]
      this.chipMats.set(key, m)
    }
    return m
  }

  /** What each player has won, in black chips, or owes, in red ones, beside their place at the edge. */
  setMoney(balances: (number | null)[]) {
    const key = balances.join()
    if (key === this.money) return
    this.money = key
    this.bank.clear()
    const count = balances.length
    const size = count > 8 ? 0.82 : count > 6 ? 0.95 : 1.15
    balances.forEach((balance, seat) => {
      if (balance === null) return
      const stacks = chipStacks(Math.abs(balance))
      // On the side towards the camera, where the player's own name card does not hide them, and to the right of this player.
      const beside = count === 2 ? 0.17 : count <= 4 ? 0.24 : 0.31
      const [x, z] = seatPoint(seat + (seat * 2 < count ? -beside : beside), count, 0.84)
      const random = seeded(seat * 31 + 7)
      stacks.forEach(({ value, count: n }, k) => {
        // In pairs, the most valuable in front.
        const px = x + ((k % 2) - (Math.min(stacks.length, 2) - 1) / 2) * 0.6 * size
        const pz = z + (0.25 - Math.floor(k / 2) * 0.57) * size
        for (let i = 0; i < n; i++) {
          const chip = new Mesh(this.chipShape, this.chipMat(value, balance < 0))
          chip.scale.setScalar(size)
          chip.position.set(px + (random() - 0.5) * 0.03, (0.026 + i * 0.0515) * size, pz + (random() - 0.5) * 0.03)
          // The value on top is turned to be read.
          chip.rotation.y = Math.PI / 2 + (i === n - 1 ? (random() - 0.5) * 0.5 : random() * 6)
          chip.castShadow = chip.receiveShadow = true
          this.bank.add(chip)
        }
      })
    })
  }

  /** Lights in the hall behind the far side, which draw a bright edge on the chairs, the posts and the players' cards. */
  static lamps(): PointLight[] {
    return ([[-9, 7, -12.5], [9, 7, -12.5]] as const).map(([x, y, z]) => {
      const lamp = new PointLight('#ffc27d', 95, 30, 1.7)
      lamp.position.set(x, y, z)
      return lamp
    })
  }

  private disposeModels() {
    this.models?.traverse((o) => {
      if (!(o instanceof Mesh)) return
      ;(o.geometry as BufferGeometry).dispose()
      const m = o.material as MeshStandardMaterial
      for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap]) t?.dispose()
      m.dispose()
    })
  }

  /** What is in the scene is disposed of with it. This is the rest. */
  dispose() {
    this.gone = true
    for (const x of this.loose) x.dispose()
    this.chipShape.dispose()
    for (const m of [...this.chipMats.values()].flat() as MeshPhysicalMaterial[]) {
      m.map?.dispose()
      m.dispose()
    }
    this.disposeModels()
  }
}
