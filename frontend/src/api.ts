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
