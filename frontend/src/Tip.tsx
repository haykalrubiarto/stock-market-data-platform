import { useLayoutEffect, useRef } from 'react'
import { change, money } from './format.ts'
import type { Stock } from './stocks.ts'

export function Tip({ stock, x, y }: { stock: Stock; x: number; y: number }) {
  const box = useRef<HTMLDivElement>(null)
  // Placed after measuring, so it never runs off the right edge.
  useLayoutEffect(() => {
    const { style, offsetWidth } = box.current!
    style.translate = `${Math.min(x + 16, innerWidth - offsetWidth - 12)}px ${Math.max(12, y - 52)}px`
  }, [stock, x, y])
  return <div id="tip" ref={box}>{stock.name} {money(stock.price)} {change(stock.change)}</div>
}
