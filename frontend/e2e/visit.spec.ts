import { expect, test } from '@playwright/test'

test('a visitor explores the city and keeps a watchlist', async ({ page }) => {
  await page.goto('/')

  // One of the two tallest towers stands here. Picking it only works once the city is really built.
  await expect(async () => {
    await page.locator('#city').click({ position: { x: 442, y: 400 } })
    await expect(page).toHaveURL(/\/stocks\/\w+/, { timeout: 1000 })
  }).toPass({ timeout: 180_000 })

  // Without a graphics card the city takes about a minute to build, so go on without its code, like a visitor without 3D.
  await page.route(/\/city[-.]/, route => route.abort())
  await page.goto('/')

  await page.getByRole('combobox', { name: 'Find a stock' }).fill('microsoft')
  await page.getByRole('option', { name: /MSFT/ }).click()
  await expect(page).toHaveURL(/\/stocks\/MSFT$/)
  const stock = page.getByRole('complementary', { name: 'Microsoft (MSFT)' })
  await expect(stock.getByRole('img', { name: /^Closing prices/ })).toBeVisible()

  await stock.getByRole('button', { name: 'Log in to add to a watchlist' }).click()
  await page.getByRole('button', { name: 'Try the demo' }).click()
  // Not one of the stocks a demo account starts with.
  await stock.getByRole('button', { name: 'Add to watchlist' }).click()
  await expect(stock.getByRole('button', { name: 'Remove from watchlist' })).toBeVisible()

  await page.reload()
  await page.getByRole('button', { name: 'Watchlist', exact: true }).click()
  const watchlist = page.getByRole('complementary', { name: 'Your watchlist' })
  await expect(watchlist.getByRole('button', { name: /^MSFT/ })).toBeVisible()
  await watchlist.getByLabel('Dollars of MSFT you hold').fill('5000')
  await watchlist.getByLabel('Dollars of MSFT you hold').press('Enter')
  await expect(watchlist.getByRole('row', { name: /^True risk/ })).toBeVisible()
  await expect(watchlist.getByRole('listitem').first()).toContainText('MSFT')

  await watchlist.getByRole('button', { name: 'Log out' }).click()
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible()
})
