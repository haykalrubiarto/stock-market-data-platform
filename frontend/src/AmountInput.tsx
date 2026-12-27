import { useState } from 'react'
import { useChange } from './account.ts'
import type { Account, Holding } from './account.ts'

/** The dollars held of one stock. Saved on Enter, or on leaving the box. Locked while saving, or a change made then would be lost. */
export function AmountInput({ stock: { symbol, amount }, act }: { stock: Holding; act: Account['act'] }) {
  const { busy, problem, run } = useChange()
  const [typed, setTyped] = useState<string>()
  const save = (input: HTMLInputElement) => {
    if (typed === undefined) return
    if (typed === '' || Number(typed) === amount) return setTyped(undefined)
    if (!input.reportValidity()) return
    run(async () => {
      await act('PATCH', `/api/watchlist/${encodeURIComponent(symbol)}`, { amount: Number(typed) })
      setTyped(undefined)
    })
  }
  return (
    <>
      <input
        type="number" inputMode="decimal" min={0} max={1e9} step={0.01} aria-label={`Dollars of ${symbol} you hold`}
        value={typed ?? amount}
        readOnly={busy}
        onChange={event => setTyped(event.target.value)}
        onBlur={event => save(event.target)}
        onKeyDown={event => { if (event.key === 'Enter') save(event.currentTarget) }}
      />
      {problem && <span role="alert" className="loss">{problem}</span>}
    </>
  )
}
