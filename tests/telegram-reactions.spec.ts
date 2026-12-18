import { expect, test } from '@playwright/test'
import { openBoardSection } from './board-navigation'
import { createSeed } from '../src/seed'
import { openSettings, settingsSection } from './open-settings'

test('импортированные эмодзи попадают в меню, избранное и сохраняются на карточке', async ({ page }) => {
  const seed = createSeed()
  const emoji = { id: 'tg-9007199254740993001', label: 'Кот команды', needsRepainting: true, src: '/api/reactions/9007199254740993001.webp' } as const
  const task = seed.items.find(item => item.title.startsWith('Автозаполнение реквизитов'))!
  task.stickers = [{ id: 'saved-emoji', sticker: emoji.id, by: 'm2', x: 50, y: 50, rot: 0, scale: 1 }]
  expect((await page.request.post('/__test/reset', { data: seed })).ok()).toBeTruthy()

  const actor = (await (await page.request.get('/api/state')).json()).currentMemberId
  const key = `funban-favorite-reactions:${actor}`
  await page.addInitScript(({ key, id }) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify([id]))
  }, { key, id: emoji.id })
  let available = false
  let requests = 0
  const imported = Array.from({ length: 60 }, (_, index) => ({
    id: `tg-${index + 1}`, label: `Импорт ${index + 1}`, src: `/api/reactions/${index + 1}.webp`,
  }))
  await page.route('**/api/reactions', async route => {
    requests++
    if (!available) return route.fulfill({ status: 503 })
    await route.fulfill({ json: { reactions: [...imported, emoji, emoji] } })
  })
  // A real 1×1 lossless WebP, so rendering and lazy loading are exercised too.
  await page.route('**/api/reactions/*.webp', route => route.fulfill({
    contentType: 'image/webp', body: Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64'),
  }))
  await page.goto('/#/sprint')
  const card = page.locator('.task-card').filter({ hasText: task.title })
  await expect(card).toBeVisible()
  const settings = page.getByRole('dialog', { name: 'Настройки' })
  await openSettings(page, 'Кастомизация')
  await settings.getByRole('button', { name: 'сердце', exact: true }).click()
  await settings.getByRole('button', { name: 'Закрыть настройки' }).click()
  await openBoardSection(page, 'Спринт')
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), key)).toEqual([emoji.id, 'heart'])

  available = true
  const trigger = page.getByRole('button', { name: 'Реакции', exact: true })
  await trigger.click()
  const all = page.getByRole('group', { name: 'Все реакции' })
  await expect(all.getByRole('button')).toHaveCount(71)
  await expect(all.getByRole('button', { name: emoji.label })).toHaveCount(1)
  expect(await all.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
  await all.getByRole('button', { name: emoji.label }).scrollIntoViewIfNeeded()
  await expect.poll(() => all.getByRole('button', { name: emoji.label }).locator('img').evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(1)
  const favorites = page.getByRole('group', { name: 'Избранные реакции' })
  const mobile = page.viewportSize()!.width < 768
  const pin = (mobile ? all : favorites).getByRole('button', { name: emoji.label })
  await expect(pin).toBeVisible()
  await trigger.click()
  await openSettings(page, 'Кастомизация')
  const customization = settingsSection(page, 'Кастомизация')
  const reactionSettings = customization.getByRole('region', { name: 'Избранные реакции' })
  const pinChoice = reactionSettings.getByRole('button', { name: emoji.label })
  const templateImage = pinChoice.locator('img')
  const colorImage = reactionSettings.getByRole('button', { name: 'Импорт 1', exact: true }).locator('img')
  for (const [theme, ink] of [['Светлая', '0.15'], ['Тёмная', '0.94']]) {
    await customization.getByRole('radio', { name: theme, exact: true }).check()
    await expect(templateImage).toHaveCSS('filter', `brightness(0) invert(${ink})`)
    await expect(colorImage).toHaveCSS('filter', 'none')
  }
  await customization.getByRole('radio', { name: 'Системная', exact: true }).check()
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(templateImage).toHaveCSS('filter', 'brightness(0) invert(0.94)')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(templateImage).toHaveCSS('filter', 'brightness(0) invert(0.15)')
  await expect(pinChoice).toHaveAttribute('aria-pressed', 'true')
  await pinChoice.click()
  await expect(pinChoice).toHaveAttribute('aria-pressed', 'false')
  await pinChoice.click()
  await settings.getByRole('button', { name: 'Закрыть настройки' }).click()
  await openBoardSection(page, 'Спринт')
  if (mobile) await trigger.click()
  await expect(pin).toBeVisible()

  const transfer = await page.evaluateHandle(() => new DataTransfer())
  await pin.dispatchEvent('dragstart', { dataTransfer: transfer })
  await card.dispatchEvent('dragover', { dataTransfer: transfer })
  await card.dispatchEvent('drop', { dataTransfer: transfer })
  await pin.dispatchEvent('dragend', { dataTransfer: transfer })
  await transfer.dispose()
  const chip = card.getByRole('button', { name: `${emoji.label}, реакций: 2` })
  await expect(chip).toHaveAttribute('aria-pressed', 'true')
  await expect(chip.locator('img')).toHaveCSS('filter', 'brightness(0) invert(0.15)')

  await expect.poll(async () => {
    const state = await (await page.request.get('/api/state')).json()
    return state.items.find((item: { id: string }) => item.id === task.id).stickers.map((s: { sticker: string }) => s.sticker)
  }).toEqual([emoji.id, emoji.id])

  await page.reload()
  await expect(chip).toBeVisible()
  const before = requests
  available = false
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect.poll(() => requests).toBeGreaterThan(before)
  if (mobile) await trigger.click()
  await expect(pin).toBeVisible()
  if (mobile) {
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
  }
  await card.getByRole('button', { name: 'Добавить реакцию' }).click()
  const menu = page.getByRole('menu', { name: 'Выберите реакцию' })
  await menu.getByRole('menuitem', { name: emoji.label }).click()
  await expect(card.getByRole('button', { name: `${emoji.label}, реакций: 1` })).toHaveAttribute('aria-pressed', 'false')
})
