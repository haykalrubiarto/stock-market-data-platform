import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { CityLoader } from './CityLoader.tsx'
import { answer, latest } from './fake-api.ts'

// The test browser can't draw, so the city and the chart are replaced.
vi.mock('./city.ts', () => ({ createCity: vi.fn(async () => ({ setDay: () => {}, visit: () => {} })) }))
vi.mock('./PriceChart.tsx', () => ({ PriceChart: () => null }))

/** What the server remembers, shared by every page load in a test. */
let server: { user: { username: string; expires_at: string | null } | null; saved: string[]; refuse?: [number, string] }
const fetchMock = vi.fn(async (url: string, { method = 'GET', body }: { method?: string; body?: string } = {}) => {
  const done = () => new Response(null, { status: 204 })
  if (method !== 'GET' && server.refuse) return Response.json({ detail: server.refuse[1] }, { status: server.refuse[0] })
  if (url === '/api/me') return Response.json(server.user)
  if (url === '/api/login' || url === '/api/signup') {
    server.user = { username: JSON.parse(body!).username, expires_at: null }
    return done()
  }
  if (url === '/api/demo') {
    server = { user: { username: 'demo-1', expires_at: '2026-12-27T00:00:00Z' }, saved: ['BBB'] }
    return done()
  }
  if (url === '/api/logout') {
    server.user = null
    return done()
  }
  if (!url.startsWith('/api/watchlist')) return answer(url)
  if (!server.user) return Response.json({ detail: 'Log in first.' }, { status: 401 })
  if (method === 'GET') return Response.json(latest.stocks.filter(({ symbol }) => server.saved.includes(symbol)))
  const symbol = url.split('/')[3]
  server.saved = server.saved.filter(other => other !== symbol)
  if (method === 'PUT') server.saved.push(symbol)
  return done()
})

beforeEach(() => {
  server = { user: null, saved: [] }
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function openAt(path: string) {
  history.replaceState(null, '', path)
  render(<CityLoader />)
}
const button = (name: string | RegExp) => screen.findByRole('button', { name })
const press = async (name: string | RegExp) => fireEvent.click(await button(name))
const panel = (name: string) => screen.findByRole('complementary', { name })
function fill(username: string, password: string) {
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: username } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } })
  fireEvent.submit(screen.getByLabelText('Username').closest('form')!)
}

test.each<[string, [number, string]]>([
  ['a wrong password', [401, 'Wrong username or password.']],
  ['too many tries', [429, 'Too many tries. Try again in 15 min.']],
])('login shows the reason after %s, and can try again', async (_, refuse) => {
  openAt('/')
  await press('Log in')
  server.refuse = refuse
  fill('ada', 'wrong')
  expect((await screen.findByRole('alert')).textContent).toBe(refuse[1])
  expect(screen.getByLabelText<HTMLInputElement>('Username').value).toBe('ada')

  server.refuse = undefined
  fill('ada ', 'correct horse') // as a phone keyboard leaves it
  const view = await panel('Your watchlist')
  within(view).getByText('ada')
  expect(server.user?.username).toBe('ada')
  within(view).getByText(/^Nothing here yet/)
  expect(document.activeElement?.textContent).toBe('Your watchlist')
})

test('login says so when the server is down', async () => {
  openAt('/')
  await press('Log in')
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  fill('ada', 'correct horse')
  expect((await screen.findByRole('alert')).textContent).toBe('The server isn’t answering. Try again in a moment.')
})

test('sign-up warns that a password can’t be reset, and shows a taken username', async () => {
  openAt('/')
  await press('Log in')
  await press('Create an account')
  await panel('Create an account')
  const password = screen.getByLabelText<HTMLInputElement>('Password')
  expect(password.minLength).toBe(8)
  expect(document.getElementById(password.getAttribute('aria-describedby')!)!.textContent).toMatch(/can’t be reset/)
  server.refuse = [409, 'That username is taken.']
  fill('ada', 'correct horse')
  expect((await screen.findByRole('alert')).textContent).toBe('That username is taken.')
})

test('a stock is added and removed from its page, and is still there after a refresh', async () => {
  server.user = { username: 'ada', expires_at: null }
  openAt('/stocks/AAA')
  await press('Add to watchlist')
  await button('Remove from watchlist')
  expect(server.saved).toEqual(['AAA'])

  cleanup()
  openAt('/stocks/AAA')
  await button('Remove from watchlist')
  await press('Watchlist')
  expect(within(await panel('Your watchlist')).getByRole('row', { name: /AAA/ }).textContent).toBe('AAA$100.00+1.50%$2.00T')
  await press('AAA, Alpha')
  await press('Remove from watchlist')
  await button('Add to watchlist')
  expect(server.saved).toEqual([])
})

test('logging in from a stock returns to it', async () => {
  openAt('/stocks/AAA')
  await press('Log in to add to a watchlist')
  await panel('Log in')
  fill('ada', 'correct horse')
  await button('Add to watchlist')
  expect(document.activeElement?.textContent).toBe('Alpha (AAA)')
})

test('a session that expired asks for a new login', async () => {
  server.user = { username: 'ada', expires_at: null }
  openAt('/stocks/AAA')
  await button('Add to watchlist')
  server.user = null
  await press('Add to watchlist')
  await button('Log in to add to a watchlist')
  expect(screen.getByRole('alert').textContent).toBe('Log in first.')
})

test('the demo opens a filled watchlist, and logging out leaves it', async () => {
  openAt('/')
  await press('Log in')
  await press('Try the demo')
  const view = await panel('Your watchlist')
  within(view).getByText(/^Demo account/)
  within(view).getByRole('row', { name: /BBB/ })
  await press('Log out')
  await panel('Log in')
  await waitFor(() => expect(screen.queryByRole('row', { name: /BBB/ })).toBeNull())
})
