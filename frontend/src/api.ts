import { useEffect, useState } from 'react'
import { toDays } from './stocks.ts'
import type { Year } from './stocks.ts'

async function getJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) })
  if (!response.ok) throw new Error(`${path} answered ${response.status}`, { cause: response.status })
  return response.json()
}

/** Every trading day of the last year, oldest first. */
export const loadDays = async (signal: AbortSignal) => toDays(await getJson<Year>('/api/year', signal))

/** The API's answer for a path, which has to stay the same. No data and no error means it is still loading. */
export function useApi<T>(path: string) {
  const [answer, setAnswer] = useState<{ data?: T; error?: Error }>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const stop = new AbortController()
    getJson<T>(path, stop.signal).then(data => setAnswer({ data }), error => {
      if (stop.signal.aborted) return
      console.error(error)
      setAnswer({ error })
    })
    return () => stop.abort()
  }, [path, attempt])

  return { ...answer, retry: () => { setAnswer(undefined); setAttempt(attempt + 1) } }
}
