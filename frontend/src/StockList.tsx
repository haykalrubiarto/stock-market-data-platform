import type { Ref } from 'react'
import { CloseButton } from './CloseButton.tsx'
import { StockTable } from './StockTable.tsx'
import type { MarketDay } from './stocks.ts'

interface Props {
  day: MarketDay
  open: boolean
  noCity: boolean
  titleRef: Ref<HTMLHeadingElement>
  onClose: () => void
  onVisit: (symbol: string) => void
}

export function StockList({ day, open, noCity, titleRef, onClose, onVisit }: Props) {
  const { stocks, source } = day
  return (
    <aside id="list" className="panel" aria-labelledby="list-title" hidden={!open}>
      <CloseButton label="Close the list" onClick={onClose} />
      <h2 id="list-title" tabIndex={-1} ref={titleRef}>All {stocks.length} stocks</h2>
      {source === 'simulated' && <p className="simulated">Simulated figures, not real prices.</p>}
      {noCity && <p id="no-webgl">The 3D city can’t load, so here is everything in it. Reloading the page may help.</p>}
      <StockTable stocks={stocks} onVisit={onVisit} />
    </aside>
  )
}
