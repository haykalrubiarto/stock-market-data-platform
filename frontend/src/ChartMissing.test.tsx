import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { CityLoader } from './CityLoader.tsx'
import { answer } from './fake-api.ts'

vi.mock('./city.ts', () => ({ createCity: vi.fn().mockResolvedValue({ setDay: vi.fn(), visit: vi.fn() }) }))
vi.mock('./PriceChart.tsx', () => { throw new Error('Failed to fetch dynamically imported module') })

test('a chart whose code can’t download leaves the rest of the page working', async () => {
  vi.stubGlobal('fetch', answer)
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  history.replaceState(null, '', '/stocks/AAA')
  render(<CityLoader />)
  expect((await screen.findByRole('alert')).textContent).toBe('The chart can’t load. Reload the page to try again.')
  screen.getByRole('complementary', { name: 'Alpha (AAA)' })
  screen.getByRole('slider', { name: 'Market day' })
})
