import test from 'node:test'
import assert from 'node:assert/strict'
import { sessions, marketMove, litShare, layouts, fitDistance } from './stocks.ts'
import type { Layout } from './stocks.ts'
import { ROADS } from './town.ts'

test('50 distinct stocks, largest first, one plot each', () => {
  assert.equal(new Set(sessions.up.map(s => s.symbol)).size, 50)
  sessions.up.forEach((s, i, all) => assert.ok(!i || all[i - 1].cap >= s.cap, s.symbol))
  for (const plots of Object.values(layouts)) assert.equal(plots.filter(Boolean).length, 50)
})

test('buildings never overlap', () => {
  for (const plots of Object.values(layouts)) plots.forEach((a, i) => plots.slice(i + 1).forEach(b => {
    const gap = (a.width + b.width) / 2
    assert.ok(Math.abs(a.x - b.x) > gap || Math.abs(a.z - b.z) > gap)
  }))
})

test('the up day is up, the sell-off is down and stays consistent', () => {
  assert.ok(marketMove(sessions.up) > 0)
  assert.ok(marketMove(sessions.down) < -2)
  sessions.down.forEach((s, i) => {
    const up = sessions.up[i]
    assert.ok(Math.abs(s.price / up.price - s.cap / up.cap) < 1e-9)
  })
})

test('lit windows stay between dim and full', () => {
  for (const s of [...sessions.up, ...sessions.down]) {
    assert.ok(litShare(s.volume) >= 0.06 && litShare(s.volume) <= 0.9)
  }
})

test('every building fits inside the opening view at any window shape', () => {
  for (const plots of Object.values(layouts)) for (const spread of [0.15, 0.3, 0.55, 0.8]) {
    const camera = fitDistance(plots, spread)
    for (const { x, z, width } of plots) assert.ok(Math.abs(x) + width / 2 < (camera - z - width / 2) * spread)
  }
})

test('no road runs through a building', () => {
  for (const name of Object.keys(layouts) as Layout[]) for (const { axis, at, width, from = -Infinity, to = Infinity } of ROADS[name]) {
    for (const { x, z, width: size } of layouts[name]) {
      const [along, across] = axis === 'x' ? [x, z] : [z, x]
      const passes = along + size / 2 > from && along - size / 2 < to
      assert.ok(!passes || Math.abs(across - at) > (width + size) / 2, `${name} road at ${at}`)
    }
  }
})
