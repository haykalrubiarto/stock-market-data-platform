import { useState } from 'react'
import type { RefObject } from 'react'
import { AmountInput } from './AmountInput.tsx'
import { CloseButton } from './CloseButton.tsx'
import { LoginForm } from './LoginForm.tsx'
import { RiskPanel } from './RiskPanel.tsx'
import { StockTable } from './StockTable.tsx'
import { useChange } from './account.ts'
import type { Account } from './account.ts'
import type { Level, MarketDay } from './stocks.ts'

interface Props {
  account: Account
  day: MarketDay
  titleRef: RefObject<HTMLHeadingElement | null>
  onClose: () => void
  onVisit: (symbol: string) => void
  onLoggedIn: () => void
}

/** The watchlist, or the way to get one. */
export function AccountPanel({ account: { user, act }, day, titleRef, onClose, onVisit, onLoggedIn }: Props) {
  const [joining, setJoining] = useState(false)
  const [level, setLevel] = useState<Level>('95')
  const { problem, run } = useChange()
  const focusTitle = () => titleRef.current?.focus({ preventScroll: true })
  const priced = day.stocks.filter(({ symbol }) => user?.watchlist.some(saved => saved.symbol === symbol))
  const unpriced = user?.watchlist.filter(({ symbol }) => !day.stocks.some(stock => stock.symbol === symbol)) ?? []

  const logOut = () => run(async () => {
    await act('POST', '/api/logout')
    setJoining(false)
    focusTitle()
  })

  return (
    <aside id="account" className="panel" aria-labelledby="account-title">
      <CloseButton label={user ? 'Close the watchlist' : 'Close'} onClick={onClose} />
      <h2 id="account-title" tabIndex={-1} ref={titleRef}>{user ? 'Your watchlist' : joining ? 'Create an account' : 'Log in'}</h2>
      {user ? (
        <>
          {day.source === 'simulated' && <p className="simulated">Simulated figures, not real prices.</p>}
          {user.watchlist.length === 0 && <p className="empty">Nothing here yet. Open a stock and choose “Add to watchlist”.</p>}
          {priced.length > 0 && (
            <StockTable stocks={priced} onVisit={onVisit} held={symbol => <AmountInput stock={user.watchlist.find(saved => saved.symbol === symbol)!} act={act} />} />
          )}
          {unpriced.length > 0 && <p className="empty">No prices on this day: {unpriced.map(({ symbol }) => symbol).join(', ')}.</p>}
          {user.watchlist.length > 0 && <RiskPanel day={day.day} level={level} onLevel={setLevel} key={user.watchlist.map(({ symbol, amount }) => `${symbol} ${amount}`).join()} />}
          <div className="who">
            <p>{user.expires_at ? 'Demo account. It’s deleted after a day, and logging out ends it for good.' : <>Logged in as <b>{user.username}</b></>}</p>
            <button className="retry" onClick={logOut}>Log out</button>
          </div>
          {problem && <p role="alert" className="loss">{problem}</p>}
        </>
      ) : (
        <LoginForm act={act} joining={joining} onSwitch={() => { setJoining(!joining); focusTitle() }} onLoggedIn={onLoggedIn} key={String(joining)} />
      )}
    </aside>
  )
}
