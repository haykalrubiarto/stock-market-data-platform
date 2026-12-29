import { Suspense, lazy, useMemo } from 'react'
import type { Ref } from 'react'
import { CloseButton } from './CloseButton.tsx'
import { WatchButton } from './WatchButton.tsx'
import type { Account } from './account.ts'
import { cap, change, millions, money, tone } from './format.ts'
import { pricesOf } from './stocks.ts'
import type { MarketDay, Stock } from './stocks.ts'

const ChartMissing = () => <p role="alert">The chart can’t load. Reload the page to try again.</p>
// Only a stock's page needs the chart code. Without the catch, a failed download would take the whole page down.
const PriceChart = lazy(() => import('./PriceChart.tsx').then(({ PriceChart }) => ({ default: PriceChart }), error => {
  console.error(error)
  return { default: ChartMissing }
}))

function compare(stock: Stock, tallest: Stock) {
  if (stock === tallest) return 'The tallest building in the city.'
  return `${tallest.name}’s tower is ${(tallest.cap / stock.cap).toFixed(1)} times taller.`
}

interface Props {
  symbol: string
  days: MarketDay[]
  day: MarketDay
  account: Account
  nameRef: Ref<HTMLHeadingElement>
  onClose: () => void
  onLogIn: () => void
}

export function StockPanel({ symbol, days, day, account, nameRef, onClose, onLogIn }: Props) {
  const { stocks, source } = day, stock = stocks.find(other => other.symbol === symbol)
  const prices = useMemo(() => pricesOf(days, symbol), [days, symbol])
  return (
    <aside id="stock" className="panel" aria-labelledby="stock-name">
      <CloseButton label="Back to the skyline" onClick={onClose} />
      <h2 id="stock-name" tabIndex={-1} ref={nameRef}>{stock ? `${stock.name} (${symbol})` : `No stock called “${symbol}”`}</h2>
      {!stock ? <p className="compare" role="alert">Check the ticker, or search for the company by name.</p> : (
        <>
          <p className="price">{money(stock.price)} <span className={tone(stock.change)}>{change(stock.change)}</span></p>
          {source === 'simulated' && <p className="simulated">Simulated figures, not real prices.</p>}
          <WatchButton symbol={symbol} account={account} onLogIn={onLogIn} />
          <div className="chart-area">
            <Suspense fallback={<p role="status">Loading the chart…</p>}><PriceChart prices={prices} selected={day.day} /></Suspense>
            <p className="credit">
              TradingView Lightweight Charts™ Copyright (c) 2025 TradingView, Inc. <a href="https://www.tradingview.com/">https://www.tradingview.com/</a>
            </p>
          </div>
          <dl>
            <div><dt>Market cap</dt><dd>{cap(stock.cap)}</dd></div>
            <div><dt>Shares traded</dt><dd>{millions(stock.volume)}</dd></div>
            <div>
              <dt>Size in this city</dt>
              <dd>{1 + stocks.filter(other => other.cap > stock.cap).length} of {stocks.length}</dd>
            </div>
          </dl>
          <p className="compare">{compare(stock, stocks.reduce((a, b) => a.cap > b.cap ? a : b))}</p>
        </>
      )}
    </aside>
  )
}
