import { useEffect, useState } from 'react'
import type { MarketDay } from './stocks.ts'

// shortcut: one stormy day picked by hand from the simulated year, until the date slider replaces the switch.
const STORM = '2026-12-15'

async function getJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) })
  if (!response.ok) throw new Error(`${path} answered ${response.status}`, { cause: response.status })
  return response.json()
}

/** The latest day, then a stormy one. */
export async function loadDays(signal: AbortSignal): Promise<MarketDay[]> {
  const [latest, storm] = await Promise.all([
    getJson<MarketDay>('/api/city', signal),
    getJson<MarketDay>(`/api/city?day=${STORM}`, signal),
  ])
  // A building keeps its plot when the day changes, so both days need the same order.
  const stocks = latest.stocks.map(({ symbol }) => {
    const stock = storm.stocks.find(other => other.symbol === symbol)
    if (!stock) throw new Error(`${symbol} has no price on ${storm.day}`)
    return stock
  })
  return [latest, { ...storm, stocks }]
}

/** The API's answer for a path. No data and no error means it is still loading; a null path asks for nothing. */
export function useApi<T>(path: string | null) {
  const [answer, setAnswer] = useState<{ path: string; data?: T; error?: Error }>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (path === null) return
    const stop = new AbortController()
    getJson<T>(path, stop.signal).then(data => setAnswer({ path, data }), error => {
      if (stop.signal.aborted) return
      console.error(error)
      setAnswer({ path, error })
    })
    return () => stop.abort()
  }, [path, attempt])

  // An answer to an earlier path is out of date.
  const { data, error } = answer?.path === path ? answer : {}
  return { data, error, retry: () => { setAnswer(undefined); setAttempt(attempt + 1) } }
}
