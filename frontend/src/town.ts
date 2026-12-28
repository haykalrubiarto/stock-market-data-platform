// Everything around the buildings: land, roads, traffic, lamps, trees, boats and a plane.
import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Layout, Plot } from './stocks.ts'

export const GROUND = 0.8
const EDGE = 140
// Twice as large as the buildings' floors ask for, or nobody would see the cars.
const METRE = 0.17
const { lerp } = THREE.MathUtils

// Seeded so the city looks the same on every visit.
let seed = 7
export const random = () => {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}
const between = (low: number, high: number) => low + random() * (high - low)

// x roads run left to right at a given z; z roads run front to back at a given x.
interface Road { axis: 'x' | 'z'; at: number; width: number; gap: number; from?: number; to?: number }
export const ROADS: Record<Layout, Road[]> = {
  wide: [
    { axis: 'x', at: 17.6, width: 3.2, gap: 11 },
    { axis: 'x', at: 3.5, width: 2.4, gap: 15 },
    { axis: 'x', at: -9.8, width: 2.4, gap: 15 },
    { axis: 'x', at: -24.2, width: 2.4, gap: 15 },
    { axis: 'z', at: -74, width: 2.4, gap: 15 },
    { axis: 'z', at: 74, width: 2.4, gap: 15 },
  ],
  narrow: [
    { axis: 'x', at: 17.6, width: 3.2, gap: 11 },
    { axis: 'x', at: -83, width: 2.4, gap: 15 },
    { axis: 'z', at: -31, width: 2.4, gap: 13 },
    { axis: 'z', at: 31, width: 2.4, gap: 13 },
    { axis: 'x', at: -34, width: 2.4, gap: 15, from: 31 },
    { axis: 'x', at: -34, width: 2.4, gap: 15, to: -31 },
  ],
}

/* ---------- models ---------- */

// A part with one flat colour, ready to merge with others.
function part(geometry: THREE.BufferGeometry, hex: string, x = 0, y = 0, z = 0) {
  geometry.deleteAttribute('uv')
  geometry.translate(x, y, z)
  const { r, g, b } = new THREE.Color(hex), count = geometry.attributes.position.count
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [r, g, b]).flat(), 3))
  return geometry
}
const box = (w: number, h: number, d: number, hex: string, x?: number, y?: number, z?: number) => part(new THREE.BoxGeometry(w, h, d), hex, x, y, z)

type Point = [number, number]
const outline = (points: Point[]) => new THREE.Shape(points.map(p => new THREE.Vector2(...p)))

// Three uneven clumps read as a tree from any distance; the trunk is hidden in the shade below.
function treeModel() {
  const clump = (size: number, x: number, y: number, z: number, light: string, big = false) => {
    const leaves = mergeVertices(new THREE.IcosahedronGeometry(size, big ? 1 : 0).deleteAttribute('normal').deleteAttribute('uv')), at = leaves.attributes.position
    for (let i = 0; i < at.count; i++) {
      const k = 0.78 + 0.44 * Math.abs(Math.sin(at.getX(i) * 9 + i * 2.1) * Math.cos(at.getZ(i) * 7 + i))
      at.setXYZ(i, at.getX(i) * k, at.getY(i) * k * 1.05, at.getZ(i) * k)
    }
    leaves.computeVertexNormals()
    return part(leaves, light, x, y, z)
  }
  return mergeGeometries([clump(0.62, 0, 1.15, 0, '#fff', true), clump(0.46, 0.42, 0.85, 0.16, '#c9c9c9'), clump(0.44, -0.36, 0.8, -0.22, '#b4b4b4'), part(new THREE.CylinderGeometry(0.06, 0.09, 0.7, 5), '#4a4038', 0, 0.3, 0)])
}

// An ordinary family car, in metres: 4.6 long, 1.85 wide, 1.5 tall.
const carModel = () => mergeGeometries([
  box(4.7, 0.05, 1.95, '#14171a', 0, 0.05),
  box(4.6, 0.62, 1.85, '#fff', 0, 0.62),
  box(2.5, 0.5, 1.6, '#20262c', -0.25, 1.16),
  box(2, 0.1, 1.5, '#fff', -0.25, 1.45),
  ...[[1.42, 0.86], [1.42, -0.86], [-1.42, 0.86], [-1.42, -0.86]].map(([x, z]) =>
    part(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12).rotateX(Math.PI / 2), '#101214', x, 0.34, z)),
]).scale(METRE, METRE, METRE)
const carLightsModel = () => mergeGeometries([0.65, -0.65].flatMap(z => [
  box(0.1, 0.22, 0.42, '#ffe9c4', 2.28, 0.72, z),
  box(0.1, 0.2, 0.42, '#ff2a1c', -2.28, 0.76, z),
])).scale(METRE, METRE, METRE)

// Headlight glow on the road: bright at the bumper, black (so invisible when added) at the edges.
function beamModel() {
  const beam = new THREE.BufferGeometry()
  beam.setAttribute('position', new THREE.Float32BufferAttribute([2.4, 0.3, 1, 2.4, 0.3, 0, 2.4, 0.3, -1, 16, 0.3, 3.2, 16, 0.3, 0, 16, 0.3, -3.2].map(n => n * METRE), 3))
  beam.setAttribute('color', new THREE.Float32BufferAttribute([0, 0, 0, 1.3, 1, 0.6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 3))
  return beam.setIndex([0, 3, 1, 1, 3, 4, 1, 4, 5, 1, 5, 2])
}

const lampModel = () => mergeGeometries([
  part(new THREE.CylinderGeometry(0.035, 0.055, 2.1, 6), '#2b3238', 0, 1.05, 0),
  box(0.06, 0.05, 0.75, '#2b3238', 0, 2.1, 0.34),
])

function boatModel() {
  const hull = new THREE.BoxGeometry(4.4, 0.6, 1.3, 10, 1, 1), at = hull.attributes.position
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i), low = at.getY(i) < 0
    const taper = x > 0 ? Math.sqrt(1 - (x / 2.25) ** 2) : 1
    at.setZ(i, at.getZ(i) * taper * (low ? 0.6 : 1))
    if (low) at.setX(i, x * 0.86)
  }
  hull.computeVertexNormals()
  const sail = (points: Point[], hex: string) => part(new THREE.ShapeGeometry(outline(points)), hex)
  return mergeGeometries([
    part(hull, '#f4efe6', 0, 0.3, 0),
    box(1.5, 0.3, 0.7, '#8a5a3a', -0.7, 0.72, 0),
    part(new THREE.CylinderGeometry(0.04, 0.05, 6, 6), '#6d5442', 0.2, 3.3, 0),
    sail([[0.1, 1.1], [0.1, 6.1], [-2, 1.1]], '#fffaf0'),
    sail([[0.35, 0.9], [2, 0.8], [0.35, 5.2]], '#f3dcc0'),
  ])
}

// A four-engine airliner. Nose at +x, wings along z. Windows and lights are separate so they can glow.
function planeModel() {
  const slab = (points: Point[], thickness: number, hex: string, y: number) => part(
    mergeVertices(new THREE.ExtrudeGeometry(outline(points), { depth: thickness, bevelEnabled: false }).rotateX(Math.PI / 2)), hex, 0, y, 0)
  const upright = (points: Point[], thickness: number, hex: string, z: number) => part(
    mergeVertices(new THREE.ExtrudeGeometry(outline(points), { depth: thickness, bevelEnabled: false })), hex, 0, 0, z - thickness / 2)

  const profile = new THREE.SplineCurve([[0.05, -7.6], [0.4, -6], [0.72, -4.2], [0.78, -3], [0.78, 0], [0.78, 4], [0.7, 5.4], [0.46, 6.4], [0.2, 6.85], [0, 6.95]].map(p => new THREE.Vector2(...p)))
  const hull = part(new THREE.LatheGeometry(profile.getPoints(48), 28).rotateZ(-Math.PI / 2), '#fbf8f2')
  const at = hull.attributes.position, paint = hull.attributes.color, belly = new THREE.Color('#aab4ba')
  for (let i = 0; i < at.count; i++) {
    if (at.getY(i) < -0.3) paint.setXYZ(i, belly.r, belly.g, belly.b)
    const past = Math.max(0, -3 - at.getX(i))
    at.setY(i, at.getY(i) + past ** 2 * 0.028)
  }
  hull.computeVertexNormals()

  const sides = [1, -1]
  const body = [
    hull,
    part(new THREE.SphereGeometry(0.5, 16, 12).scale(1.05, 0.5, 1.06), '#18242e', 5.72, 0.3, 0),
    upright([[-4.6, 0.6], [-6.5, 3.5], [-7.6, 3.5], [-7, 0.6]], 0.16, '#1f6f86', 0),
    upright([[-5.55, 2.05], [-6.17, 3], [-7.46, 3], [-7.27, 2.05]], 0.18, '#fbf8f2', 0),
    ...sides.flatMap(side => [
      slab([[2.1, side * 0.5], [-1.9, side * 8.6], [-2.9, side * 8.6], [-1.5, side * 2.6], [-1.6, side * 0.5]], 0.16, '#d5dce0', -0.28),
      slab([[-1.5, side * 2.6], [-2.35, side * 6.2], [-2.62, side * 6.2], [-1.85, side * 2.6]], 0.08, '#8f9ba2', -0.3),
      upright([[-1.95, -0.3], [-2.75, 0.75], [-3.15, 0.75], [-2.9, -0.3]], 0.08, '#1f6f86', side * 8.6),
      slab([[-5.6, side * 0.2], [-6.8, side * 3.1], [-7.4, side * 3.1], [-7, side * 0.2]], 0.12, '#d5dce0', 0.55),
      box(8.8, 0.13, 0.04, '#1f6f86', 0.5, -0.12, side * 0.765),
      ...[4.75, 0.9, -3.4].map(x => box(0.34, 0.62, 0.03, '#c3cbd0', x, 0.08, side * 0.772)),
      ...[[1.15, 2.9], [-0.55, 5.6]].flatMap(([x, z]) => [
        part(new THREE.CylinderGeometry(0.44, 0.32, 1.7, 16).rotateZ(-Math.PI / 2), '#eef0ef', x, -0.85, side * z),
        part(new THREE.CylinderGeometry(0.36, 0.36, 0.04, 16).rotateZ(-Math.PI / 2), '#1a2026', x + 0.85, -0.85, side * z),
        part(new THREE.CylinderGeometry(0.24, 0.12, 0.5, 12).rotateZ(Math.PI / 2), '#59646b', x - 1.05, -0.85, side * z),
        box(1.2, 0.4, 0.1, '#b9c2c7', x - 0.35, -0.5, side * z),
      ]),
    ]),
  ]
  const windows = sides.flatMap(side => Array.from({ length: 21 }, (_, i) => -3 + i * 0.36)
    .filter(x => Math.abs(x - 0.9) > 0.3)
    .map(x => box(0.19, 0.25, 0.05, '#fff', x, 0.2, side * 0.745)))
  const lights = [box(0.22, 0.12, 0.14, '#ff3020', -2, -0.3, -8.68), box(0.22, 0.12, 0.14, '#30ff70', -2, -0.3, 8.68)]
  return { body: mergeGeometries(body), windows: mergeGeometries(windows), lights: mergeGeometries(lights) }
}

function glowTexture() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 })
  const ctx = canvas.getContext('2d')!, fade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  fade.addColorStop(0, '#ffc98a')
  fade.addColorStop(0.4, '#8a6233')
  fade.addColorStop(1, '#000')
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, 64, 64)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/* ---------- the town ---------- */

export function createTown() {
  const group = new THREE.Group()
  const solid = (options: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, ...options })
  const added = (options: THREE.MeshBasicMaterialParameters = {}) => new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, ...options })
  const crowd = <M extends THREE.Material>(geometry: THREE.BufferGeometry, material: M, count: number) => {
    const mesh = new THREE.InstancedMesh(geometry, material, count)
    mesh.frustumCulled = false
    group.add(mesh)
    return mesh
  }

  const flat = (hex: string, lift: number) => ({ material: new THREE.MeshStandardMaterial({ color: hex, roughness: 0.95 }), lift })
  const PAVING = flat('#b5a896', 0.015), KERB = flat('#cfc5b6', 0.025), ASPHALT = flat('#565d62', 0.035)
  const tile = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  const surfaces = new THREE.Group()
  const land = new THREE.Mesh(new THREE.BoxGeometry(EDGE * 2, GROUND * 2, 1), new THREE.MeshStandardMaterial({ color: '#66714a', roughness: 1 }))
  const quay = new THREE.Mesh(new THREE.BoxGeometry(EDGE * 2, GROUND * 2 + 0.1, 0.7), new THREE.MeshStandardMaterial({ color: '#cfc5b6', roughness: 0.9 }))
  const pier = quay.clone()
  group.add(pier)
  land.receiveShadow = quay.receiveShadow = true
  group.add(land, quay, surfaces)
  const lay = ({ material, lift }: ReturnType<typeof flat>, x: number, z: number, width: number, depth: number) => {
    const mesh = new THREE.Mesh(tile, material)
    mesh.position.set(x, GROUND + lift, z)
    mesh.scale.set(width, 1, depth)
    mesh.receiveShadow = true
    surfaces.add(mesh)
  }

  const paint = crowd(tile, new THREE.MeshStandardMaterial({ color: '#f1e9d8', roughness: 0.9 }), 3000)
  const trees = crowd(treeModel(), solid({ roughness: 1 }), 3600)
  trees.castShadow = true
  const lamps = crowd(lampModel(), solid(), 520)
  const bulbs = crowd(new THREE.BoxGeometry(0.24, 0.12, 0.42).translate(0, 2.05, 0.66), new THREE.MeshBasicMaterial(), 520)
  const pools = crowd(new THREE.PlaneGeometry(7.5, 7.5).rotateX(-Math.PI / 2).translate(0, 0.16, 0.8), added({ map: glowTexture() }), 520)
  const cars = crowd(carModel(), solid({ roughness: 0.35, metalness: 0.15 }), 900)
  const carLights = crowd(carLightsModel(), new THREE.MeshBasicMaterial({ vertexColors: true }), 900)
  const beams = crowd(beamModel(), added({ vertexColors: true }), 900)
  // Lights sit exactly where their lamp or car is, so they share its positions.
  bulbs.instanceMatrix = pools.instanceMatrix = lamps.instanceMatrix
  carLights.instanceMatrix = beams.instanceMatrix = cars.instanceMatrix

  const boats = crowd(boatModel(), solid({ side: THREE.DoubleSide }), 10)
  const fleet = Array.from({ length: boats.count }, (_, i) => ({
    x: -160 + i * 34 + between(-8, 8), z: between(-120, -15), speed: between(0.5, 1.1) * (i % 2 ? 1 : -1), size: between(0.8, 1.25), sway: random() * 6,
  }))
  const model = planeModel(), plane = new THREE.Group()
  const cabin = new THREE.Mesh(model.windows, new THREE.MeshBasicMaterial({ fog: false }))
  plane.add(
    new THREE.Mesh(model.body, solid({ roughness: 0.4, fog: false, side: THREE.DoubleSide })),
    cabin,
    new THREE.Mesh(model.lights, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false })),
  )
  plane.scale.setScalar(0.95)
  group.add(plane)

  const matrix = new THREE.Matrix4(), scale = new THREE.Vector3(), tint = new THREE.Color()
  const place = (mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, turn: number, sx: number, sy = sx, sz = sx) =>
    mesh.setMatrixAt(i, matrix.makeRotationY(turn).scale(scale.set(sx, sy, sz)).setPosition(x, y, z))

  let traffic: { road: Road; from: number; straight: number; radius: number; lap: number; speed: number; start: number; share: number }[] = []
  let sky = 66, shore = 0

  function arrange(layout: Layout, plots: Plot[], halves: number[], back: number, front: number) {
    const roads = ROADS[layout].map(road => road.axis === 'x'
      ? { from: -EDGE, to: EDGE, ...road }
      : { from: back, to: ROADS[layout][0].at - ROADS[layout][0].width / 2, ...road })
    const point = (road: Road, along: number, across: number) => road.axis === 'x' ? [along, road.at + across] : [road.at + across, along]
    // Level flight in the strip of sky between the menu and the headline, well above every tower.
    sky = layout === 'wide' ? 65.5 : 75.5
    shore = back

    land.scale.z = front - back
    land.position.z = (front + back) / 2
    quay.position.z = front
    pier.position.z = back
    surfaces.clear()
    const halfCity = Math.max(...plots.map(plot => Math.abs(plot.x) + plot.width / 2)) + 1.2
    for (const z of new Set(plots.map(plot => plot.z))) lay(PAVING, 0, z, halfCity * 2, plots.find(plot => plot.z === z)!.width + 1.8)
    lay(PAVING, 0, front - 1.3, EDGE * 2, 2)
    for (const { axis, at, width, from, to } of roads) {
      const middle = (from + to) / 2, length = to - from
      for (const [surface, extra] of [[KERB, 1], [ASPHALT, 0]] as const) {
        if (axis === 'x') lay(surface, middle, at, length, width + extra)
        else lay(surface, at, middle, width + extra, length)
      }
    }

    // Lane dashes and a few zebra crossings on the waterfront.
    let marks = 0
    for (const road of roads) for (let s = road.from + 1.5; s < road.to - 1; s += 2.4) {
      const [x, z] = point(road, s, 0)
      place(paint, marks++, x, GROUND + 0.045, z, road.axis === 'x' ? 0 : Math.PI / 2, 1, 1, 0.08)
    }
    for (const x of layout === 'wide' ? [-52, -17, 17, 52] : [-14, 14]) for (let i = 0; i < 9; i++) {
      place(paint, marks++, x, GROUND + 0.046, roads[0].at + (i - 4) * 0.32, 0, 0.7, 1, 0.15)
    }
    paint.count = marks

    let lit = 0
    for (const road of roads) for (let s = road.from + 4, side = 1; s < road.to - 2; s += 6.5, side = -side) {
      const [x, z] = point(road, s, side * (road.width / 2 + 0.25))
      const turn = (road.axis === 'x' ? 0 : Math.PI / 2) + (side > 0 ? Math.PI : 0)
      place(lamps, lit++, x, GROUND, z, turn, 0.62)
    }
    for (let x = -EDGE + 1; x < EDGE; x += 6.5) place(lamps, lit++, x, GROUND, front - 1.7, 0, 0.62)
    lamps.count = bulbs.count = pools.count = lit

    let grown = 0
    const plant = (x: number, z: number, size: number) => {
      if (grown === trees.instanceMatrix.count) return
      place(trees, grown, x, GROUND, z, random() * 6.3, size * between(0.85, 1.15), size * between(0.85, 1.3))
      trees.setColorAt(grown++, tint.setHSL(between(0.22, 0.31), between(0.27, 0.41), between(0.15, 0.27)))
    }
    const nearRoad = (x: number, z: number, room: number) => roads.some(road => {
      const [along, across] = road.axis === 'x' ? [x, z] : [z, x]
      return along > road.from - room && along < road.to + room && Math.abs(across - road.at) < road.width / 2 + room
    })
    const nearTower = (x: number, z: number, room: number) => plots.some((plot, i) => Math.max(Math.abs(plot.x - x), Math.abs(plot.z - z)) < halves[i] + room)
    // Rows along both shores and the avenues.
    for (const row of [front - 3.2, front - 4.3, back + 1.4]) for (let x = -EDGE + 1; x < EDGE; x += between(1.3, 2)) plant(x, row + between(-0.15, 0.15), between(0.55, 0.8))
    for (const road of roads) for (const side of [1, -1]) for (let s = road.from + 1; s < road.to - 1; s += between(2.2, 4)) {
      const [x, z] = point(road, s, side * (road.width / 2 + 0.75))
      if (!nearTower(x, z, 0.3) && !roads.some(other => other !== road && Math.abs((other.axis === 'x' ? z : x) - other.at) < other.width / 2 + 0.4)) plant(x, z, between(0.4, 0.62))
    }
    // Small gardens between the buildings, and woods beyond the last street, thinning out in clearings.
    for (let tries = 0; tries < 9000; tries++) {
      const x = between(-EDGE + 1, EDGE - 1), z = between(back + 1, front - 4.5), inCity = Math.abs(x) < halfCity
      if (nearRoad(x, z, 1.1) || nearTower(x, z, 0.75)) continue
      if (inCity ? Math.sin(x * 0.9) * Math.cos(z * 0.7 + x * 0.2) > 0.72 : Math.sin(x * 0.21) + Math.sin(z * 0.3 + x * 0.1) > -0.2) plant(x, z, inCity ? between(0.4, 0.6) : between(0.55, 1.05))
    }
    trees.count = grown

    // Cars drive up one lane, turn round at the end and come back down the other.
    // Every car on a road keeps the same speed, so none ever catches another.
    traffic = []
    for (const road of roads) {
      const from = road.from + 1.5, straight = road.to - road.from - 3, radius = road.width / 4.6
      const lap = 2 * (straight + Math.PI * radius), count = Math.floor(lap / (road.gap * 0.62)), speed = between(1.8, 2.6)
      for (let i = 0; i < count && traffic.length < cars.instanceMatrix.count; i++) {
        traffic.push({ road, from, straight, radius, lap, speed, start: (i + between(0.1, 0.7)) * lap / count, share: random() })
        cars.setColorAt(traffic.length - 1, tint.set(['#f2efe9', '#f2efe9', '#aeb6bb', '#343b42', '#27465f', '#8e2f2a', '#e0a92e'][Math.floor(random() * 7)]))
      }
    }
    cars.count = carLights.count = beams.count = traffic.length

    for (const mesh of [paint, lamps, trees]) mesh.instanceMatrix.needsUpdate = true
    trees.instanceColor!.needsUpdate = cars.instanceColor!.needsUpdate = true
  }

  // mood runs from 0 (storm) to 1 (clear). Heavy trading days have heavy traffic.
  function update(time: number, mood: number) {
    const busy = lerp(1, 0.6, mood)
    traffic.forEach(({ road, from, straight, radius, lap, speed, start, share }, i) => {
      // How far round the lap: out along the straight, half a turn, back, half a turn.
      const gone = (start + speed * time) % lap, half = lap / 2, returning = gone >= half
      const leg = gone % half
      const turn = (returning ? Math.PI : 0) + Math.max(0, leg - straight) / radius
      const run = Math.min(leg, straight)
      const along = from + (returning ? straight - run : run) + Math.sin(turn) * radius
      const across = Math.cos(turn) * radius
      const shown = share < busy ? 1 : 0
      if (road.axis === 'x') place(cars, i, along, GROUND + 0.04, road.at + across, turn, shown)
      else place(cars, i, road.at - across, GROUND + 0.04, along, turn - Math.PI / 2, shown)
    })
    cars.instanceMatrix.needsUpdate = true

    const dark = 1 - mood
    carLights.material.color.setScalar(lerp(1, 3.6, dark))
    bulbs.material.color.set('#ffd9a0').multiplyScalar(lerp(1, 6, dark))
    pools.visible = beams.visible = dark > 0.02
    pools.material.opacity = dark * 0.75
    beams.material.opacity = dark * 0.8

    fleet.forEach(({ x, z, speed, size, sway }, i) => {
      const at = THREE.MathUtils.euclideanModulo(x + speed * time + 170, 340) - 170
      place(boats, i, at, Math.sin(time * 0.9 + sway) * 0.12, shore + z, speed > 0 ? 0 : Math.PI, size)
    })
    boats.instanceMatrix.needsUpdate = true

    const flown = (time * 5 + 62) % 290
    plane.position.set(flown - 145, sky, shore - 5)
    plane.rotation.set(0.3, 0.2, 0.02)
    cabin.material.color.set('#22384a').lerp(tint.set('#ffd08a').multiplyScalar(1.6), dark)
  }

  return { group, arrange, update, small: [trees, cars, carLights, beams, lamps, bulbs, pools, paint] }
}
