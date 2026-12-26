import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { StockList } from './StockList.tsx'
import { StockPanel } from './StockPanel.tsx'
import { Tip } from './Tip.tsx'
import { createCity } from './city.ts'
import type { City, Hit } from './city.ts'
import { change } from './format.ts'
import { marketMove, sessions } from './stocks.ts'
import type { Day } from './stocks.ts'

const DAYS: { value: Day; label: string }[] = [
  { value: 'up', label: 'Dec 24' },
  { value: 'down', label: 'Simulated sell-off' },
]

export function App() {
  const [day, setDay] = useState<Day>('up')
  const [visiting, setVisiting] = useState<number | null>(null)
  const [listOpen, setListOpen] = useState(false)
  const [hit, setHit] = useState<Hit | null>(null)
  const [noCity, setNoCity] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const city = useRef<City>(null)
  const listButton = useRef<HTMLButtonElement>(null)
  const listTitle = useRef<HTMLHeadingElement>(null)
  const stockName = useRef<HTMLHeadingElement>(null)

  function visit(rank: number | null) {
    if (rank === null && visiting === null) return
    // The panel has to be on the page before it can take focus.
    flushSync(() => {
      setVisiting(rank)
      setHit(null)
      if (rank !== null) setListOpen(false)
    })
    city.current?.visit(rank)
    const target = rank === null ? listButton : stockName
    target.current?.focus({ preventScroll: true })
  }

  function openList() {
    visit(null)
    flushSync(() => setListOpen(true))
    listTitle.current?.focus({ preventScroll: true })
  }

  function closeList() {
    setListOpen(false)
    listButton.current?.focus()
  }

  function changeDay(next: Day) {
    setDay(next)
    city.current?.setDay(next)
  }

  const onPick = useEffectEvent(visit)
  const onReady = useEffectEvent((made: City) => {
    city.current = made
    made.setDay(day)
    if (visiting !== null) made.visit(visiting)
  })
  useEffect(() => {
    const stop = new AbortController()
    createCity(canvas.current!, {
      calm: matchMedia('(prefers-reduced-motion: reduce)').matches,
      signal: stop.signal,
      onPick: rank => onPick(rank),
      onHover: setHit,
    }).then(made => onReady(made)).catch(error => {
      if (stop.signal.aborted) return
      console.error(error)
      setNoCity(true)
      setListOpen(true)
    })
    return () => {
      stop.abort()
      city.current = null
    }
  }, [])

  const onEscape = useEffectEvent(() => {
    if (listOpen) closeList()
    else visit(null)
  })
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onEscape() }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  return (
    <>
      <canvas id="city" ref={canvas} aria-hidden="true" />

      <header>
        <p className="wordmark">
          <svg viewBox="0 0 16 14" width="22" height="19" aria-hidden="true"><path fill="currentColor" d="M0 7h4v7H0zM6 0h4v14H6zM12 4h4v10h-4z" /></svg>
          Tickertown
        </p>
        <fieldset className="day">
          <legend className="sr-only">Market day</legend>
          {DAYS.map(({ value, label }) => (
            <label key={value}>
              <input type="radio" name="day" value={value} checked={day === value} onChange={() => changeDay(value)} />
              <span>{label} <b>{change(marketMove(sessions[value]))}</b></span>
            </label>
          ))}
        </fieldset>
        <button className="button" ref={listButton} aria-expanded={listOpen} aria-controls="list" onClick={listOpen ? () => setListOpen(false) : openList}>
          All 50 stocks
        </button>
      </header>

      <main className={visiting === null ? undefined : 'visiting'}>
        <h1 className="sr-only">The market, built to scale</h1>
        {!noCity && (
          <div className="intro">
            <p className="key">Height is market cap. Lit windows are trading volume. The sky is the market’s day.</p>
            <p className="hint">Pick a building to visit it, or drag to look around.</p>
          </div>
        )}
      </main>

      {visiting !== null && <StockPanel day={day} rank={visiting} nameRef={stockName} onClose={() => visit(null)} />}
      <StockList day={day} open={listOpen} noCity={noCity} titleRef={listTitle} onClose={closeList} onVisit={visit} />
      {hit && hit.rank !== visiting && <Tip stock={sessions[day][hit.rank]} x={hit.x} y={hit.y} />}
      <footer>
        {day === 'up'
          ? 'Simulated prices for Dec 24, 2026. None of these figures are real.'
          : 'This sell-off is invented for the prototype. None of its figures are real.'}
      </footer>
    </>
  )
}
