import { useEffect, useState } from 'react'
import { App } from './App.tsx'
import { loadDays } from './api.ts'
import type { MarketDay } from './stocks.ts'

export function CityLoader() {
  const [days, setDays] = useState<MarketDay[]>()
  const [problem, setProblem] = useState<string>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const stop = new AbortController()
    loadDays(stop.signal).then(setDays, error => {
      if (stop.signal.aborted) return
      console.error(error)
      setProblem(error.cause === 404
        ? 'The database has no prices for this day yet.'
        : 'The server with the prices isn’t answering. It may still be starting, so try again in a moment.')
    })
    return () => stop.abort()
  }, [attempt])

  function retry() {
    setProblem(undefined)
    setAttempt(attempt + 1)
  }

  if (days) return <App days={days} />
  if (!problem) return <main className="notice" key="loading"><p role="status">Loading the city…</p></main>
  return (
    <main className="notice" key="problem">
      <div role="alert">
        <h1>The city can’t load</h1>
        <p>{problem}</p>
      </div>
      <button className="button" onClick={retry}>Try again</button>
    </main>
  )
}
