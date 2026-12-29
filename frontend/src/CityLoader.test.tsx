import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { CityLoader } from './CityLoader.tsx'
import { createCity } from './city.ts'
import { answer, year } from './fake-api.ts'

// The test browser can't draw, so the city and the chart are replaced.
const city = { setDay: vi.fn(), visit: vi.fn() }
vi.mock('./city.ts', () => ({ createCity: vi.fn() }))
vi.mock('./PriceChart.tsx', () => ({ PriceChart: () => null }))

const fetchMock = vi.fn<(url: string) => Promise<Response>>()

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock.mockReset())
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(createCity).mockReset().mockResolvedValue(city)
  city.setDay.mockClear()
})
afterEach(() => {
  vi.useRealTimers()
  cleanup()
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** The slider, once the city behind it has its first day. */
async function ready() {
  const slider = await screen.findByRole<HTMLInputElement>('slider', { name: 'Market day' })
  await waitFor(() => expect(city.setDay).toHaveBeenCalled())
  return slider
}

test('says it is loading until the API answers', async () => {
  const waiting: (() => void)[] = []
  fetchMock.mockImplementation(url => new Promise(resolve => waiting.push(() => resolve(answer(url)))))
  render(<CityLoader />)
  expect(screen.getByRole('status').textContent).toBe('Loading the city…')
  expect(createCity).not.toHaveBeenCalled()

  waiting.forEach(finish => finish())
  await screen.findByRole('slider', { name: 'Market day' })
  expect(screen.queryByRole('status')).toBeNull()
})

test('builds the city and the list from the API, opened on the latest day', async () => {
  fetchMock.mockImplementation(answer)
  render(<CityLoader />)
  const slider = await ready()
  expect(slider.value).toBe('3')
  expect(slider.getAttribute('aria-valuetext')).toBe('Dec 24, 2026, +1.16%')
  const { days } = vi.mocked(createCity).mock.calls[0][1]
  expect(days.map(({ day }) => day)).toEqual(year.days)

  fireEvent.click(screen.getByRole('button', { name: 'All 2 stocks' }))
  expect(screen.getByRole('row', { name: /AAA/ }).textContent).toBe('AAA$100.00+1.50%$2.00T')
})

test('dragging the slider moves the city, the list and the date', async () => {
  fetchMock.mockImplementation(answer)
  render(<CityLoader />)
  const slider = await ready()
  const { days } = vi.mocked(createCity).mock.calls[0][1]
  fireEvent.click(screen.getByRole('button', { name: 'All 2 stocks' }))
  fireEvent.change(slider, { target: { value: '1' } })
  expect(city.setDay).toHaveBeenLastCalledWith(days[1])
  expect(slider.getAttribute('aria-valuetext')).toBe('Dec 15, 2026, -3.64%')
  expect(screen.getByRole('row', { name: /AAA/ }).textContent).toBe('AAA$90.00-4.00%$1.80T')
  expect(screen.getByRole('contentinfo').textContent).toMatch(/Market close, Dec 15, 2026\./)
})

test('play goes through the year once, and dragging or pausing stops it', async () => {
  fetchMock.mockImplementation(answer)
  render(<CityLoader />)
  const slider = await ready()
  vi.useFakeTimers()
  const pass = (days: number) => {
    for (let i = 0; i < days; i++) act(() => vi.advanceTimersByTime(1000)) // the pace with reduced motion
  }
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

  press('Play the year') // from the last day, so it starts over
  expect(slider.value).toBe('0')
  pass(1)
  expect(slider.value).toBe('1')
  press('Pause')
  pass(5)
  expect(slider.value).toBe('1')

  press('Play the year') // carries on from there
  pass(1)
  expect(slider.value).toBe('2')
  fireEvent.change(slider, { target: { value: '0' } })
  pass(5)
  expect(slider.value).toBe('0')

  press('Play the year')
  pass(10)
  expect(slider.value).toBe('3')
  screen.getByRole('button', { name: 'Play the year' })
})

test('leaving the tab pauses, and coming back does not jump ahead', async () => {
  fetchMock.mockImplementation(answer)
  render(<CityLoader />)
  const slider = await ready()
  vi.useFakeTimers()
  const hidden = vi.spyOn(document, 'hidden', 'get')
  const turn = (away: boolean) => {
    hidden.mockReturnValue(away)
    fireEvent(document, new Event('visibilitychange'))
  }
  fireEvent.click(screen.getByRole('button', { name: 'Play the year' }))
  turn(true)
  for (let i = 0; i < 5; i++) act(() => vi.advanceTimersByTime(1000))
  turn(false)
  expect(slider.value).toBe('0')
  screen.getByRole('button', { name: 'Play the year' })
})

test('playback never announces its days to a screen reader', async () => {
  fetchMock.mockImplementation(answer)
  render(<CityLoader />)
  const slider = await ready()
  vi.useFakeTimers()
  slider.focus()
  fireEvent.click(screen.getByRole('button', { name: 'Play the year' })) // Safari leaves the focus where it was
  const pause = screen.getByRole('button', { name: 'Pause' })
  expect(document.activeElement).toBe(pause)
  expect(slider.tabIndex).toBe(-1)
  act(() => vi.advanceTimersByTime(1000))
  expect(slider.value).toBe('1')
  for (const spoken of document.querySelectorAll('[aria-live], [role=status], [role=alert], output')) expect(spoken.textContent).not.toMatch(/2026/)

  act(() => slider.focus())
  screen.getByRole('button', { name: 'Play the year' })
  expect(slider.tabIndex).toBe(0)
})

test('labels the prices as simulated on the page, in the list and on a stock', async () => {
  fetchMock.mockImplementation(answer)
  render(<CityLoader />)
  expect((await screen.findByRole('contentinfo')).textContent)
    .toBe('Simulated prices. The companies are real, but none of these figures are. Market close, Dec 24, 2026. GitHub')
  fireEvent.click(screen.getByRole('button', { name: 'All 2 stocks' }))
  within(screen.getByRole('complementary', { name: 'All 2 stocks' })).getByText(/^Simulated figures/)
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

  fetchMock.mockImplementation(answer)
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  screen.getByRole('status')
  await screen.findByRole('slider', { name: 'Market day' })
  expect(screen.queryByRole('alert')).toBeNull()
})
