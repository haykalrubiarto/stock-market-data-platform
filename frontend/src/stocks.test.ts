import assert from 'node:assert/strict'
import { test } from 'vitest'
import { toDays, clearness, monthsBefore, litShare, layouts, fitDistance, pricesOf, search } from './stocks.ts'
import type { Layout } from './stocks.ts'
import { year } from './fake-api.ts'
import { ROADS } from './town.ts'
import { MATERIAL_OF } from './towers.ts'

test('one plot for each of the 50 stocks', () => {
  for (const plots of Object.values(layouts)) assert.equal(plots.filter(Boolean).length, 50)
})

test('buildings never overlap', () => {
  for (const plots of Object.values(layouts)) plots.forEach((a, i) => plots.slice(i + 1).forEach(b => {
    const gap = (a.width + b.width) / 2
    assert.ok(Math.abs(a.x - b.x) > gap || Math.abs(a.z - b.z) > gap)
  }))
})

test('the sky clears and storms with the market', () => {
  assert.equal(clearness(0.24), 1)
  assert.equal(clearness(null), 1)
  assert.equal(clearness(-1.25), 0.5)
  assert.equal(clearness(-2.79), 0)
})

test('each day gets its prices, sizes and changes from the year', () => {
  const [first, second] = toDays(year)
  assert.equal(first.change, null)
  assert.equal(first.stocks[0].change, null)
  const [alpha, beta] = second.stocks
  assert.deepEqual([alpha.symbol, alpha.price, alpha.cap, alpha.volume], ['AAA', 90, 1.8e12, 60e6])
  assert.ok(Math.abs(alpha.change! + 4) < 1e-9)
  // The market is weighted by size, so the larger stock counts for more.
  assert.ok(Math.abs(second.change! - ((alpha.cap + beta.cap) / (93.75 * 20e9 + 51 * 8e9) - 1) * 100) < 1e-9)
})

test('a chart gets one stock’s price for each day', () => {
  assert.deepEqual(pricesOf(toDays(year), 'BBB').at(-1), { day: '2026-12-24', close: 50, volume: 5e6 })
  assert.deepEqual(pricesOf(toDays(year), 'AAA').map(({ close }) => close), year.stocks[0].closes)
  assert.deepEqual(pricesOf(toDays(year), 'NOPE'), [])
})

test('search puts the exact ticker first, then tickers that start with it, then names', () => {
  const stocks = [['WMT', 'Walmart'], ['V', 'Visa'], ['VZ', 'Verizon'], ['NVDA', 'NVIDIA'], ['BRK.B', 'Berkshire Hathaway']]
    .map(([symbol, name]) => ({ symbol, name, cap: 1, price: 1, change: 0, volume: 1 }))
  const found = (text: string) => search(stocks, text).map(({ symbol }) => symbol)
  assert.deepEqual(found('v'), ['V', 'VZ', 'NVDA'])
  assert.deepEqual(found(' hatha '), ['BRK.B'])
  assert.deepEqual(found('brk.'), ['BRK.B'])
  for (const text of ['', '  ', 'zzz', '%']) assert.deepEqual(found(text), [])
})

test('a range starts on the same date some months earlier', () => {
  assert.equal(monthsBefore('2026-12-24', 1), '2026-11-24')
  assert.equal(monthsBefore('2026-12-24', 12), '2025-12-24')
  assert.equal(monthsBefore('2026-01-15', 3), '2025-10-15')
  // Shorter months end earlier.
  assert.equal(monthsBefore('2026-12-31', 1), '2026-11-30')
  assert.equal(monthsBefore('2028-02-29', 12), '2027-02-28')
})

test('lit windows stay between dim and full', () => {
  for (const shares of [0, 0.5e6, 20e6, 400e6, 5e9]) assert.ok(litShare(shares) >= 0.06 && litShare(shares) <= 0.9 + 1e-9)
  assert.ok(litShare(100e6) > litShare(10e6))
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

test('buildings next to each other are made of different materials', () => {
  assert.equal(MATERIAL_OF.length, 50)
  for (const plots of Object.values(layouts)) plots.forEach((a, i) => plots.slice(i + 1).forEach((b, j) => {
    const near = Math.hypot((a.x - b.x) / 9, (a.z - b.z) / 14) < 1.35
    assert.ok(!near || MATERIAL_OF[i] !== MATERIAL_OF[i + 1 + j], `ranks ${i} and ${i + 1 + j}`)
  }))
})
