export type Layout = 'wide' | 'narrow'
export interface Stock {
  symbol: string
  name: string
  cap: number // dollars
  price: number
  change: number | null // percent, none on a stock's first day
  volume: number // shares
}
// What /api/year returns. Each stock has one close and one volume for every day.
export interface Year {
  source: string
  days: string[] // oldest first
  stocks: { symbol: string; name: string; shares: number; closes: number[]; volumes: number[] }[] // largest today first
}
// The city on one of those days.
export interface MarketDay {
  day: string // 2026-12-24
  source: string
  change: number | null
  stocks: Stock[]
}
// One stock on one of those days, for its chart.
export interface Price {
  day: string
  close: number
  volume: number
}
// What /api/risk returns, in dollars.
export type Level = '95' | '99'
export interface Loss {
  var: number
  es: number
}
export interface Risk extends Loss {
  parts: number[] // what each stock adds to the es
}
export interface RiskDay {
  day: string
  loss: number | null // on the next trading day, none on the last day
  historical: Record<Level, Loss>
  weighted: Record<Level, Risk>
  exact: Record<Level, Loss> | null // only for simulated prices
}
export interface RiskYear {
  symbols: string[] // the order of every "parts"
  days: RiskDay[]
}
/** Every day lists the same stocks in the same order, because a building keeps its plot. */
export function toDays({ source, days, stocks }: Year): MarketDay[] {
  const worth = (at: number) => stocks.reduce((sum, { shares, closes }) => sum + shares * closes[at], 0)
  const move = (now: number, before: number) => (now / before - 1) * 100
  return days.map((day, at) => ({
    day,
    source,
    change: at ? move(worth(at), worth(at - 1)) : null,
    stocks: stocks.map(({ symbol, name, shares, closes, volumes }) => ({
      symbol,
      name,
      cap: shares * closes[at],
      price: closes[at],
      change: at ? move(closes[at], closes[at - 1]) : null,
      volume: volumes[at],
    })),
  }))
}

/** One stock's year, oldest day first. Empty for an unknown ticker. */
export const pricesOf = (days: MarketDay[], symbol: string): Price[] => days.flatMap(({ day, stocks }) =>
  stocks.filter(stock => stock.symbol === symbol).map(({ price, volume }) => ({ day, close: price, volume })))

/** Stocks whose ticker starts with, or whose name contains, the text. Best match first. */
export function search(stocks: Stock[], text: string) {
  const wanted = text.trim().toLowerCase()
  const rank = ({ symbol }: Stock) => symbol.toLowerCase() === wanted ? 0 : symbol.toLowerCase().startsWith(wanted) ? 1 : 2
  return wanted === '' ? [] : stocks
    .filter(stock => rank(stock) < 2 || stock.name.toLowerCase().includes(wanted))
    .toSorted((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
}

export interface Plot { x: number; z: number; width: number }

/** The same date some months earlier, or that month's last day when it is shorter. */
export function monthsBefore(day: string, months: number) {
  const then = new Date(day), wanted = then.getUTCDate()
  then.setUTCMonth(then.getUTCMonth() - months)
  if (then.getUTCDate() !== wanted) then.setUTCDate(0)
  return then.toISOString().slice(0, 10)
}

// The sky: 1 is clear, 0 is a full storm, reached when the whole market falls 2.5%.
export const clearness = (change: number | null) => Math.min(1, Math.max(0, 1 + (change ?? 0) / 2.5))

// Share of windows lit: log scale from 0.5M to 400M shares.
export const litShare = (volume: number) =>
  0.06 + 0.84 * Math.min(1, Math.max(0, Math.log(volume / 0.5e6) / Math.log(400 / 0.5)))

// Each row lists stock ranks from left to right; tallest at the back, so nothing hides.
const layOut = (rows: { z: number; pitch: number; ranks: number[]; shift?: number }[]) => {
  const plots: Plot[] = []
  for (const { z, pitch, ranks, shift = 0 } of rows)
    ranks.forEach((rank, i) => {
      plots[rank] = { x: (i - (ranks.length - 1) / 2) * pitch + shift, z, width: rank < 12 ? 8.6 : rank < 24 ? 7.4 : 6.6 }
    })
  return plots
}

export const layouts: Record<Layout, Plot[]> = {
  // 12 and 13 to a street, spaced to look equal from the camera, so each building shows between the two in front.
  wide: layOut([
    { z: -32, pitch: 11, ranks: [11, 8, 4, 1, 6, 9, 7, 5, 0, 3, 2, 10] },
    { z: -17, pitch: 10, ranks: [22, 18, 14, 20, 16, 12, 13, 15, 19, 17, 21, 23, 24] },
    { z: -3, pitch: 9, ranks: [35, 33, 29, 31, 27, 25, 26, 28, 32, 30, 34, 36] },
    { z: 10, pitch: 8.15, ranks: [48, 44, 40, 46, 42, 38, 37, 41, 45, 39, 43, 47, 49] },
  ]),
  // Phones: ten short streets instead of four long ones.
  narrow: layOut(Array.from({ length: 10 }, (_, row) => ({
    z: 10 - (9 - row) * 9.5,
    pitch: 10.5,
    shift: row % 2 ? 2 : -2,
    ranks: (row % 2 ? [3, 1, 0, 2, 4] : [4, 2, 0, 1, 3]).map(i => row * 5 + i),
  }))),
}

// How far in front of z = 0 the camera must stand to see both sides of every building.
// spread: half the visible width per unit of distance.
export const fitDistance = (plots: Plot[], spread: number) =>
  Math.max(...plots.map(({ x, z, width }) => z + width / 2 + (Math.abs(x) + width / 2 + 2.5) / spread))
