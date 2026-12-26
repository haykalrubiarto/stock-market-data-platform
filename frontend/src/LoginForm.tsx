import { useState } from 'react'
import { useChange } from './account.ts'
import type { Account } from './account.ts'

export function LoginForm({ act, joining, onSwitch, onLoggedIn }: {
  act: Account['act']
  joining: boolean
  onSwitch: () => void
  onLoggedIn: () => void
}) {
  const { busy, problem, run } = useChange()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const enter = (path: string, body?: object) => run(async () => {
    await act('POST', path, body)
    onLoggedIn()
  })
  return (
    <>
      <form onSubmit={event => {
        event.preventDefault()
        enter(joining ? '/api/signup' : '/api/login', { username: username.trim(), password }) // Phone keyboards add a space after a suggestion.
      }}>
        <label htmlFor="username">Username</label>
        <input
          id="username"
          value={username}
          onChange={event => setUsername(event.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          {...joining && { pattern: '[A-Za-z0-9_]{3,20}', title: '3 to 20 letters, numbers or underscores', 'aria-describedby': 'username-rule' }}
        />
        {joining && <p id="username-rule" className="rule">3 to 20 letters, numbers or underscores.</p>}
        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={event => setPassword(event.target.value)}
          autoComplete={joining ? 'new-password' : 'current-password'}
          maxLength={200}
          required
          {...joining && { minLength: 8, 'aria-describedby': 'password-rule' }}
        />
        {joining && (
          <p id="password-rule" className="rule">
            At least 8 characters. <b>A forgotten password can’t be reset,</b> because we don’t ask for an email. Keep it somewhere safe.
          </p>
        )}
        {problem && <p role="alert" className="loss">{problem}</p>}
        <button className="button">{joining ? 'Sign up' : 'Log in'}</button>
        <button type="button" className="link" onClick={onSwitch}>{joining ? 'I already have an account' : 'Create an account'}</button>
      </form>
      <div className="demo">
        <button className="retry" onClick={() => enter('/api/demo')}>Try the demo</button>
        <p className="rule">No sign-up. You get your own temporary account with a few stocks already added, deleted after a day.</p>
      </div>
      <p role="status" className="sr-only">{busy && 'One moment…'}</p>
    </>
  )
}
