import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { CityLoader } from './CityLoader.tsx'
import { createCity } from './city.ts'
import type { MarketDay } from './stocks.ts'

// The test browser has no WebGL, so only the drawing is replaced.
const city = { setDay: vi.fn(), visit: vi.fn() }
vi.mock('./city.ts', () => ({ createCity: vi.fn() }))

const latest: MarketDay = {
  day: '2026-12-24', source: 'simulated', change: 0.24,
  stocks: [
    { symbol: 'AAA', name: 'Alpha', price: 100, change: 1.5, cap: 2e12, volume: 30e6 },
    { symbol: 'BBB', name: 'Beta', price: 50, change: -0.5, cap: 4e11, volume: 5e6 },
  ],
}
// Beta is the larger one on this day, so the API lists it first.
const storm: MarketDay = {
  day: '2026-12-15', source: 'simulated', change: -2.79,
  stocks: [
    { symbol: 'BBB', name: 'Beta', price: 60, change: -2, cap: 2.1e12, volume: 9e6 },
    { symbol: 'AAA', name: 'Alpha', price: 90, change: -4, cap: 1.8e12, volume: 60e6 },
  ],
}
const answer = (url: string) => Response.json(url.includes('day=') ? storm : latest)
const fetchMock = vi.fn<(url: string) => Promise<Response>>()

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock.mockReset())
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(createCity).mockReset().mockResolvedValue(city)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('says it is loading until the API answers', async () => {
  const waiting: (() => void)[] = []
  fetchMock.mockImplementation(url => new Promise(resolve => waiting.push(() => resolve(answer(url)))))
  render(<CityLoader />)
  expect(screen.getByRole('status').textContent).toBe('Loading the city…')
  expect(createCity).not.toHaveBeenCalled()

  waiting.forEach(finish => finish())
  await screen.findByRole('radio', { name: 'Dec 24 +0.24%' })
  expect(screen.queryByRole('status')).toBeNull()
})

test('builds the city, the list and the switch from the API', async () => {
  fetchMock.mockImplementation(async url => answer(url))
  render(<CityLoader />)
  await screen.findByRole('radio', { name: 'Dec 24 +0.24%' })
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/city', '/api/city?day=2026-12-15'])

  // Each building keeps its place, so both days list the stocks in the same order.
  const { days } = vi.mocked(createCity).mock.calls[0][1]
  expect(days.map(day => day.stocks.map(stock => stock.symbol))).toEqual([['AAA', 'BBB'], ['AAA', 'BBB']])

  fireEvent.click(screen.getByRole('button', { name: 'All 50 stocks' }))
  expect(screen.getByRole('row', { name: /AAA/ }).textContent).toBe('AAA$100.00+1.50%$2.00T')
  fireEvent.click(screen.getByRole('radio', { name: 'Dec 15 -2.79%' }))
  expect(screen.getByRole('row', { name: /AAA/ }).textContent).toBe('AAA$90.00-4.00%$1.80T')
  expect(city.setDay).toHaveBeenLastCalledWith(days[1])
})

test('labels the prices as simulated on the page, in the list and on a stock', async () => {
  fetchMock.mockImplementation(async url => answer(url))
  render(<CityLoader />)
  expect((await screen.findByRole('contentinfo')).textContent)
    .toBe('Simulated prices. The companies are real, but none of these figures are. Market close, Dec 24, 2026.')
  fireEvent.click(screen.getByRole('button', { name: 'All 50 stocks' }))
  within(screen.getByRole('complementary', { name: 'All 50 stocks' })).getByText(/^Simulated figures/)
  fireEvent.click(screen.getByRole('button', { name: 'AAA, Alpha' }))
  within(screen.getByRole('complementary', { name: 'Alpha (AAA)' })).getByText(/^Simulated figures/)
})

test.each([
  ['the API is down', () => Promise.reject(new TypeError('Failed to fetch')), /isn’t answering/],
  ['the API fails', async () => new Response('', { status: 500 }), /isn’t answering/],
  ['the database is empty', async () => new Response('{}', { status: 404 }), /no prices/],
])('shows an error when %s, and can try again', async (_, fail, message) => {
  fetchMock.mockImplementation(fail)
  render(<CityLoader />)
  expect((await screen.findByRole('alert')).textContent).toMatch(message)
  expect(createCity).not.toHaveBeenCalled()

  fetchMock.mockImplementation(async url => answer(url))
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  screen.getByRole('status')
  await screen.findByRole('radio', { name: 'Dec 24 +0.24%' })
  expect(screen.queryByRole('alert')).toBeNull()
})
