import { useEffect, useState } from 'react'
import type { Stock } from './stocks.ts'

export interface Holding extends Pick<Stock, 'symbol' | 'name'> {
  amount: number // dollars
}

export interface User {
  username: string
  expires_at: string | null // only on a demo account
  watchlist: Holding[]
}

/** Every message it throws can be shown to the visitor. */
async function request(method: string, path: string, body?: object) {
  const response = await fetch(path, {
    method,
    headers: body && { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null)
  const answer = await response?.json().catch(() => null) // Changes answer with an empty page.
  if (response?.ok) return answer
  const detail = answer?.detail
  throw new Error(typeof detail === 'string' ? detail : detail?.[0]?.msg ?? 'The server isn’t answering. Try again in a moment.')
}

async function loadUser(): Promise<User | null> {
  const user = await request('GET', '/api/me')
  return user && { ...user, watchlist: await request('GET', '/api/watchlist') }
}

/** Who is logged in: undefined until that is known, null when nobody is. */
export function useAccount() {
  const [user, setUser] = useState<User | null>()
  useEffect(() => {
    loadUser().then(setUser, error => {
      console.error(error)
      setUser(null)
    })
  }, [])

  /** Makes a change, then loads what is true now. Also after a refusal, which can mean the session has expired. */
  async function act(method: string, path: string, body?: object) {
    try {
      await request(method, path, body)
    } catch (error) {
      await loadUser().then(setUser, () => {})
      throw error
    }
    // The change itself is made, so trying it again would be wrong: a new username would be taken by then.
    setUser(await loadUser().catch(() => { throw new Error('That worked, but the page couldn’t refresh. Reload it.') }))
  }
  return { user, act }
}

export type Account = ReturnType<typeof useAccount>

/** Runs one change at a time and keeps the reason when it fails. */
export function useChange() {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  async function run(change: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setProblem(undefined)
    try {
      await change()
    } catch (error) {
      setProblem((error as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, problem, run }
}
