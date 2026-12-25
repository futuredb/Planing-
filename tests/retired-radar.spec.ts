import { expect, test } from '@playwright/test'
import { createSeed } from '../src/seed'
import { openBoardSection, openMobileMore } from './board-navigation'

test('старая ссылка на радар открывает спринт, архив доступен, каталог отключён', async ({ page }) => {
  expect((await page.request.post('/__test/reset', { data: createSeed() })).ok()).toBeTruthy()
  const state = await page.request.get('/api/state')
  expect(state.status()).toBe(200)
  expect(state.headers()['x-funban-radar']).toBeUndefined()
  for (const path of ['info', 'projects?size=12&page=1', 'topics', 'top?period=d7']) {
    const response = await page.request.get('/api/radar/' + path)
    expect(response.status()).toBe(404)
    expect(await response.json()).toEqual({})
  }

  // A tab can still receive the old capability header during a rolling deploy.
  await page.route('**/api/state*', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, headers: { ...response.headers(), 'x-funban-radar': '1' } })
  })
  const requests: string[] = []
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/radar/')) requests.push(request.url())
  })
  await page.goto('/#/radar')
  await expect(page.locator('.app-shell')).toHaveAttribute('data-view', 'sprint')
  await openMobileMore(page)
  await expect(page.getByRole('button', { name: /Ideas Radar|Git Radar/i })).toHaveCount(0)
  await openBoardSection(page, 'Архив')
  await expect(page.getByRole('heading', { name: 'Архив', exact: true })).toBeVisible()
  await openBoardSection(page, 'Спринт')
  await expect(page.locator('.app-shell')).toHaveAttribute('data-view', 'sprint')
  expect(requests).toEqual([])
})
