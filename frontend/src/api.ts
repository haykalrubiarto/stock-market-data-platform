import type { MarketDay } from './stocks.ts'

// shortcut: one stormy day picked by hand from the simulated year, until the date slider replaces the switch.
const STORM = '2026-12-15'

async function fetchDay(query: string, signal: AbortSignal): Promise<MarketDay> {
  const response = await fetch(`/api/city${query}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) })
  if (!response.ok) throw new Error(`/api/city${query} answered ${response.status}`, { cause: response.status })
  return response.json()
}

/** The latest day, then a stormy one. */
export async function loadDays(signal: AbortSignal): Promise<MarketDay[]> {
  const [latest, storm] = await Promise.all([fetchDay('', signal), fetchDay(`?day=${STORM}`, signal)])
  // A building keeps its plot when the day changes, so both days need the same order.
  const stocks = latest.stocks.map(({ symbol }) => {
    const stock = storm.stocks.find(other => other.symbol === symbol)
    if (!stock) throw new Error(`${symbol} has no price on ${storm.day}`)
    return stock
  })
  return [latest, { ...storm, stocks }]
}
