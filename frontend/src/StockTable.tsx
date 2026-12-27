import type { ReactNode } from 'react'
import { cap, change, money, tone } from './format.ts'
import type { Stock } from './stocks.ts'

/** The last column is the market cap, unless `held` gives something else to put there. */
export function StockTable({ stocks, onVisit, held }: { stocks: Stock[]; onVisit: (symbol: string) => void; held?: (symbol: string) => ReactNode }) {
  return (
    <table className="stocks">
      <thead>
        <tr><th scope="col">Stock</th><th scope="col">Price</th><th scope="col">Day</th><th scope="col">{held ? 'You hold ($)' : 'Market cap'}</th></tr>
      </thead>
      <tbody>
        {stocks.toSorted((a, b) => b.cap - a.cap).map(stock => (
          <tr key={stock.symbol}>
            <td>
              <button title={stock.name} aria-label={`${stock.symbol}, ${stock.name}`} onClick={() => onVisit(stock.symbol)}>
                {stock.symbol}
              </button>
            </td>
            <td>{money(stock.price)}</td>
            <td className={tone(stock.change)}>{change(stock.change)}</td>
            <td>{held ? held(stock.symbol) : cap(stock.cap)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
