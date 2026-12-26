import { Suspense, lazy } from 'react'
import type { Ref } from 'react'
import { CloseButton } from './CloseButton.tsx'
import { WatchButton } from './WatchButton.tsx'
import type { Account } from './account.ts'
import { useApi } from './api.ts'
import { cap, change, millions, money, tone } from './format.ts'
import type { History, MarketDay, Stock } from './stocks.ts'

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
  day: MarketDay
  account: Account
  nameRef: Ref<HTMLHeadingElement>
  onClose: () => void
  onLogIn: () => void
}

export function StockPanel({ symbol, day, account, nameRef, onClose, onLogIn }: Props) {
  const { stocks, source } = day, stock = stocks.find(other => other.symbol === symbol)
  const { data: history, error, retry } = useApi<History>(`/api/stocks/${encodeURIComponent(symbol)}/prices`)
  const unknown = error?.cause === 404
  const name = (stock ?? history)?.name
  return (
    <aside id="stock" className="panel" aria-labelledby="stock-name">
      <CloseButton label="Back to the skyline" onClick={onClose} />
      <h2 id="stock-name" tabIndex={-1} ref={nameRef}>{unknown ? `No stock called “${symbol}”` : name ? `${name} (${symbol})` : symbol}</h2>
      {stock && <p className="price">{money(stock.price)} <span className={tone(stock.change)}>{change(stock.change)}</span></p>}
      {!unknown && source === 'simulated' && <p className="simulated">Simulated figures, not real prices.</p>}
      {name && <WatchButton symbol={symbol} account={account} onLogIn={onLogIn} />}
      {unknown
        ? <p className="compare" role="alert">Check the ticker, or search for the company by name.</p>
        : (
          <div className="chart-area">
            {!history && !error && <p role="status">Loading the chart…</p>}
            {error && (
              <>
                <p role="alert">The chart can’t load. The server with the prices isn’t answering.</p>
                <button className="retry" onClick={retry}>Try again</button>
              </>
            )}
            {history && (history.prices.length ? <Suspense fallback={<p role="status">Loading the chart…</p>}><PriceChart prices={history.prices} selected={day.day} /></Suspense> : <p>There are no prices for this stock yet.</p>)}
            {!!history?.prices.length && (
              <p className="credit">
                TradingView Lightweight Charts™ Copyright (c) 2025 TradingView, Inc. <a href="https://www.tradingview.com/">https://www.tradingview.com/</a>
              </p>
            )}
          </div>
        )}
      {stock && (
        <>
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
