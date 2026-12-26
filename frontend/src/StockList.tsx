import type { Ref } from 'react'
import { CloseButton } from './CloseButton.tsx'
import { cap, change, money, tone } from './format.ts'
import { sessions } from './stocks.ts'
import type { Day } from './stocks.ts'

interface Props {
  day: Day
  open: boolean
  noCity: boolean
  titleRef: Ref<HTMLHeadingElement>
  onClose: () => void
  onVisit: (rank: number) => void
}

export function StockList({ day, open, noCity, titleRef, onClose, onVisit }: Props) {
  const stocks = sessions[day]
  return (
    <aside id="list" className="panel" aria-labelledby="list-title" hidden={!open}>
      <CloseButton label="Close the list" onClick={onClose} />
      <h2 id="list-title" tabIndex={-1} ref={titleRef}>All 50 stocks</h2>
      {noCity && <p id="no-webgl">Your browser can’t draw the 3D city, so here is everything in it.</p>}
      <table>
        <thead>
          <tr><th scope="col">Stock</th><th scope="col">Price</th><th scope="col">Day</th><th scope="col">Market cap</th></tr>
        </thead>
        <tbody>
          {stocks.toSorted((a, b) => b.cap - a.cap).map(stock => (
            <tr key={stock.symbol}>
              <td>
                <button title={stock.name} aria-label={`${stock.symbol}, ${stock.name}`} onClick={() => onVisit(stocks.indexOf(stock))}>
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
    </aside>
  )
}
