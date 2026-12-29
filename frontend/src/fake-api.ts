import type { RiskYear, Year } from './stocks.ts'

// The storm is on the second of these four days.
export const year: Year = {
  source: 'simulated',
  days: ['2026-12-14', '2026-12-15', '2026-12-23', '2026-12-24'],
  stocks: [
    { symbol: 'AAA', name: 'Alpha', shares: 20e9, closes: [93.75, 90, 98.522, 100], volumes: [30e6, 60e6, 30e6, 30e6] },
    { symbol: 'BBB', name: 'Beta', shares: 8e9, closes: [51, 50, 50.25, 50], volumes: [5e6, 9e6, 5e6, 5e6] },
  ],
}
// A year with a price on every day, up to Dec 24.
export const longYear: Year = {
  ...year,
  days: Array.from({ length: 358 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)),
  stocks: year.stocks.map(stock => ({ ...stock, closes: Array.from({ length: 358 }, (_, i) => 50 + i), volumes: Array.from({ length: 358 }, (_, i) => (i + 1) * 1e6) })),
}

const loss = (at95: number) => ({ 95: { var: at95, es: at95 * 1.25 }, 99: { var: at95 * 1.5, es: at95 * 2 } })
const estimate = (at95: number) => ({ 95: { ...loss(at95)[95], parts: [at95, at95 / 4] }, 99: { ...loss(at95)[99], parts: [at95, at95] } })
// The first day of the year has too little history. The loss after the 23rd passes the weighted 95% VaR, but not the 99%.
export const risk: RiskYear = {
  symbols: ['AAA', 'BBB'],
  days: [
    { day: '2026-12-15', loss: -30, historical: loss(24), weighted: estimate(16), exact: loss(20) },
    { day: '2026-12-23', loss: 25, historical: loss(24), weighted: estimate(18), exact: loss(20) },
    { day: '2026-12-24', loss: null, historical: loss(24), weighted: estimate(22), exact: loss(20) },
  ],
}

/** Answers every address the page asks for, the way the real API does. */
export async function answer(url: string) {
  const { pathname } = new URL(url, 'http://localhost')
  if (pathname === '/api/me') return Response.json(null)
  if (pathname === '/api/year') return Response.json(year)
  if (pathname === '/api/risk') return Response.json(risk)
  return Response.json({ detail: 'Not Found' }, { status: 404 })
}
