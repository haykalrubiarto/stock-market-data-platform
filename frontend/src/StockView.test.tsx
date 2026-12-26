import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createChart, createSeriesMarkers } from 'lightweight-charts'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { CityLoader } from './CityLoader.tsx'
import { createCity } from './city.ts'
import { answer, history as prices, year } from './fake-api.ts'

// The test browser can't draw, so only the drawing libraries are replaced.
const city = { setDay: vi.fn(), visit: vi.fn() }
vi.mock('./city.ts', () => ({ createCity: vi.fn() }))
vi.mock('lightweight-charts', () => ({ createChart: vi.fn(), createSeriesMarkers: vi.fn(), LineStyle: {}, LineSeries: 'line', HistogramSeries: 'bars' }))

const fetchMock = vi.fn<(url: string) => Promise<Response>>()
const setData = { line: vi.fn(), bars: vi.fn() }
const setMarkers = vi.fn(), setLevel = vi.fn()
let moveCrosshair: (event: { time?: string }) => void

beforeEach(() => {
  history.replaceState(null, '', '/')
  vi.stubGlobal('fetch', fetchMock.mockReset().mockImplementation(answer))
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  Element.prototype.scrollIntoView = vi.fn()
  city.visit.mockReset()
  vi.mocked(createCity).mockReset().mockResolvedValue(city)
  setData.line.mockReset()
  setData.bars.mockReset()
  setMarkers.mockReset()
  setLevel.mockReset()
  vi.mocked(createSeriesMarkers).mockReset().mockReturnValue({ setMarkers } as unknown as ReturnType<typeof createSeriesMarkers>)
  vi.mocked(createChart).mockReset().mockImplementation((() => ({
    addSeries: (kind: 'line' | 'bars') => ({ setData: setData[kind], priceScale: () => ({ applyOptions: () => {} }), createPriceLine: () => ({ applyOptions: setLevel }) }),
    timeScale: () => ({ fitContent: () => {} }),
    subscribeCrosshairMove: (handler: typeof moveCrosshair) => { moveCrosshair = handler },
    remove: () => {},
  })) as unknown as typeof createChart)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Answers normally, except for addresses that start with the given one. */
const except = (start: string, reply: () => Promise<Response>) =>
  fetchMock.mockImplementation(url => url.startsWith(start) ? reply() : answer(url))
const never = () => new Promise<Response>(() => {})
const down = () => Promise.reject(new TypeError('Failed to fetch'))

async function openAt(path: string) {
  history.replaceState(null, '', path)
  render(<CityLoader />)
  const box = await screen.findByRole<HTMLInputElement>('combobox', { name: /Find a stock/ })
  await waitFor(() => expect(createCity).toHaveBeenCalled())
  return box
}
const type = (box: HTMLElement, value: string) => { box.focus(); fireEvent.change(box, { target: { value } }) }
const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key })
const panel = (name: string) => screen.findByRole('complementary', { name })
// The chart's controls are on the page a moment before the chart is drawn.
const charted = () => waitFor(() => expect(createChart).toHaveBeenCalled())

/* ---------- search ---------- */

test('search finds stocks by ticker or name, and works from the keyboard', async () => {
  const box = await openAt('/')
  type(box, 'bbb')
  expect((await screen.findByRole('option')).textContent).toBe('BBB Beta')

  type(box, 'a') // Alpha, and Beta by its last letter
  await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2))
  const chosen = () => screen.getByRole('option', { selected: true })
  expect(box.getAttribute('aria-activedescendant')).toBe(chosen().id)
  expect(chosen().textContent).toBe('AAA Alpha')
  press('ArrowDown')
  expect(chosen().textContent).toBe('BBB Beta')
  expect(box.getAttribute('aria-activedescendant')).toBe(chosen().id)
  press('ArrowDown')
  expect(chosen().textContent).toBe('AAA Alpha')
  press('ArrowUp')
  press('Enter')

  await panel('Beta (BBB)')
  expect(location.pathname).toBe('/stocks/BBB')
  expect(city.visit).toHaveBeenLastCalledWith(1)
  expect(document.activeElement?.textContent).toBe('Beta (BBB)')
  expect(box.value).toBe('')
})

test('search says when it is loading, and when nothing matches', async () => {
  const box = await openAt('/')
  except('/api/stocks?', never)
  type(box, 'alpha')
  expect(screen.getByRole('status').textContent).toBe('Searching…')
  press('Enter')
  expect(location.pathname).toBe('/')

  fetchMock.mockImplementation(answer)
  type(box, 'zzz')
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('No stocks match “zzz”.'))
  type(box, '   ')
  expect(screen.queryByRole('status')).toBeNull()
})

test('search shows an error, and can try again', async () => {
  const box = await openAt('/')
  except('/api/stocks?', down)
  type(box, 'alpha')
  expect((await screen.findByRole('alert')).textContent).toBe('Search isn’t answering.')
  fetchMock.mockImplementation(answer)
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await screen.findByRole('option', { name: 'AAA Alpha' })
})

test('Escape clears the search first, and only then leaves the stock', async () => {
  const box = await openAt('/stocks/AAA')
  type(box, 'beta')
  await screen.findByRole('option')
  press('Escape')
  expect(box.value).toBe('')
  expect(location.pathname).toBe('/stocks/AAA')
  press('Escape')
  expect(location.pathname).toBe('/')
})

/* ---------- address ---------- */

test('a stock’s address opens it directly, as after a refresh', async () => {
  await openAt('/stocks/aaa')
  await panel('Alpha (AAA)')
  await waitFor(() => expect(city.visit).toHaveBeenCalledWith(0))
  expect(document.title).toBe('Alpha (AAA) | Tickertown')
})

test('the day is in the address, and stays after a refresh, opening a stock and going back', async () => {
  await openAt('/')
  const slider = () => screen.findByRole<HTMLInputElement>('slider', { name: 'Market day' })
  fireEvent.change(await slider(), { target: { value: '1' } })
  await waitFor(() => expect(location.search).toBe('?day=2026-12-15'))

  cleanup()
  render(<CityLoader />)
  expect((await slider()).value).toBe('1')
  await waitFor(() => expect(createCity).toHaveBeenCalledTimes(2))
  act(() => vi.mocked(createCity).mock.lastCall![1].onPick(0))
  await panel('Alpha (AAA)')
  expect(location.pathname + location.search).toBe('/stocks/AAA?day=2026-12-15')
  // Changed on the stock's page, so going back keeps the newer day.
  fireEvent.change(await slider(), { target: { value: '2' } })
  history.back()
  await waitFor(() => expect(location.pathname + location.search).toBe('/?day=2026-12-23'))
  expect((await slider()).value).toBe('2')

  fireEvent.change(await slider(), { target: { value: '3' } })
  await waitFor(() => expect(location.search).toBe(''))
})

test.each(['', '?day=', '?day=yesterday', '?day=2026-12-20', '?day=1999-01-01'])('without a trading day in the address, the latest one shows: "%s"', async query => {
  await openAt(`/${query}`)
  expect(screen.getByRole<HTMLInputElement>('slider', { name: 'Market day' }).value).toBe('3')
})

test('a building opens its stock, and the browser’s back button returns', async () => {
  await openAt('/')
  const { onPick } = vi.mocked(createCity).mock.calls[0][1]
  act(() => onPick(0))
  await panel('Alpha (AAA)')
  expect(location.pathname).toBe('/stocks/AAA')
  history.back()
  await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Alpha (AAA)' })).toBeNull())
  expect(location.pathname).toBe('/')
  expect(city.visit).toHaveBeenLastCalledWith(null)
})

test.each(['/stocks/NOPE', '/stocks/%'])('an unknown ticker says so: %s', async path => {
  await openAt(path)
  const view = await panel(`No stock called “${path.split('/')[2]}”`)
  expect(within(view).getByRole('alert').textContent).toMatch(/Check the ticker/)
  expect(within(view).queryByText(/Simulated/)).toBeNull()
  expect(createChart).not.toHaveBeenCalled()
  fireEvent.click(within(view).getByRole('button', { name: 'Back to the skyline' }))
  expect(location.pathname).toBe('/')
})

/* ---------- chart ---------- */

test('the chart switches between ranges', async () => {
  await openAt('/stocks/AAA')
  const range = (name: string) => screen.findByRole<HTMLInputElement>('radio', { name })
  expect((await range('1 year')).checked).toBe(true)
  await charted()
  const first = () => setData.line.mock.lastCall![0][0].time
  expect(first()).toBe('2026-01-01')
  for (const [name, day] of [['1 month', '2026-11-24'], ['3 months', '2026-09-24'], ['6 months', '2026-06-24']]) {
    fireEvent.click(await range(name))
    expect(first()).toBe(day)
    expect(setData.line.mock.lastCall![0].at(-1)).toEqual({ time: '2026-12-24', value: 407 })
    expect(setData.bars.mock.lastCall![0].at(-1)).toEqual({ time: '2026-12-24', value: 358e6 })
  }
  expect(createChart).toHaveBeenCalledTimes(1)
})

test('the chart marks the slider’s day in every range that holds it', async () => {
  await openAt('/stocks/AAA?day=2026-12-15')
  const marks = () => setMarkers.mock.lastCall![0].map(({ time }: { time: string }) => time)
  const readout = async () => (await screen.findByText(/shares traded/)).textContent
  expect(await readout()).toBe('Dec 15, 2026: closed at $398.00, 349.0M shares traded')
  for (const name of ['1 month', '3 months', '6 months', '1 year']) {
    fireEvent.click(screen.getByRole('radio', { name }))
    expect(marks()).toEqual(['2026-12-15'])
    expect(setLevel).toHaveBeenLastCalledWith({ price: 398, lineVisible: true, axisLabelVisible: true })
  }
  fireEvent.change(screen.getByRole('slider', { name: 'Market day' }), { target: { value: '0' } })
  expect(marks()).toEqual(['2026-12-14'])
  expect(await readout()).toMatch(/^Dec 14, 2026: closed at \$397\.00/)
  expect(createChart).toHaveBeenCalledTimes(1)
})

test('a day before the chart’s range is not marked, and says so', async () => {
  fetchMock.mockImplementation(async url => url === '/api/year' ? Response.json({ ...year, days: ['2026-06-10', ...year.days.slice(1)] }) : answer(url))
  await openAt('/stocks/AAA?day=2026-06-10')
  fireEvent.click(await screen.findByRole('radio', { name: '1 month' }))
  expect(setMarkers).toHaveBeenLastCalledWith([])
  screen.getByText(/^Jun 10, 2026: .* This day is before the range shown\.$/)
  fireEvent.click(screen.getByRole('radio', { name: '1 year' }))
  expect(setMarkers.mock.lastCall![0]).toHaveLength(1)
  expect(screen.queryByText(/before the range/)).toBeNull()
})

test('pointing at the chart reads out that day', async () => {
  await openAt('/stocks/AAA')
  const readout = async () => (await screen.findByText(/shares traded/)).textContent
  expect(await readout()).toBe('Dec 24, 2026: closed at $407.00, 358.0M shares traded')
  await charted()
  act(() => moveCrosshair({ time: '2026-01-02' }))
  expect(await readout()).toBe('Jan 2, 2026: closed at $51.00, 2.0M shares traded')
  act(() => moveCrosshair({}))
  expect(await readout()).toMatch(/^Dec 24/)
})

test('the stock view credits TradingView and says the prices are simulated', async () => {
  await openAt('/stocks/AAA')
  const view = await panel('Alpha (AAA)')
  within(view).getByText('Simulated figures, not real prices.')
  const link = await within(view).findByRole('link', { name: 'https://www.tradingview.com/' })
  expect(link.parentElement!.textContent).toContain('TradingView Lightweight Charts™ Copyright (c) 2025 TradingView, Inc.')
  await charted()
  expect(vi.mocked(createChart).mock.calls[0][1]).toMatchObject({ layout: { attributionLogo: true } })
})

test('the chart says when it is loading', async () => {
  except('/api/stocks/', never)
  await openAt('/stocks/AAA')
  expect(within(await panel('Alpha (AAA)')).getByRole('status').textContent).toBe('Loading the chart…')
})

test('the chart shows an error, and can try again', async () => {
  except('/api/stocks/', down)
  await openAt('/stocks/AAA')
  expect((await screen.findByRole('alert')).textContent).toMatch(/^The chart can’t load/)
  within(await panel('Alpha (AAA)')).getByText('Simulated figures, not real prices.')
  fetchMock.mockImplementation(answer)
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await screen.findByRole('radio', { name: '1 month' })
})

test('a stock without prices says so', async () => {
  except('/api/stocks/', async () => Response.json({ ...prices, prices: [] }))
  await openAt('/stocks/AAA')
  await screen.findByText('There are no prices for this stock yet.')
})
