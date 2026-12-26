export type Day = 'up' | 'down'
export type Layout = 'wide' | 'narrow'
export interface Stock {
  symbol: string
  name: string
  cap: number // $ billions
  price: number
  change: number // percent
  volume: number // millions of shares
}
export interface Plot { x: number; z: number; width: number }

// Simulated figures, the same as the database loader makes for Dec 24, 2026. The "down" column is an invented sell-off.
// [symbol, name, market cap $B, price $, change %, volume in millions, invented sell-off change %]
const rows: [string, string, number, number, number, number, number][] = [
  ['GOOGL', 'Alphabet', 7665.89, 755.14, -0.66, 143.9, -3.8],
  ['AAPL', 'Apple', 7165.97, 667.03, 2.7, 89.6, -3.1],
  ['NVDA', 'NVIDIA', 2991.92, 170.19, -0.83, 98.8, -6.9],
  ['MSFT', 'Microsoft', 2595.3, 289.51, -0.59, 65.1, -3.4],
  ['AMZN', 'Amazon', 1954.73, 406.48, 0.27, 21.8, -4.4],
  ['TSLA', 'Tesla', 1861.91, 707.12, 3.14, 32.6, -7.8],
  ['ANT', 'Anthropic', 1833.39, 225.72, -1.17, 111.2, -5.6],
  ['SPCX', 'Space Exploration Technologies', 1773.08, 65.07, 0.62, 204.1, -6.2],
  ['MU', 'Micron Technology', 1481.44, 462.58, 2.04, 29.3, -8.6],
  ['AVGO', 'Broadcom', 1471.07, 570.94, 0.01, 13.5, -6.5],
  ['WMT', 'Walmart', 1469.66, 327.8, -0.51, 12.6, 0.4],
  ['LLY', 'Eli Lilly', 1186.23, 539.15, -1.06, 27.4, -1.4],
  ['BRK.B', 'Berkshire Hathaway', 1142.05, 485.74, 2.4, 29.3, -0.9],
  ['V', 'Visa', 1014.43, 789.02, 0.75, 3.4, -1.8],
  ['JPM', 'JPMorgan Chase', 1000.48, 792.23, -0.39, 4.9, -3.3],
  ['META', 'Meta Platforms', 904.72, 312.63, -1.3, 15.4, -4.1],
  ['JNJ', 'Johnson & Johnson', 888.51, 463.84, -0.23, 25, 0.7],
  ['MA', 'Mastercard', 686.19, 279.71, -0.03, 11.8, -2],
  ['XOM', 'ExxonMobil', 667.37, 355.62, -1.88, 7, -1.9],
  ['PANW', 'Palo Alto Networks', 623.79, 715.34, -1.45, 3.7, -4.7],
  ['CSCO', 'Cisco Systems', 613.18, 606.33, 1.12, 13.5, -3.2],
  ['AMD', 'Advanced Micro Devices', 601.85, 478.75, -0.75, 13.5, -8.1],
  ['PLTR', 'Palantir Technologies', 601.49, 212.08, -0.25, 34.3, -9.2],
  ['ORCL', 'Oracle', 585.14, 202.36, -0.56, 18.5, -6.4],
  ['UNH', 'UnitedHealth Group', 567.05, 246.83, -0.01, 14.7, -0.8],
  ['HD', 'Home Depot', 542.38, 413.01, 2.26, 9, -1.6],
  ['PG', 'Procter & Gamble', 541.54, 306.31, 0.13, 15.8, 0.9],
  ['GE', 'GE Aerospace', 498.38, 82.64, -0.53, 74.2, -3.6],
  ['CVX', 'Chevron', 480.18, 397.31, -0.99, 8.8, -1.7],
  ['KO', 'Coca-Cola', 459.32, 443.46, -1.08, 7.5, 1.1],
  ['COST', 'Costco Wholesale', 452.86, 344.17, -0.62, 9.4, -0.6],
  ['ABBV', 'AbbVie', 447.76, 472.68, -0.03, 2.3, 0.2],
  ['BAC', 'Bank of America', 443.86, 349.84, -0.16, 12.2, -4],
  ['ANET', 'Arista Networks', 435.62, 130.21, -0.61, 14.3, -7.4],
  ['CAT', 'Caterpillar', 424.8, 411.83, -0.87, 7.5, -4.5],
  ['INTC', 'Intel', 389.63, 665.04, 0.98, 10.7, -7.1],
  ['PM', 'Philip Morris International', 380.92, 248.45, -1.39, 19.6, 0.5],
  ['RTX', 'RTX', 377.7, 102.36, -0.49, 11.5, -1.2],
  ['TXN', 'Texas Instruments', 375.1, 218.18, 0.55, 25.4, -5.2],
  ['LIN', 'Linde', 333.22, 492.14, 0.11, 4.3, -1.3],
  ['MRK', 'Merck', 332.32, 460.31, -1.7, 4.4, 0.3],
  ['AMAT', 'Applied Materials', 321.42, 146.16, -1.16, 19.9, -7.7],
  ['TMO', 'Thermo Fisher Scientific', 316.28, 204.7, -1.61, 6.8, -1.5],
  ['GS', 'Goldman Sachs', 313.51, 607.65, 0.54, 4, -4.8],
  ['IBM', 'IBM', 312.01, 432.82, 0.93, 4, -2.6],
  ['MS', 'Morgan Stanley', 292.9, 85, -0.72, 28.2, -4.3],
  ['CRWD', 'CrowdStrike', 279.23, 315.74, 0.38, 10.7, -5.9],
  ['AMGN', 'Amgen', 273.42, 97.84, 0.47, 15.9, -0.4],
  ['WFC', 'Wells Fargo', 251.11, 66.62, -2.79, 13.9, -3.9],
  ['NFLX', 'Netflix', 224.67, 183.61, 1.2, 4.7, -3.7],
]

// Heavy selling roughly triples a holiday half-day's volume.
const SELLOFF_VOLUME = 3

export const sessions: Record<Day, Stock[]> = {
  up: rows.map(([symbol, name, cap, price, change, volume]) => ({ symbol, name, cap, price, change, volume })),
  down: rows.map(([symbol, name, cap, price, , volume, drop]) => (
    { symbol, name, cap: cap * (1 + drop / 100), price: price * (1 + drop / 100), change: drop, volume: volume * SELLOFF_VOLUME })),
}

// Cap-weighted average move, the way a large-cap index would report it.
export const marketMove = (stocks: Stock[]) =>
  stocks.reduce((sum, s) => sum + s.cap * s.change, 0) / stocks.reduce((sum, s) => sum + s.cap, 0)

// World units per $B: strictly linear, so heights compare honestly.
export const UNITS_PER_BILLION = 50 / 7665.89

// Share of windows lit: log scale from 0.5M to 400M shares.
export const litShare = (volume: number) =>
  0.06 + 0.84 * Math.min(1, Math.max(0, Math.log(volume / 0.5) / Math.log(400 / 0.5)))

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
