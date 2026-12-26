import type { Ref } from 'react'
import { CloseButton } from './CloseButton.tsx'
import { cap, change, money, tone } from './format.ts'
import type { MarketDay, Stock } from './stocks.ts'

function compare(stock: Stock, tallest: Stock) {
  if (stock === tallest) return 'The tallest building in the city.'
  return `${tallest.name}’s tower is ${(tallest.cap / stock.cap).toFixed(1)} times taller.`
}

interface Props {
  day: MarketDay
  rank: number
  nameRef: Ref<HTMLHeadingElement>
  onClose: () => void
}

export function StockPanel({ day, rank, nameRef, onClose }: Props) {
  const { stocks, source } = day, stock = stocks[rank]
  return (
    <aside id="stock" className="panel" aria-labelledby="stock-name">
      <CloseButton label="Back to the skyline" onClick={onClose} />
      <h2 id="stock-name" tabIndex={-1} ref={nameRef}>{stock.name} ({stock.symbol})</h2>
      <p className="price">{money(stock.price)} <span className={tone(stock.change)}>{change(stock.change)}</span></p>
      {source === 'simulated' && <p className="simulated">Simulated figures, not real prices.</p>}
      <dl>
        <div><dt>Market cap</dt><dd>{cap(stock.cap)}</dd></div>
        <div><dt>Shares traded</dt><dd>{(stock.volume / 1e6).toFixed(1)}M</dd></div>
        <div>
          <dt>Size in this city</dt>
          <dd>{1 + stocks.filter(other => other.cap > stock.cap).length} of {stocks.length}</dd>
        </div>
      </dl>
      <p className="compare">{compare(stock, stocks.reduce((a, b) => a.cap > b.cap ? a : b))}</p>
    </aside>
  )
}
