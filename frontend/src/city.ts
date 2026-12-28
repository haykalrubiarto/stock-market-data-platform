import * as THREE from 'three'
import { Water } from 'three/addons/objects/Water.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { clearness, fitDistance, layouts, litShare } from './stocks.ts'
import type { Layout, MarketDay, Stock } from './stocks.ts'
import { facade, halfWidth, towerShape } from './towers.ts'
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
  mirror: { value: 0 },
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
    uniform float mood, time, flash, squeeze, mirror;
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
      sky += mood * (vec3(1., .5, .2) * pow(toSun, 18.) * .2 + vec3(1., .75, .45) * pow(toSun, 420.) * .8);
      vec2 plane = dir.xz / (y + .12);
      float wisps = smoothstep(.5, .95, fbm(plane * vec2(.45, 1.5) + time * .006));
      float storm = smoothstep(.25, .8, fbm(plane * .7 + time * .03));
      sky = mix(sky, mix(horizon, vec3(1.), .35), wisps * mood * .5 * smoothstep(.02, .15, y));
      sky = mix(sky, sky * .35 + vec3(.012, .016, .02), storm * (1. - mood) * smoothstep(.0, .22, y));
      sky += flash * vec3(.55, .65, .8) * (.25 + storm);
      // Only in the glass: the street, and the rest of the city standing opposite.
      if (mirror > .5) {
        float spot = atan(dir.x, dir.z) * 14., block = hash(vec2(floor(spot), 3.));
        float roof = .03 + .16 * block * block + .1 * step(.86, hash(vec2(floor(spot), 9.)));
        sky = mix(sky, middle * (.22 + .2 * block), .85 * step(dir.y, roof));
        sky = mix(sky, zenith * .25 + .02, smoothstep(.0, -.12, dir.y));
      }
      gl_FragColor = vec4(sky, 1.);
    }`,
})

/* ---------- buildings ---------- */

const FONT = "'Archivo Variable', sans-serif", WIDE = "'Archivo Wide', sans-serif"
/** Height of the camera, and how much its view falls with distance. */
const VIEW: Record<Layout, [number, number]> = { wide: [22, 0.004], narrow: [46, -0.2] }
function textTexture(
  lines: string[],
  { size, weight, width, height, plate, font = FONT }: { size: number; weight: number; width: number; height: number; plate?: string; font?: string },
) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const ctx = canvas.getContext('2d')!
  ctx.font = `${weight} ${size}px ${font}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  if (plate) {
    const long = ctx.measureText(lines[0]).width + size * 0.36
    ctx.fillStyle = plate
    ctx.fillRect((width - long) / 2, height / 2 - size * 0.55, long, size * 1.08)
  }
  ctx.fillStyle = '#fffaf3'
  lines.forEach((line, i) => ctx.fillText(line, width / 2, height * ((i + 0.5) / lines.length), width))
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

function building(stock: Stock, rank: number, height: number) {
  const { material, uniforms } = facade(rank, height), half = halfWidth(height)
  const mesh = new THREE.Mesh(towerShape(rank, height), material)
  mesh.castShadow = mesh.receiveShadow = true

  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 1.5),
    new THREE.MeshBasicMaterial({
      map: textTexture([stock.symbol], { size: 92, weight: 700, width: 512, height: 128, plate: 'rgb(13 34 54 / .9)' }),
      fog: false, transparent: true, depthWrite: false,
    }),
  )
  sign.renderOrder = 3
  sign.position.z = half * 0.5

  // Small buildings are easier to hit with some room around them.
  const reach = new THREE.Mesh(
    new THREE.BoxGeometry(half * 2 + 1.2, height + 1.4, half * 2 + 1.2).translate(0, height / 2 + 0.7, 0),
    new THREE.MeshBasicMaterial({ visible: false }),
  )

  const group = new THREE.Group()
  group.add(mesh, sign, reach)
  group.userData.rank = rank
  /** Makes the building this many times as tall as it was built, with letters this many times their size. */
  function stretch(tall: number, letters: number) {
    group.scale.y = uniforms.tall.value = tall
    sign.scale.set(letters, letters / tall, 1)
    sign.position.y = height + 0.62 * letters / tall
  }
  return { group, height, half, uniforms, sign, stretch }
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

/* ---------- the last step ---------- */

// The film curve, slightly darker corners, and a little noise so the wide sky shows no bands.
const finish = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      gl_FragColor = vec4(texture2D(tDiffuse, vUv).rgb, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor.rgb *= 1. - .12 * smoothstep(.45, 1.05, length((vUv - .5) * vec2(1.15, 1.25)));
      gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) * .008;
    }`,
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
  await Promise.all([document.fonts.load(`700 100px ${FONT}`), document.fonts.load(`850 100px ${WIDE}`)])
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
  key.shadow.mapSize.setScalar(innerWidth > 760 ? 4096 : 2048)
  key.shadow.normalBias = 0.12
  Object.assign(key.shadow.camera, { left: -115, right: 115, top: 75, bottom: -60, near: 1, far: 300 })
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
    new THREE.PlaneGeometry(1, 860 / 4096),
    new THREE.MeshBasicMaterial({
      map: textTexture(['THE MARKET,', 'BUILT TO SCALE'], { size: 380, weight: 850, width: 4096, height: 860, font: WIDE }),
      transparent: true, fog: false, depthWrite: false,
    }),
  )
  scene.add(headline)
  // Drawing the small things a second time, upside down, costs more than anyone would notice.
  const drawReflection = water.onBeforeRender
  water.onBeforeRender = (...args) => {
    const shown = [headline, ...town.small].filter(mesh => mesh.visible)
    for (const mesh of shown) mesh.visible = false
    drawReflection.apply(water, args)
    for (const mesh of shown) mesh.visible = true
  }

  // Strictly linear, so heights compare honestly. The tallest building of any day is 50 units.
  const unit = 50 / Math.max(...days.flatMap(({ stocks }) => stocks.map(stock => stock.cap)))
  const built = days[days.length - 1]
  const buildings = built.stocks.map((stock, rank) => building(stock, rank, stock.cap * unit))
  scene.add(...buildings.map(({ group }) => group))

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }))
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.2, 0.7, 1)
  composer.addPass(new RenderPass(scene, camera))
  composer.addPass(bloom)
  composer.addPass(new ShaderPass(finish))

  let day = built, mood = clearness(day.change), visiting: number | null = null, hovered: number | null = null
  let yaw = 0, wantedYaw = 0, distance = 0, spread = 0, layout: Layout | undefined
  const eye = new THREE.Vector3(), look = new THREE.Vector3(), wantedEye = new THREE.Vector3(), wantedLook = new THREE.Vector3(), spot = new THREE.Vector3()
  const offset = new THREE.Vector2(), wantedOffset = new THREE.Vector2()

  function aim(time: number) {
    const angle = yaw + (calm ? 0 : Math.sin(time * 0.12) * 0.025)
    if (visiting === null) {
      // High enough to see into the streets; higher still over the phone layout's many short ones.
      const [height, tilt] = VIEW[layout!]
      wantedEye.set(Math.sin(angle) * (distance + 10), height, Math.cos(angle) * (distance + 10) - 10)
      wantedLook.set(0, height + (distance + 10) * tilt, -10)
      wantedOffset.set(0, 0)
      return
    }
    const { group: { position, scale } } = buildings[visiting], height = buildings[visiting].height * scale.y
    // Wide: from the street. Narrow: from above, because its short streets stand too close together to see between.
    const [away, up] = layout === 'wide'
      ? [Math.max(4.6 + height * 1.75, 3.4 / spread), 1.9 + height * 0.06]
      : [Math.max(13 + height * 3.3, 4 / spread), 8 + height * 1.3]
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
    town.arrange(next, plots, buildings.map(({ half }) => half), back, front)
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
    // Glow is blurry anyway, so a quarter of the resolution looks the same.
    bloom.setSize(innerWidth * ratio / 4, innerHeight * ratio / 4)
    camera.aspect = innerWidth / innerHeight
    const wanted = camera.aspect < 0.8 ? 'narrow' : 'wide'
    if (wanted !== layout) arrange(wanted)
    camera.fov = layout === 'wide' ? 38 : 58
    // Phones see only the lowest strip of sky, so pull the darker blue down behind the headline.
    skyUniforms.squeeze.value = layout === 'wide' ? 1 : 2.4
    spread = Math.tan(degToRad(camera.fov / 2)) * camera.aspect
    distance = Math.max(114, fitDistance(layouts[wanted], spread))
    fog.near = distance - 20
    fog.far = distance + 560
    const width = Math.min(120, 2 * (distance - headline.position.z) * spread * 0.92)
    headline.scale.setScalar(width)
    // A phone on its side has no room between the controls and the towers.
    headline.visible = innerHeight > 480
    // In a short window the headline would run into the controls, so it starts below them.
    const controls = document.querySelector('header .time')?.getBoundingClientRect().bottom ?? 0
    const [height, tilt] = VIEW[wanted], below = Math.atan(tilt) + Math.atan((1 - 2 * controls / innerHeight) * Math.tan(degToRad(camera.fov / 2)))
    const highest = height + (distance - headline.position.z) * Math.tan(below), tall = width * (860 / 4096)
    headline.position.y = Math.min((wanted === 'wide' ? 47 : 49.5) + tall, highest) - tall / 2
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
    water.material.uniforms.distortionScale.value = lerp(4.2, 1.5, mood)
    key.color.lerpColors(...MOODS.key, mood)
    key.intensity = lerp(1.2, 3, mood)
    rain.visible = !calm && mood < 0.95
    rain.material.opacity = (1 - mood) * 0.3
    const old = environment
    skyUniforms.mirror.value = 1
    environment = pmrem.fromScene(reflectedSky, 0, 1, 2000)
    skyUniforms.mirror.value = 0
    scene.environment = environment.texture
    scene.environmentIntensity = lerp(1.3, 0.75, mood)
    old?.dispose()
  }
  paintMood()

  const started = performance.now()
  let last = started, frame = 0, staleShadows = false
  aim(0)
  eye.copy(wantedEye)
  // Comes in over the water, low, while the towers rise.
  if (!calm) eye.add(new THREE.Vector3(-34, -8, 26))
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
    buildings.forEach(({ group: { position, scale }, height, uniforms, sign, stretch }, rank) => {
      const stock = day.stocks[rank]
      const rise = calm ? 1 : 1 - 2 ** (-10 * clamp((time - 0.2 - (50 - rank) * 0.018) / 2.2, 0, 1))
      position.y = GROUND - (1 - rise) * (height * scale.y + 5)
      const tall = stock.cap / built.stocks[rank].cap, changing = Math.abs(scale.y - tall) > 0.001
      growing ||= changing
      // Letters keep their size on the screen when the camera comes close.
      const near = clamp(camera.position.distanceTo(sign.getWorldPosition(spot)) / (distance - 12), 0.05, 1)
      stretch(changing ? damp(scale.y, tall, 3, dt) : scale.y, near * (layout === 'wide' ? 1.12 : 1.45) * (rank < 12 ? 1.25 : 1))
      // Up close the panel says the name, so the sign leaves. Short buildings keep theirs, to stand out from the others.
      sign.material.opacity = damp(sign.material.opacity, rank !== visiting || height < 6 ? 1 : 0, 6, dt)
      uniforms.lit.value = damp(uniforms.lit.value, litShare(stock.volume), 2.5, dt)
      uniforms.hover.value = damp(uniforms.hover.value, rank === hovered ? 1 : 0, 12, dt)
    })
    staleShadows ||= time < 4 || growing || mood !== wantedMood
    if (frame < 4 || (staleShadows && frame % 4 === 0)) {
      renderer.shadowMap.needsUpdate = true
      staleShadows = false
    }

    headline.material.opacity = damp(headline.material.opacity, visiting === null ? 1 - smoothstep(Math.abs(yaw), 0.12, 0.35) : 0, 6, dt)
    yaw = damp(yaw, wantedYaw, 6, dt)
    aim(time)
    const ease = 1 - Math.exp(-(time < 5 ? 1.1 : 2.6) * dt)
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
