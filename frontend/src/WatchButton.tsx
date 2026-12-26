import { useChange } from './account.ts'
import type { Account } from './account.ts'

export function WatchButton({ symbol, account: { user, act }, onLogIn }: { symbol: string; account: Account; onLogIn: () => void }) {
  const { problem, run } = useChange()
  if (user === undefined) return null
  const saved = user?.watchlist.some(stock => stock.symbol === symbol)
  const path = `/api/watchlist/${encodeURIComponent(symbol)}`
  return (
    <div className="watch">
      <button className="retry" onClick={user ? () => run(() => act(saved ? 'DELETE' : 'PUT', path)) : onLogIn}>
        {!user ? 'Log in to add to a watchlist' : saved ? 'Remove from watchlist' : 'Add to watchlist'}
      </button>
      {problem && <p role="alert" className="loss">{problem}</p>}
    </div>
  )
}
