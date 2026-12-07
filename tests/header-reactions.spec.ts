import { expect, test } from '@playwright/test'
import { openBoardSection } from './board-navigation'
import { createSeed } from '../src/seed'
import { openSettings } from './open-settings'

test('избранные эмодзи доступны в шапке и мобильном каталоге, реакция применяется с клавиатуры', async ({ page }) => {
  const seed = createSeed()
  const response = await page.request.post('/__test/reset', { data: seed })
  expect(response.ok()).toBeTruthy()
  await page.goto('/')

  const settingsOrigin = await openSettings(page, 'Кастомизация')
  const settings = page.getByRole('dialog', { name: 'Настройки' })
  for (const name of ['сердце', 'звезда', 'молния', 'огонь', 'плачет']) {
    await settings.getByRole('button', { name, exact: true }).click()
  }
  await settings.getByRole('button', { name: 'Закрыть настройки' }).click()
  await expect(settingsOrigin).toBeFocused()
  await openBoardSection(page, 'Спринт')
  const catalog = page.getByRole('button', { name: 'Реакции', exact: true })
  const all = page.getByRole('group', { name: 'Все реакции' })
  const favorites = page.getByRole('group', { name: 'Избранные реакции' })
  const pin = favorites.getByRole('button', { name: 'звезда', exact: true })
  const taskTitle = 'Автозаполнение реквизитов'
  const card = page.locator('.task-card').filter({ hasText: taskTitle })
  await pin.press('Enter')
  await expect(pin).toHaveAttribute('aria-pressed', 'true')
  await expect(pin).toBeFocused()
  await expect(page.getByRole('dialog', { name: 'Выберите задачу' })).toHaveCount(0)
  const title = card.getByRole('button', { name: new RegExp(taskTitle) })
  await title.press('Enter')
  await expect(title).toBeFocused()
  await expect(pin).toHaveAttribute('aria-pressed', 'false')
  await expect(card.getByLabel(/звезда, реакций:/)).toBeVisible()

  await catalog.click()
  await expect(all.getByRole('button')).toHaveCount(10)
  await all.getByRole('button', { name: 'звезда' }).press('Enter')
  await expect(all).toBeHidden()
  await expect(pin).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(catalog).toBeFocused()
  await expect(pin).toHaveAttribute('aria-pressed', 'false')

  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    if (width < 768) {
      const nav = page.getByRole('navigation', { name: 'Мобильная навигация' })
      await expect(nav.getByRole('button')).toHaveText(['Спринт', 'Задачи', 'Команда', 'Ещё'])
      const filter = page.locator('.mobile-dock').getByRole('button', { name: 'Исполнители', exact: true })
      await expect(page.getByRole('banner').getByRole('button', { name: 'Реакции', exact: true })).toBeVisible()
      await expect(favorites.getByRole('button')).toHaveCount(5)
      const navBox = (await nav.boundingBox())!
      const reactionBox = (await catalog.boundingBox())!
      const filterBox = (await filter.boundingBox())!
      expect(navBox.x).toBeGreaterThan(0)
      expect(filterBox.x).toBeGreaterThan(navBox.x + navBox.width)
      expect(filterBox.height).toBe(filterBox.width)
      expect(filterBox.y).toBe(navBox.y)
      expect(navBox.y + navBox.height).toBeLessThan(900)
      await catalog.click()
      await expect(all.getByRole('button').nth(1)).toHaveAccessibleName('звезда')
      expect((await all.boundingBox())!.y).toBeGreaterThan(reactionBox.y)
      await page.keyboard.press('Escape')
      await expect(catalog).toBeFocused()
    } else {
      await expect(favorites.getByRole('button')).toHaveCount(5)
      for (const button of await favorites.getByRole('button').all()) {
        await button.click({ trial: true })
      }
    }
    await page.getByRole('button', { name: 'Следующая неделя' }).click({ trial: true })
    const search = page.getByRole('searchbox', { name: 'Поиск по задачам', exact: true })
    await search.click()
    await expect(search).toBeFocused()
    if (width >= 768) await favorites.getByRole('button', { name: 'звезда', exact: true }).click({ trial: true })
    await catalog.click({ trial: true })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    await page.keyboard.press('Escape')
  }
})

test('клик подхватывает реакцию, правый клик отменяет, левый добавляет на карточку', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'Проверка мыши')
  const seed = createSeed()
  const item = seed.items.find(task => task.title.startsWith('Автозаполнение реквизитов'))!
  expect((await page.request.post('/__test/reset', { data: seed })).ok()).toBeTruthy()
  await page.goto('/#/sprint')

  const card = page.locator('.task-card').filter({ hasText: item.title })
  const title = card.getByRole('button', { name: item.title, exact: true })
  const trigger = page.getByRole('button', { name: 'Реакции', exact: true })
  const catalog = page.getByRole('group', { name: 'Все реакции' })
  const star = catalog.getByRole('button', { name: 'звезда', exact: true })
  const preview = page.locator('.reaction-carry-preview')

  await trigger.click()
  await star.click()
  await expect(catalog).toBeHidden()
  await expect(page.getByRole('dialog', { name: 'Выберите задачу' })).toHaveCount(0)
  await expect(preview).toBeVisible()
  const initialPosition = await preview.boundingBox()
  await title.hover()
  await expect(card).toHaveClass(/item-drop-over/)
  expect(await preview.boundingBox()).not.toEqual(initialPosition)
  await title.click({ button: 'right' })
  await expect(preview).toHaveCount(0)
  await expect(card).not.toHaveClass(/item-drop-over/)
  await expect(card.getByLabel(/звезда, реакций:/)).toHaveCount(0)

  for (let attempt = 0; attempt < 2; attempt++) {
    await trigger.click()
    await star.click()
    await title.click()
    await expect(preview).toHaveCount(0)
    await expect(card.getByLabel('звезда, реакций: 1')).toBeVisible()
    await expect(page).toHaveURL(/#\/sprint$/)
  }

  await trigger.click()
  await catalog.getByRole('button', { name: 'молния', exact: true }).dragTo(card)
  await expect(card.getByLabel('молния, реакций: 1')).toBeVisible()
  await expect(preview).toHaveCount(0)
  await expect(card).not.toHaveClass(/item-drop-over/)
})

test('удержание и перенос эмодзи касанием добавляет реакцию на карточку один раз', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'mobile', 'Проверка сенсорного ввода')
  const seed = createSeed()
  const item = seed.items.find(task => task.title.startsWith('Автозаполнение реквизитов'))!
  expect((await page.request.post('/__test/reset', { data: seed })).ok()).toBeTruthy()
  await page.goto('/#/sprint')
  const card = page.locator('.task-card').filter({ hasText: item.title })
  const trigger = page.getByRole('button', { name: 'Реакции', exact: true })
  const catalog = page.getByRole('group', { name: 'Все реакции' })
  const preview = page.locator('.reaction-touch-preview')
  const picker = page.getByRole('dialog', { name: 'Выберите задачу' })
  const client = await context.newCDPSession(page)
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: true })

  async function drag() {
    const source = catalog.getByRole('button', { name: 'звезда', exact: true })
    const from = (await source.boundingBox())!
    const to = (await card.boundingBox())!
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x + from.width / 2, y: from.y + from.height / 2 }] })
    await expect(preview).toBeVisible()
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: to.x + to.width / 2, y: to.y + to.height / 2 }] })
    await expect(card).toHaveClass(/item-drop-over/)
  }

  await trigger.click()
  await drag()
  await client.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
  await expect(preview).toHaveCount(0)
  await expect(card).not.toHaveClass(/item-drop-over/)
  await expect(picker).toBeHidden()
  await expect(card.getByLabel(/звезда, реакций:/)).toHaveCount(0)

  for (let attempt = 0; attempt < 2; attempt++) {
    if (!(await catalog.isVisible())) await trigger.click()
    await drag()
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(preview).toHaveCount(0)
    await expect(catalog).toBeHidden()
    await expect(picker).toBeHidden()
    await expect(card.getByLabel('звезда, реакций: 1')).toBeVisible()
  }
  await expect.poll(async () => {
    const board: typeof seed = await (await page.request.get('/api/state')).json()
    return board.items.find(task => task.id === item.id)?.stickers.filter(sticker => sticker.sticker === 'star').length
  }).toBe(1)

  await trigger.click()
  const heart = (await catalog.getByRole('button', { name: 'сердце', exact: true }).boundingBox())!
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: heart.x + heart.width / 2, y: heart.y + heart.height / 2 }] })
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  const carry = page.locator('.reaction-carry-preview')
  await expect(carry).toBeVisible()
  await expect(picker).toHaveCount(0)
  const target = (await card.boundingBox())!
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: target.x + target.width / 2, y: target.y + target.height / 2 }] })
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(card.getByLabel('сердце, реакций: 1')).toBeVisible()
  await expect(carry).toHaveCount(0)
})
