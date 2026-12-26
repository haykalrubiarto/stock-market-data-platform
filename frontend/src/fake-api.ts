import type { History, MarketDay } from './stocks.ts'

export const latest: MarketDay = {
  day: '2026-12-24', source: 'simulated', change: 0.24,
  stocks: [
    { symbol: 'AAA', name: 'Alpha', price: 100, change: 1.5, cap: 2e12, volume: 30e6 },
    { symbol: 'BBB', name: 'Beta', price: 50, change: -0.5, cap: 4e11, volume: 5e6 },
  ],
}
// Beta is the larger one on this day, so the API lists it first.
export const storm: MarketDay = {
  day: '2026-12-15', source: 'simulated', change: -2.79,
  stocks: [
    { symbol: 'BBB', name: 'Beta', price: 60, change: -2, cap: 2.1e12, volume: 9e6 },
    { symbol: 'AAA', name: 'Alpha', price: 90, change: -4, cap: 1.8e12, volume: 60e6 },
  ],
}
// One price a day for all of 2026, up to Dec 24.
export const history: History = {
  symbol: 'AAA', name: 'Alpha', source: 'simulated',
  prices: Array.from({ length: 358 }, (_, i) => ({ day: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), close: 50 + i, volume: (i + 1) * 1e6 })),
}

/** Answers every address the page asks for, the way the real API does. */
export async function answer(url: string) {
  const { pathname, searchParams } = new URL(url, 'http://localhost')
  if (pathname === '/api/me') return Response.json(null)
  if (pathname === '/api/city') return Response.json(searchParams.has('day') ? storm : latest)
  if (pathname === '/api/stocks') {
    const q = searchParams.get('q')!.toLowerCase()
    return Response.json(latest.stocks.filter(({ symbol, name }) => symbol.toLowerCase().startsWith(q) || name.toLowerCase().includes(q)).map(({ symbol, name }) => ({ symbol, name })))
  }
  if (pathname === '/api/stocks/AAA/prices') return Response.json(history)
  if (pathname === '/api/stocks/BBB/prices') return Response.json({ ...history, symbol: 'BBB', name: 'Beta' })
  return Response.json({ detail: 'No such stock.' }, { status: 404 })
}
