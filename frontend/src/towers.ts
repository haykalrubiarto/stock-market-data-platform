// The buildings: their shapes and their facades. Everything a shape has stays inside its height, so heights compare honestly.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// One window with its share of the wall around it.
const BAY = 0.24, FLOOR = 0.34

/* ---------- shapes ---------- */

type Plan = [x: number, z: number][] // corners, in half-widths, turning from +x to +z
const { lerp } = THREE.MathUtils

const slab = (w = 1, d = 1, cut = 0, x = 0, z = 0): Plan =>
  ([[w, -d + cut], [w, d - cut], [w - cut, d], [cut - w, d], [-w, d - cut], [-w, cut - d], [cut - w, -d], [w - cut, -d]] as Plan).map(([a, b]) => [a + x, b + z])
const round = (n: number, power = 2, d = 1): Plan => Array.from({ length: n }, (_, i) => {
  const a = -Math.PI / 2 + (i / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a)
  const r = (Math.abs(c) ** power + Math.abs(s) ** power) ** (-1 / power)
  return [c * r, s * r * d]
})
const turn = (plan: Plan, angle: number): Plan => plan.map(([x, z]) => [x * Math.cos(angle) - z * Math.sin(angle), x * Math.sin(angle) + z * Math.cos(angle)])
const size = (plan: Plan, k: number): Plan => plan.map(([x, z]) => [x * k, z * k])

interface Part { from: number; to: number; plan: (t: number) => Plan; steps?: number; slope?: number }
const block = (from: number, to: number, plan: Plan, slope = 0): Part => ({ from, to, plan: () => plan, slope })

function build({ from, to, plan, steps = 1, slope = 0 }: Part, h: number, r: number) {
  const at: number[] = [], uv: number[] = [], index: number[] = []
  const low = from * h, high = to * h, rings = Array.from({ length: steps + 1 }, (_, i) => plan(i / steps))
  // A sloping roof falls away to the left.
  const top = (x: number, y: number) => y === high ? y - slope * h * (1 - x) / 2 : y
  let wall = 0
  rings[0].forEach((_, i) => {
    const next = (i + 1) % rings[0].length, first = at.length / 3
    if (Math.max(...rings.map(ring => Math.hypot(ring[next][0] - ring[i][0], ring[next][1] - ring[i][1]))) < 0.01) return
    wall += 420 * BAY // Bays are counted from the middle of each wall.
    rings.forEach((ring, level) => {
      const y = lerp(low, high, level / steps)
      const long = Math.hypot(ring[next][0] - ring[i][0], ring[next][1] - ring[i][1]) * r
      for (const [corner, u] of [[ring[i], wall - long / 2], [ring[next], wall + long / 2]] as const) {
        const up = top(corner[0], y)
        at.push(corner[0] * r, up, corner[1] * r)
        uv.push(u, up)
      }
      const v = first + level * 2
      if (level < steps) index.push(v, v + 2, v + 1, v + 1, v + 2, v + 3)
    })
  })
  // The roof sits a little below the wall's edge. v = -100 tells the shader there are no windows.
  const last = rings[steps], centre = at.length / 3, sunk = Math.min(0.07, (high - low) / 4)
  for (const [x, z] of [[0, 0] as const, ...last, last[0]]) {
    at.push((x || last.reduce((sum, p) => sum + p[0], 0) / last.length) * r, top(x, high) - sunk, (z || last.reduce((sum, p) => sum + p[1], 0) / last.length) * r)
    uv.push(0, -100)
  }
  for (let i = 0; i < last.length; i++) index.push(centre, centre + i + 2, centre + i + 1)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

const TALL: (() => Part[])[] = [
  // A square that turns as it climbs
  () => [{ from: 0, to: 1, steps: 40, plan: t => turn(size(slab(1, 1, 0.22), 0.94 - 0.3 * t), t * 1.35) }],
  // Eight long triangles: square at the street, square again at the top, turned by 45 degrees
  () => [block(0, 0.05, slab(0.98, 0.98)), { from: 0.05, to: 0.97, steps: 24, plan: t => slab(0.94, 0.94, 0.001 + t * 0.93) }, block(0.97, 1, turn(slab(0.42, 0.42), Math.PI / 4))],
  // Bundled tubes that stop at different heights
  () => [block(0, 0.5, slab(0.95, 0.95)), block(0, 0.68, slab(0.95, 0.32)), block(0, 0.84, slab(0.32, 0.95)), block(0, 1, slab(0.32, 0.63, 0, 0, -0.32))],
  // A shaft with a sloping crown
  () => [block(0, 1, slab(0.88, 0.88, 0.12), 0.14)],
  // Two blades, one standing taller
  () => [block(0, 0.86, slab(0.94, 0.4, 0.06, 0, 0.42)), block(0, 1, slab(0.94, 0.4, 0.06, 0, -0.42)), block(0, 0.8, slab(0.8, 0.3))],
  // A smooth lens
  () => [{ from: 0, to: 1, steps: 20, plan: t => size(round(40, 2.6, 0.74), 0.84 + 0.18 * Math.sin(Math.PI * (0.1 + t * 0.72))) }],
  // A needle that narrows all the way
  () => [{ from: 0, to: 1, steps: 10, plan: t => slab(0.96 - 0.56 * t, 0.96 - 0.56 * t, 0.1) }],
  // A drum with a terrace
  () => [block(0, 0.78, round(36)), block(0.78, 1, size(round(36), 0.72))],
]
// Too short for a tower: wide blocks on a base, as on any downtown street.
const LOW: (() => Part[])[] = [
  () => [block(0, 0.3, slab(1.12, 1.12)), block(0.3, 1, slab(0.8, 0.86))],
  () => [block(0, 0.92, slab(1, 0.5, 0, 0, -0.45)), block(0, 0.6, slab(0.45, 1, 0, -0.55)), block(0.92, 1, slab(0.5, 0.25, 0, 0, -0.45))],
  () => [block(0, 0.7, round(32, 5)), block(0.7, 1, size(round(32, 5), 0.74))],
  () => [block(0, 1, slab(0.62, 1, 0, 0.34)), block(0, 0.5, slab(0.62, 1, 0, -0.4))],
  () => [block(0, 0.24, slab(1.08, 1.08)), block(0.24, 0.94, slab(0.92, 0.6, 0.12)), block(0.94, 1, slab(0.4, 0.3))],
  () => [block(0, 0.9, size(round(32), 0.98)), block(0.9, 1, size(round(24), 0.5))],
]
// Neighbouring giants get different silhouettes.
const TOP = [0, 1, 2, 3, 5, 4, 6, 7, 3, 1, 5, 2]

/** Half as wide as it looks right for that height: slender when tall, still a building when short. */
export const halfWidth = (height: number) => Math.min(8.2, 2.7 + 0.95 * Math.sqrt(height)) / 2

export function towerShape(rank: number, height: number) {
  const parts = height > 6.5 ? TALL[TOP[rank % TOP.length]]() : LOW[(rank * 5 + 2) % LOW.length]()
  return mergeGeometries(parts.map(part => build(part, height, halfWidth(height))))
}

/* ---------- facades ---------- */

// What towers are really built of, told apart by light and dark, so the only bright colour is a lit window.
// pier: how much of each bay is wall. slab: how much of each floor.
const MATERIALS = [
  { wall: '#66808f', glass: '#7fa6ba', pier: 0.14, slab: 0.24 }, // blue-grey glass
  { wall: '#bcc5cf', glass: '#7893a1', pier: 0.24, slab: 0.32 }, // pale granite
  { wall: '#475059', glass: '#687d8b', pier: 0.18, slab: 0.26 }, // black steel
  { wall: '#91a1ad', glass: '#83a3b4', pier: 0.18, slab: 0.3 }, // aluminium
  { wall: '#3a5e79', glass: '#6192b1', pier: 0.14, slab: 0.24 }, // dark blue glass
  { wall: '#8b8a87', glass: '#6f838f', pier: 0.26, slab: 0.32 }, // concrete
]
/** The material of each rank's building. Neighbours differ in both layouts, which a test checks. */
export const MATERIAL_OF = [...'01235435125041020433312015425504112233044055331140'].map(Number)

export function facade(rank: number, height: number) {
  const { wall, glass, pier, slab } = MATERIALS[MATERIAL_OF[rank]]
  const uniforms = {
    lit: { value: 0 }, tall: { value: 1 }, hover: { value: 0 }, seed: { value: rank * 3 + 1 },
    bays: { value: new THREE.Vector2(pier, slab) }, glassColor: { value: new THREE.Color(glass) },
    // Small buildings get fewer, larger windows: at their size on the screen the usual ones run together.
    panes: { value: height < 6.5 ? new THREE.Vector3(1.75, 1, 0.9) : height < 16 ? new THREE.Vector3(1.5, 1, 0.65) : new THREE.Vector3(1.5, 2, 0.5) },
  }
  const material = new THREE.MeshStandardMaterial({ color: wall, roughness: 0.82 })
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWall; // along the wall, up\nvarying float vHigh;\nuniform float tall;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        // A taller building gets more floors, not taller ones.
        vWall = vec2(uv.x, uv.y < 0. ? uv.y : uv.y * tall);
        vHigh = position.y * tall;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vWall;
        varying float vHigh;
        uniform float lit, hover, seed;
        uniform vec2 bays;
        uniform vec3 panes; // how much larger than usual, how many share one room, how much of a lit one glows
        uniform vec3 glassColor;
        float hash2(vec2 p) { p = fract(p * vec2(123.34, 456.21) + seed * .0137); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        // A stripe that fades to its average once it is thinner than a pixel, so facades don't shimmer.
        float stripe(float at, float share, float px) {
          float edge = min(px, .5);
          return mix(1. - smoothstep(share - edge, share + edge, at), share, clamp(px * 1.5 - .35, 0., 1.));
        }
        // What is behind a lit window: a room with a floor, a ceiling, side walls and a back wall.
        vec3 room(vec2 at, vec3 ray, float id) {
          vec3 size = vec3(${(BAY * 3).toFixed(2)}, ${FLOOR.toFixed(2)}, .75), p = vec3(at * size.xy, 0.);
          vec3 t = vec3(((ray.x > 0. ? size.x : 0.) - p.x) / ray.x, ((ray.y > 0. ? size.y : 0.) - p.y) / ray.y, size.z / ray.z);
          float near = min(t.x, min(t.y, t.z));
          vec3 hit = p + ray * near;
          float deep = 1. - .55 * hit.z / size.z;
          if (near == t.y) return ray.y > 0. ? vec3(1.) * (.75 + 1.6 * step(.62, fract(hit.x * 5.)) * step(.3, fract(hit.z * 4.))) * deep : vec3(.42, .32, .24) * deep;
          float desk = step(hit.y, size.y * (.3 + .25 * hash2(vec2(id, floor(hit.x * 9.)))));
          if (near == t.z) return mix(vec3(.95, .8, .62), vec3(.3, .25, .22), desk) * (.55 + .35 * hash2(vec2(id, 3.)));
          return vec3(.8, .68, .54) * deep;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 grid = vWall / vec2(${BAY}, ${FLOOR}) / panes.x, px = fwidth(grid);
        float isWall = step(-50., vWall.y), blur = clamp(max(px.x, px.y) * 1.3 - .4, 0., 1.);
        float slab = stripe(fract(grid.y), bays.y, px.y);
        float pane = (1. - slab) * (1. - stripe(fract(grid.x), bays.x, px.x)) * isWall;
        vec2 space = vec2(grid.x / panes.y, grid.y);
        vec2 office = floor(space);
        float on = step(hash2(office), lit), warm = hash2(office + 31.);
        on = mix(on, lit, clamp(max(px.x / panes.y, px.y) * 1.8 - .7, 0., 1.));
        // The rest of a lit window stays glass, so a busy tower keeps its own colour.
        on *= stripe(fract(grid.y), mix(bays.y, 1., panes.z), px.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, glassColor * (1. - .8 * on), pane);
        // Streets are darker than rooftops.
        diffuseColor.rgb *= mix(.7, 1., smoothstep(0., 2.6, vHigh));
        diffuseColor.rgb *= mix(1., .9 + .15 * hash2(vec2(3.)), 1. - isWall);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .08, pane * (1. - on));')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = pane * .92 * (1. - on);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 across = dFdx(vViewPosition) * -1., down = dFdy(vViewPosition) * -1.;
        vec2 dx = dFdx(vWall), dy = dFdy(vWall);
        vec3 along = across * dy.y - down * dx.y;
        along = length(along) > 0. ? normalize(along) * sign(dx.x * dy.y - dx.y * dy.x) : vec3(1., 0., 0.);
        vec3 up = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz);
        // No two panes are set at quite the same angle, which breaks reflections up.
        vec2 tilt = (vec2(hash2(floor(grid)), hash2(floor(grid) + 7.)) - .5) * .006 * pane * (1. - blur * .6);
        normal = normalize(normal + along * tilt.x + up * tilt.y);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 look = normalize(-vViewPosition), ray = vec3(dot(look, along), dot(look, up), max(.02, -dot(look, normal)));
        vec3 inside = mix(room(fract(space), ray + vec3(1e-4), office.x + office.y * 7.), vec3(.8, .66, .5), clamp(blur * 2., 0., 1.));
        totalEmissiveRadiance += pane * on * .9 * (.75 + .5 * warm) * mix(vec3(.8), inside, .45) * mix(vec3(1., .54, .14), vec3(1., .65, .25), hash2(office + 5.));
        totalEmissiveRadiance += hover * (.1 + .3 * (1. - pane) * isWall) * vec3(1., .8, .58);`)
  }
  return { material, uniforms }
}
