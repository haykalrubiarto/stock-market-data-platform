import { cap, change, money, tone } from './format.ts'
import type { Stock } from './stocks.ts'

export function StockTable({ stocks, onVisit }: { stocks: Stock[]; onVisit: (symbol: string) => void }) {
  return (
    <table className="stocks">
      <thead>
        <tr><th scope="col">Stock</th><th scope="col">Price</th><th scope="col">Day</th><th scope="col">Market cap</th></tr>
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
            <td>{cap(stock.cap)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
