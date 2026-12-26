import type { History, Year } from './stocks.ts'

// The storm is on the second of these four days.
export const year: Year = {
  source: 'simulated',
  days: ['2026-12-14', '2026-12-15', '2026-12-23', '2026-12-24'],
  stocks: [
    { symbol: 'AAA', name: 'Alpha', shares: 20e9, closes: [93.75, 90, 98.522, 100], volumes: [30e6, 60e6, 30e6, 30e6] },
    { symbol: 'BBB', name: 'Beta', shares: 8e9, closes: [51, 50, 50.25, 50], volumes: [5e6, 9e6, 5e6, 5e6] },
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
  if (pathname === '/api/year') return Response.json(year)
  if (pathname === '/api/stocks') {
    const q = searchParams.get('q')!.toLowerCase()
    return Response.json(year.stocks.filter(({ symbol, name }) => symbol.toLowerCase().startsWith(q) || name.toLowerCase().includes(q)).map(({ symbol, name }) => ({ symbol, name })))
  }
  if (pathname === '/api/stocks/AAA/prices') return Response.json(history)
  if (pathname === '/api/stocks/BBB/prices') return Response.json({ ...history, symbol: 'BBB', name: 'Beta' })
  return Response.json({ detail: 'No such stock.' }, { status: 404 })
}
