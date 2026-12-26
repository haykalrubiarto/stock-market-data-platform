import * as THREE from 'three'
import { Water } from 'three/addons/objects/Water.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { clearness, fitDistance, layouts, litShare } from './stocks.ts'
import type { Layout, MarketDay, Stock } from './stocks.ts'
import { GROUND, createTown, random } from './town.ts'

const { damp, lerp, clamp, smoothstep, degToRad } = THREE.MathUtils

const color = (hex: string) => new THREE.Color(hex)
const MOODS = {
  zenith: [color('#141a22'), color('#123a63')],
  middle: [color('#38444c'), color('#4b9bb0')],
  horizon: [color('#7d8a84'), color('#ffc997')],
  ridge: [color('#46525a'), color('#8a98a0')],
  water: [color('#0b1418'), color('#0c3348')],
  key: [color('#9fb4bd'), color('#ffd9b0')],
} satisfies Record<string, [storm: THREE.Color, clear: THREE.Color]>

/* ---------- sky ---------- */

const SUN = new THREE.Vector3(0.47, 0.075, -1).normalize()
const skyUniforms = {
  zenith: { value: color('#000') },
  middle: { value: color('#000') },
  horizon: { value: color('#000') },
  sun: { value: SUN },
  mood: { value: 1 },
  time: { value: 0 },
  flash: { value: 0 },
  squeeze: { value: 1 },
}
const skyMaterial = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  uniforms: skyUniforms,
  vertexShader: `
    varying vec3 vDir;
    void main() {
      vDir = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    }`,
  fragmentShader: `
    uniform vec3 zenith, middle, horizon, sun;
    uniform float mood, time, flash, squeeze;
    varying vec3 vDir;
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3. - 2. * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
    }
    float fbm(vec2 p) {
      float sum = 0., amp = .5;
      for (int i = 0; i < 5; i++) { sum += amp * noise(p); p = p * 2.03 + 17.; amp *= .5; }
      return sum;
    }
    void main() {
      vec3 dir = normalize(vDir);
      float y = max(dir.y, 0.) * squeeze;
      vec3 sky = mix(horizon, middle, smoothstep(0., .2, y));
      sky = mix(sky, zenith, smoothstep(.12, .55, y));
      float toSun = max(dot(dir, sun), 0.);
      sky += mood * (vec3(1., .5, .2) * pow(toSun, 18.) * .22 + vec3(1., .75, .45) * pow(toSun, 420.) * .8);
      vec2 plane = dir.xz / (y + .12);
      float wisps = smoothstep(.5, .95, fbm(plane * vec2(.45, 1.5) + time * .006));
      float storm = smoothstep(.25, .8, fbm(plane * .7 + time * .03));
      sky = mix(sky, vec3(1., .84, .72), wisps * mood * .5 * smoothstep(.02, .15, y));
      sky = mix(sky, sky * .35 + vec3(.012, .016, .02), storm * (1. - mood) * smoothstep(.0, .22, y));
      sky += flash * vec3(.55, .65, .8) * (.25 + storm);
      gl_FragColor = vec4(sky, 1.);
    }`,
})

/* ---------- buildings ---------- */

// Footprint radius at an angle: 2 is a circle, higher numbers approach a square.
const outline = (angle: number, power: number) =>
  (Math.abs(Math.cos(angle)) ** power + Math.abs(Math.sin(angle)) ** power) ** (-1 / power)

interface Section {
  from: number
  to: number
  power: number
  depth?: number
  radius: (t: number) => number
  twist?: (t: number) => number
}

const SIDES = 72
function loft({ from, to, power, depth = 1, radius, twist = () => 0 }: Section) {
  const levels = Math.max(2, Math.ceil((to - from) / 1.2))
  const positions: number[] = [], uvs: number[] = [], index: number[] = []
  const ring = (t: number) => Array.from({ length: SIDES + 1 }, (_, i) => {
    const angle = -Math.PI / 2 + (i / SIDES) * Math.PI * 2
    const r = outline(angle, power) * radius(t)
    const x = Math.cos(angle) * r, z = Math.sin(angle) * r * depth
    const c = Math.cos(twist(t)), s = Math.sin(twist(t))
    return [x * c - z * s, x * s + z * c]
  })
  const base = ring(0)
  const along = [0]
  for (let i = 1; i <= SIDES; i++) along[i] = along[i - 1] + Math.hypot(base[i][0] - base[i - 1][0], base[i][1] - base[i - 1][1])

  for (let level = 0; level <= levels; level++) {
    const y = lerp(from, to, level / levels)
    ring(level / levels).forEach(([x, z], i) => {
      positions.push(x, y, z)
      uvs.push(along[i], y)
      if (level < levels && i < SIDES) {
        const a = level * (SIDES + 1) + i, above = a + SIDES + 1
        index.push(a, above, a + 1, a + 1, above, above + 1)
      }
    })
  }
  // The roof has its own vertices for a crisp edge; v = -100 tells the shader there are no windows.
  const centre = positions.length / 3
  positions.push(0, to, 0)
  uvs.push(0, -100)
  ring(1).forEach(([x, z], i) => {
    positions.push(x, to, z)
    uvs.push(0, -100)
    if (i < SIDES) index.push(centre, centre + i + 2, centre + i + 1)
  })
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

const shapes: ((h: number, r: number) => Section[])[] = [
  // Domed drum
  (h, r) => [{ from: 0, to: h, power: 2, radius: t => r * Math.sqrt(1 - 0.82 * Math.max(0, (t - 0.45) / 0.55) ** 2.4) }],
  // Twisting tower
  (h, r) => [{ from: 0, to: h, power: 5, radius: t => r * (0.92 - 0.2 * t), twist: t => t * Math.min(1.5, h / 24) }],
  // Stepped tower
  (h, r) => [[0, 0.55, 1], [0.55, 0.82, 0.78], [0.82, 1, 0.55]].map(([a, b, k]) => ({ from: a * h, to: b * h, power: 9, radius: () => r * k * 0.95 })),
  // Swelling leaf
  (h, r) => [{ from: 0, to: h, power: 2.7, depth: 0.85, radius: t => r * (0.78 + 0.24 * Math.sin(Math.PI * (0.12 + t * 0.8))) }],
  // Paired slabs, one taller
  (h, r) => [{ from: 0, to: h * 0.86, power: 8, radius: () => r * 0.95 }, { from: h * 0.86, to: h, power: 8, depth: 0.45, radius: () => r * 0.95 }],
]
// Neighbouring giants get different silhouettes.
const TOP_SHAPES = [1, 0, 2, 3, 4, 1, 3, 2, 0, 4, 2, 3]
const FACADES = ['#d9d0c2', '#a9b3b6', '#c9a98c', '#8d9ca5', '#b98f78']

function facade(rank: number) {
  const uniforms = { lit: { value: 0 }, glow: { value: 1 }, tall: { value: 1 }, hover: { value: 0 }, seed: { value: rank * 3.7 } }
  const material = new THREE.MeshStandardMaterial({ color: FACADES[(rank * 3) % 5], roughness: 0.75 })
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWall;\nuniform float tall;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n// A taller building gets more floors, not taller ones.\nvWall = vec2(uv.x, uv.y < 0. ? uv.y : uv.y * tall);')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vWall;
        uniform float lit, glow, hover, seed;
        float windowHash(vec2 p) { p = fract(p * vec2(123.34, 456.21) + seed * .013); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        // A stripe that fades to its average once it is thinner than a pixel, so facades don't shimmer.
        float stripe(float at, float share, float px) {
          float edge = min(px, .5);
          return mix(1. - smoothstep(share - edge, share + edge, at), share, clamp(px * 1.6 - .3, 0., 1.));
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 grid = vWall / vec2(.62, .92);
        vec2 px = fwidth(grid);
        vec2 cell = floor(grid);
        float slab = stripe(fract(grid.y), .34, px.y);
        float glass = (1. - slab) * (1. - stripe(fract(grid.x), .1, px.x)) * step(-50., vWall.y);
        float far = clamp(max(px.x, px.y) * 1.4 - .4, 0., 1.);
        float lamp = mix(step(windowHash(cell), lit) * (.55 + .9 * windowHash(cell + 31.)) * (.7 + .5 * fract(grid.y)), lit, far);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.2, .33, .41), glass);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .24, glass);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = glass * .88;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += glass * lamp * glow * vec3(1., .58, .24) + hover * (slab * .5 + .12) * vec3(1., .72, .42);`)
  }
  return { material, uniforms }
}

const FONT = "'Archivo Variable', sans-serif"
function textTexture(
  lines: string[],
  { size, weight, width, height, plate }: { size: number; weight: number; width: number; height: number; plate?: string },
) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const ctx = canvas.getContext('2d')!
  ctx.font = `${weight} expanded ${size}px ${FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  if (plate) {
    ctx.fillStyle = plate
    ctx.fillRect(0, 0, width, height)
  }
  ctx.fillStyle = '#fffaf3'
  lines.forEach((line, i) => ctx.fillText(line, width / 2, height * ((i + 0.5) / lines.length), width))
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

function building(stock: Stock, rank: number, height: number) {
  const { width } = layouts.wide[rank]
  const shape = shapes[rank < 12 ? TOP_SHAPES[rank] : [0, 2, 3, 4][rank % 4]]
  const { material, uniforms } = facade(rank)
  const mesh = new THREE.Mesh(mergeGeometries(shape(height, width / 2).map(loft)), material)
  mesh.castShadow = mesh.receiveShadow = true

  const signWidth = rank < 12 ? 6.4 : 4.2
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(signWidth, signWidth * 0.34),
    new THREE.MeshBasicMaterial({
      map: textTexture([stock.symbol], { size: 96, weight: 750, width: 400, height: 136, plate: '#0d2236' }),
      fog: false,
      side: THREE.DoubleSide,
    }),
  )
  sign.position.z = 0.6

  const group = new THREE.Group()
  group.add(mesh, sign)
  group.userData.rank = rank
  /** Makes the building this many times as tall as it was built, and leaves the sign its own size. */
  function stretch(tall: number) {
    group.scale.y = uniforms.tall.value = tall
    sign.scale.y = 1 / tall
    sign.position.y = height + (signWidth * 0.17 + 0.25) / tall
  }
  stretch(1)
  return { group, height, uniforms, stretch }
}

/* ---------- surroundings ---------- */

// Whole-number wave counts make the texture tile.
function rippleTexture() {
  const size = 256
  const waves = Array.from({ length: 34 }, (_, i) => {
    const reach = 2 + i * 0.7
    return [Math.round((random() - 0.5) * 2 * reach), Math.round((random() - 0.5) * 2 * reach) || 1, random() * 6.283, 1 / (1 + i * 0.22)]
  })
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let dx = 0, dy = 0
    for (const [kx, ky, phase, amp] of waves) {
      const slope = Math.cos((kx * x + ky * y) / size * 6.283 + phase) * amp
      dx += slope * kx
      dy += slope * ky
    }
    const n = new THREE.Vector3(-dx * 0.014, -dy * 0.014, 1).normalize()
    data.set([(n.x + 1) * 127.5, (n.y + 1) * 127.5, (n.z + 1) * 127.5, 255], (y * size + x) * 4)
  }
  const texture = new THREE.DataTexture(data, size, size)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

function ridge(z: number, height: number, phase: number) {
  const shape = new THREE.Shape().moveTo(-1800, -20)
  for (let x = -1800; x <= 1800; x += 12) {
    shape.lineTo(x, height * (0.55 + 0.3 * Math.sin(x * 0.009 + phase) + 0.15 * Math.sin(x * 0.031 + phase * 2) + 0.05 * Math.sin(x * 0.11)))
  }
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape.lineTo(1800, -20)), new THREE.MeshBasicMaterial({ fog: false }))
  mesh.position.z = z
  return mesh
}

const FALL = 110
function rainfall() {
  const points: number[] = []
  for (let i = 0; i < 1400; i++) {
    const x = (random() - 0.5) * 220, y = random() * FALL, z = (random() - 0.6) * 150 + 30
    for (const lift of [0, FALL]) points.push(x, y + lift, z, x + 0.25, y + lift + 2.6, z)
  }
  const mesh = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3)),
    new THREE.LineBasicMaterial({ color: '#c4d6de', transparent: true, depthWrite: false }),
  )
  mesh.frustumCulled = false
  return mesh
}

/* ---------- the city ---------- */

export interface Hit { rank: number; x: number; y: number }
export interface City {
  setDay: (day: MarketDay) => void
  visit: (rank: number | null) => void
}
interface Options {
  days: MarketDay[] // oldest first; each lists the same stocks in the same order
  calm: boolean
  onHover: (hit: Hit | null) => void
  onPick: (rank: number | null) => void
  signal: AbortSignal // aborting takes the city down again
}

export async function createCity(canvas: HTMLCanvasElement, { days, onHover, onPick, calm, signal }: Options): Promise<City> {
  await document.fonts.load(`800 expanded 100px ${FONT}`)
  signal.throwIfAborted()
  // Throws when WebGL is unavailable; the page then falls back to the list.
  const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' })
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false

  const scene = new THREE.Scene()
  const fog = scene.fog = new THREE.Fog('#fff', 150, 700)
  const camera = new THREE.PerspectiveCamera(38, 1, 1, 2500)

  const dome = new THREE.SphereGeometry(1400, 48, 32)
  const sky = new THREE.Mesh(dome, skyMaterial)
  // Drawn last, so its clouds are only computed where no building covers them.
  sky.renderOrder = 1
  scene.add(sky)
  const reflectedSky = new THREE.Scene().add(new THREE.Mesh(dome, skyMaterial))
  const pmrem = new THREE.PMREMGenerator(renderer)
  let environment: THREE.WebGLRenderTarget | undefined

  const key = new THREE.DirectionalLight('#fff', 3)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.normalBias = 0.12
  Object.assign(key.shadow.camera, { left: -100, right: 100, top: 65, bottom: -50, near: 1, far: 260 })
  scene.add(key, key.target)

  const ridges = [ridge(-620, 62, 1), ridge(-430, 36, 4)]
  const rain = rainfall()
  const town = createTown()
  scene.add(town.group, rain, ...ridges)

  const water = new Water(new THREE.PlaneGeometry(3000, 3000), {
    textureWidth: 1024, textureHeight: 1024, waterNormals: rippleTexture(), sunDirection: SUN, sunColor: '#ffb070', distortionScale: 2, fog: true,
  })
  water.rotation.x = -Math.PI / 2
  water.material.uniforms.size.value = 2.2
  scene.add(water)

  const headline = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 0.25),
    new THREE.MeshBasicMaterial({
      map: textTexture(['THE MARKET,', 'BUILT TO SCALE'], { size: 380, weight: 850, width: 4096, height: 860 }),
      transparent: true, fog: false, depthWrite: false,
    }),
  )
  scene.add(headline)

  // Strictly linear, so heights compare honestly. The tallest building of any day is 50 units.
  const unit = 50 / Math.max(...days.flatMap(({ stocks }) => stocks.map(stock => stock.cap)))
  const built = days[days.length - 1]
  const buildings = built.stocks.map((stock, rank) => building(stock, rank, stock.cap * unit))
  scene.add(...buildings.map(({ group }) => group))

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }))
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.24, 0.6, 1)
  composer.addPass(new RenderPass(scene, camera))
  composer.addPass(bloom)
  composer.addPass(new OutputPass())

  let day = built, mood = clearness(day.change), visiting: number | null = null, hovered: number | null = null
  let yaw = 0, wantedYaw = 0, distance = 0, spread = 0, layout: Layout | undefined
  const eye = new THREE.Vector3(), look = new THREE.Vector3(), wantedEye = new THREE.Vector3(), wantedLook = new THREE.Vector3()
  const offset = new THREE.Vector2(), wantedOffset = new THREE.Vector2()

  function aim(time: number) {
    const angle = yaw + (calm ? 0 : Math.sin(time * 0.12) * 0.025)
    if (visiting === null) {
      // High enough to see into the streets; higher still over the phone layout's many short ones.
      const [height, tilt] = layout === 'wide' ? [24, 0.022] : [46, -0.2]
      wantedEye.set(Math.sin(angle) * (distance + 10), height, Math.cos(angle) * (distance + 10) - 10)
      wantedLook.set(0, height + (distance + 10) * tilt, -10)
      wantedOffset.set(0, 0)
      return
    }
    const { group: { position, scale } } = buildings[visiting], height = buildings[visiting].height * scale.y
    // Wide: from the street. Narrow: from above, because its short streets stand too close together to see between.
    const [away, up] = layout === 'wide'
      ? [Math.max(15 + height * 1.75, 6.5 / spread), 5 + height * 0.08]
      : [Math.max(22 + height * 3, 6.5 / spread), 18 + height * 2.3]
    wantedLook.set(position.x, GROUND + height * 0.52, position.z)
    wantedEye.set(position.x + Math.sin(angle - 0.3) * away, wantedLook.y + up, position.z + Math.cos(angle - 0.3) * away)
    // Slide the picture aside so the panel never covers the building.
    if (innerWidth > 760) wantedOffset.set(Math.min(300, innerWidth * 0.27), 0)
    else wantedOffset.set(0, innerHeight * 0.2)
  }

  function arrange(next: Layout) {
    layout = next
    const plots = layouts[next]
    buildings.forEach(({ group: { position } }, rank) => { position.x = plots[rank].x; position.z = plots[rank].z })
    const back = Math.min(...plots.map(plot => plot.z)) - 13, front = 25
    const middle = (front + back) / 2
    key.target.position.set(0, 0, middle)
    key.position.set(85, 62, middle + 72)
    headline.position.z = back - 17
    town.arrange(next, plots, back, front)
    renderer.shadowMap.needsUpdate = true
  }

  // A phone's small screen can be drawn at its full sharpness with fewer pixels than a laptop's at 1.75.
  let budget = 3_000_000, slow = 0

  function resize() {
    const ratio = Math.min(devicePixelRatio, Math.max(1.75, Math.sqrt(budget / (innerWidth * innerHeight))))
    renderer.setPixelRatio(ratio)
    renderer.setSize(innerWidth, innerHeight, false)
    composer.setPixelRatio(ratio)
    composer.setSize(innerWidth, innerHeight)
    // Glow is blurry anyway, so half resolution looks the same and costs a quarter.
    bloom.setSize(innerWidth * ratio / 2, innerHeight * ratio / 2)
    camera.aspect = innerWidth / innerHeight
    const wanted = camera.aspect < 0.8 ? 'narrow' : 'wide'
    if (wanted !== layout) arrange(wanted)
    camera.fov = layout === 'wide' ? 38 : 58
    // Phones see only the lowest strip of sky, so pull the darker blue down behind the headline.
    skyUniforms.squeeze.value = layout === 'wide' ? 1 : 2.4
    spread = Math.tan(degToRad(camera.fov / 2)) * camera.aspect
    distance = Math.max(114, fitDistance(layouts[wanted], spread))
    fog.near = distance + 50
    fog.far = distance + 630
    const width = Math.min(128, 2 * (distance - headline.position.z) * spread * 0.9)
    const height = width * (860 / 4096)
    headline.scale.set(width, height * 4, 1)
    headline.position.y = (layout === 'wide' ? 48.4 : 49.4) + height / 2
  }
  addEventListener('resize', resize, { signal })
  resize()

  /* ---------- pointer ---------- */

  const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2()
  const buildingAt = (event: PointerEvent): number | null => {
    raycaster.setFromCamera(pointer.set(event.clientX / innerWidth * 2 - 1, 1 - event.clientY / innerHeight * 2), camera)
    return raycaster.intersectObjects(buildings.map(({ group }) => group))[0]?.object.parent?.userData.rank ?? null
  }
  const hover = (hit: Hit | null) => {
    hovered = hit && hit.rank
    canvas.classList.toggle('over', hit !== null)
    onHover(hit)
  }
  let press: { x: number; y: number; yaw: number; moved: boolean } | null = null
  canvas.addEventListener('pointerdown', event => {
    press = { x: event.clientX, y: event.clientY, yaw: wantedYaw, moved: false }
    canvas.setPointerCapture(event.pointerId)
  }, { signal })
  canvas.addEventListener('pointermove', event => {
    if (!press) {
      if (event.pointerType !== 'mouse') return
      const rank = buildingAt(event)
      return hover(rank === null ? null : { rank, x: event.clientX, y: event.clientY })
    }
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 6) press.moved = true
    if (!press.moved) return
    hover(null)
    canvas.classList.add('dragging')
    wantedYaw = clamp(press.yaw - (event.clientX - press.x) / innerWidth * 1.6, -0.55, 0.55)
  }, { signal })
  const release = () => { press = null; canvas.classList.remove('dragging') }
  canvas.addEventListener('pointerup', event => {
    if (press && !press.moved) onPick(buildingAt(event))
    release()
  }, { signal })
  canvas.addEventListener('pointercancel', release, { signal })
  canvas.addEventListener('pointerleave', () => hover(null), { signal })

  /* ---------- every frame ---------- */

  function paintMood() {
    for (const name of ['zenith', 'middle', 'horizon'] as const) skyUniforms[name].value.lerpColors(...MOODS[name], mood)
    skyUniforms.mood.value = mood
    fog.color.copy(skyUniforms.horizon.value)
    ridges.forEach((mesh, i) => mesh.material.color.lerpColors(...MOODS.ridge, mood).lerp(fog.color, i ? 0.1 : 0.5))
    water.material.uniforms.waterColor.value.lerpColors(...MOODS.water, mood)
    water.material.uniforms.sunColor.value.set('#ffb070').multiplyScalar(mood)
    water.material.uniforms.distortionScale.value = lerp(4.5, 1.8, mood)
    key.color.lerpColors(...MOODS.key, mood)
    key.intensity = lerp(0.7, 2.7, mood)
    rain.visible = !calm && mood < 0.95
    rain.material.opacity = (1 - mood) * 0.3
    const old = environment
    environment = pmrem.fromScene(reflectedSky, 0, 1, 2000)
    scene.environment = environment.texture
    scene.environmentIntensity = lerp(0.85, 0.62, mood)
    old?.dispose()
  }
  paintMood()

  const started = performance.now()
  let last = started, frame = 0
  aim(0)
  eye.copy(wantedEye)
  look.copy(wantedLook)

  renderer.setAnimationLoop(() => {
    const now = performance.now()
    const dt = calm ? 10 : Math.min((now - last) / 1000, 0.05)
    const time = calm ? 0 : (now - started) / 1000
    // Too slow for that many pixels. Battery saving on an iPhone runs at 30 frames a second, which is still fine.
    slow = now - last > 1000 / 24 ? slow + 1 : Math.max(0, slow - 1)
    if (slow > 30 && budget) {
      budget = 0
      resize()
    }
    last = now
    frame++

    const wantedMood = clearness(day.change)
    if (mood !== wantedMood) {
      mood = damp(mood, wantedMood, 4, dt) // Fast enough for a one-day storm to show while the year plays.
      if (Math.abs(mood - wantedMood) < 0.004) mood = wantedMood
      if (frame % 3 === 0 || mood === wantedMood) paintMood()
    }

    skyUniforms.time.value = time
    water.material.uniforms.time.value = time * 0.55
    town.update(time, mood)
    rain.position.y = -((time * 95) % FALL)
    // One soft flash every nine seconds, well under the flicker rate that can trigger seizures.
    const sinceFlash = (time + 6) % 9
    skyUniforms.flash.value = calm ? 0 : (1 - mood) * smoothstep(sinceFlash, 0, 0.12) * Math.exp(-sinceFlash * 5)

    let growing = false
    buildings.forEach(({ group: { position, scale }, height, uniforms, stretch }, rank) => {
      const stock = day.stocks[rank]
      const rise = calm ? 1 : 1 - 2 ** (-10 * clamp((time - 0.2 - (50 - rank) * 0.018) / 2.2, 0, 1))
      position.y = GROUND - (1 - rise) * (height * scale.y + 5)
      const tall = stock.cap / built.stocks[rank].cap
      if (Math.abs(scale.y - tall) > 0.001) {
        stretch(damp(scale.y, tall, 3, dt))
        growing = true
      }
      uniforms.lit.value = damp(uniforms.lit.value, litShare(stock.volume), 2.5, dt)
      uniforms.glow.value = lerp(0.95, 0.62, mood)
      uniforms.hover.value = damp(uniforms.hover.value, rank === hovered ? 1 : 0, 12, dt)
    })
    if (frame < 4 || time < 4 || growing || mood !== wantedMood) renderer.shadowMap.needsUpdate = true

    headline.material.opacity = damp(headline.material.opacity, visiting === null ? 1 - smoothstep(Math.abs(yaw), 0.12, 0.35) : 0, 6, dt)
    yaw = damp(yaw, wantedYaw, 6, dt)
    aim(time)
    const ease = 1 - Math.exp(-2.6 * dt)
    eye.lerp(wantedEye, ease)
    look.lerp(wantedLook, ease)
    offset.lerp(wantedOffset, ease)
    camera.position.copy(eye)
    camera.lookAt(look)
    camera.setViewOffset(innerWidth, innerHeight, offset.x, offset.y, innerWidth, innerHeight)
    composer.render(dt)
  })

  signal.addEventListener('abort', () => {
    renderer.setAnimationLoop(null)
    composer.dispose()
    renderer.resetState()
    renderer.dispose()
  })

  return {
    setDay: next => { day = next },
    visit: rank => { visiting = rank; wantedYaw = 0 },
  }
}
