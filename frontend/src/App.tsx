import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { AccountPanel } from './AccountPanel.tsx'
import { Search } from './Search.tsx'
import { StockList } from './StockList.tsx'
import { StockPanel } from './StockPanel.tsx'
import { Tip } from './Tip.tsx'
import { useAccount } from './account.ts'
import { createCity } from './city.ts'
import type { City, Hit } from './city.ts'
import { change, date } from './format.ts'
import type { MarketDay } from './stocks.ts'
import { pathOf, symbolIn } from './url.ts'

export function App({ days }: { days: MarketDay[] }) {
  const [day, setDay] = useState(days[0])
  const [symbol, setSymbol] = useState(() => symbolIn(location.pathname))
  const [open, setOpen] = useState<'list' | 'account' | null>(null)
  const account = useAccount()
  const [hit, setHit] = useState<Hit | null>(null)
  const [noCity, setNoCity] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const city = useRef<City>(null)
  const listButton = useRef<HTMLButtonElement>(null)
  const listTitle = useRef<HTMLHeadingElement>(null)
  const accountButton = useRef<HTMLButtonElement>(null)
  const accountTitle = useRef<HTMLHeadingElement>(null)
  const stockName = useRef<HTMLHeadingElement>(null)

  // A stock without a building, or an unknown one, leaves the camera on the skyline.
  const rankOf = (wanted: string | null) => {
    const rank = days[0].stocks.findIndex(stock => stock.symbol === wanted)
    return rank < 0 ? null : rank
  }
  const visiting = rankOf(symbol)

  function show(next: string | null) {
    if (next === null && symbol === null) return
    // The panel has to be on the page before it can take focus.
    flushSync(() => {
      setSymbol(next)
      setHit(null)
      if (next !== null) setOpen(null)
    })
    city.current?.visit(rankOf(next))
    const target = next === null ? listButton : stockName
    target.current?.focus({ preventScroll: true })
  }

  function visit(next: string | null) {
    if (next !== symbol) history.pushState(null, '', pathOf(next))
    show(next)
  }

  function openList() {
    visit(null)
    flushSync(() => setOpen('list'))
    listTitle.current?.focus({ preventScroll: true })
  }

  // An open stock stays underneath, and is back when this closes.
  function openAccount() {
    flushSync(() => setOpen('account'))
    accountTitle.current?.focus({ preventScroll: true })
  }

  function closePanel() {
    setOpen(null)
    ;(open === 'list' ? listButton : accountButton).current?.focus()
  }

  function onLoggedIn() {
    if (symbol !== null) flushSync(() => setOpen(null))
    const target = symbol === null ? accountTitle : stockName
    target.current?.focus({ preventScroll: true })
  }

  function changeDay(next: MarketDay) {
    setDay(next)
    city.current?.setDay(next)
  }

  const onBack = useEffectEvent(() => show(symbolIn(location.pathname)))
  useEffect(() => {
    const onPop = () => onBack()
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [])

  const name = visiting === null ? symbol : `${days[0].stocks[visiting].name} (${symbol})`
  useEffect(() => {
    document.title = name ? `${name} | Tickertown` : 'Tickertown: the market, built to scale'
  }, [name])

  const onPick = useEffectEvent((rank: number | null) => visit(rank === null ? null : days[0].stocks[rank].symbol))
  const onReady = useEffectEvent((made: City) => {
    city.current = made
    made.setDay(day)
    if (visiting !== null) made.visit(visiting)
  })
  const onNoCity = useEffectEvent(() => {
    setNoCity(true)
    setOpen(symbol === null ? 'list' : null)
  })
  useEffect(() => {
    const stop = new AbortController()
    createCity(canvas.current!, {
      days,
      calm: matchMedia('(prefers-reduced-motion: reduce)').matches,
      signal: stop.signal,
      onPick: rank => onPick(rank),
      onHover: setHit,
    }).then(made => onReady(made)).catch(error => {
      if (stop.signal.aborted) return
      console.error(error)
      onNoCity()
    })
    return () => {
      stop.abort()
      city.current = null
    }
  }, [days])

  const onEscape = useEffectEvent(() => {
    if (open) closePanel()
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
          {days.map((option, i) => (
            <label key={option.day}>
              <input type="radio" name="day" value={option.day} checked={day === option} onChange={() => changeDay(option)} />
              <span>{i ? 'Stormy day' : 'Latest'}: {date(option.day)} <b>{change(option.change)}</b></span>
            </label>
          ))}
        </fieldset>
        <div className="tools">
          <Search onPick={visit} />
          <button className="button" ref={listButton} aria-expanded={open === 'list'} aria-controls="list" onClick={open === 'list' ? () => setOpen(null) : openList}>
            All 50 stocks
          </button>
          {account.user !== undefined && (
            <button className="button account" ref={accountButton} aria-expanded={open === 'account'} onClick={open === 'account' ? () => setOpen(null) : openAccount}>
              {account.user ? 'Watchlist' : 'Log in'}
            </button>
          )}
        </div>
      </header>

      <main className={symbol === null ? undefined : 'visiting'}>
        <h1 className="sr-only">The market, built to scale</h1>
        {!noCity && (
          <div className="intro">
            <p className="key">Height is market cap. Lit windows are trading volume. The sky is the market’s day.</p>
            <p className="hint">Pick a building to visit it, or drag to look around.</p>
          </div>
        )}
      </main>

      {symbol !== null && open !== 'account' && (
        <StockPanel key={symbol} symbol={symbol} day={day} account={account} nameRef={stockName} onClose={() => visit(null)} onLogIn={openAccount} />
      )}
      {open === 'account' && (
        <AccountPanel account={account} day={day} titleRef={accountTitle} onClose={closePanel} onVisit={visit} onLoggedIn={onLoggedIn} />
      )}
      <StockList day={day} open={open === 'list'} noCity={noCity} titleRef={listTitle} onClose={closePanel} onVisit={visit} />
      {hit && hit.rank !== visiting && <Tip stock={day.stocks[hit.rank]} x={hit.x} y={hit.y} />}
      <footer>
        {day.source === 'simulated' && <><b>Simulated prices.</b> The companies are real, but none of these figures are. </>}
        Market close, {date(day.day, { year: 'numeric' })}.
      </footer>
    </>
  )
}
