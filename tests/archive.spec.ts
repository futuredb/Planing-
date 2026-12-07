import { expect, test, type Page } from '@playwright/test'
import { openBoardSection } from './board-navigation'
import { createSeed } from '../src/seed'

async function openArchive(page: Page) {
  await openBoardSection(page, 'Архив')
  await expect(page.getByRole('heading', { name: 'Архив', exact: true })).toBeVisible()
}

async function seedArchive(page: Page) {
  const state = createSeed()
  const [parent, part, last] = state.items
  const day = new Date('2026-11-30T12:00:00').getTime()
  parent.title = 'Обновить форму'
  part.title = 'Проверить письмо'
  part.parentId = parent.id
  last.title = 'Исправить подсказку'
  for (const item of [parent, part, last]) {
    item.lane = 'archive'
    item.sprintId = null
    item.archivedAt = day
  }
  part.archivedAt = day + 1
  last.archivedAt = null
  last.createdAt = day - 86_400_000
  const reset = await page.request.post('/__test/reset', { data: state })
  expect(reset.ok()).toBeTruthy()
  await page.goto('/')
  await openArchive(page)
  return { parent, part, last }
}

test('архив группирует задачи по дате и ведёт к восстановленной подзадаче', async ({ page }) => {
  const { parent, part, last } = await seedArchive(page)
  const archive = page.getByRole('region', { name: 'Архив', exact: true })
  const days = archive.getByRole('heading', { level: 2 })
  await expect(days).toHaveText([/30 ноября/, /29 ноября/])
  const rows = archive.getByRole('listitem')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0)).toContainText(part.title)
  await expect(rows.nth(1)).toContainText(parent.title)
  await expect(rows.nth(2)).toContainText(last.title)
  await expect(rows.first().locator('.task-number')).toHaveText(/^#\d+$/)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  const main = (await page.getByRole('main').boundingBox())!
  const cards = await rows.evaluateAll(items => items.map(item => item.getBoundingClientRect().toJSON()))
  for (const [index, card] of cards.entries()) {
    expect(card.x + card.width / 2).toBeCloseTo(main.x + main.width / 2, 0)
    if (index > 0) expect(card.top).toBeGreaterThan(cards[index - 1].bottom)
  }

  const restore = rows.first().getByRole('button', { name: /Вернуть в задачи/ })
  await restore.focus()
  await restore.press('Enter')
  const notifications = page.getByRole('region', { name: 'Уведомления' })
  await expect(archive).toBeFocused()
  await expect(archive.getByText('Подзадача восстановлена', { exact: false })).toHaveCount(0)
  await notifications.getByRole('button', { name: 'Открыть родительскую задачу' }).click()
  const drawer = page.getByRole('main', { name: `Задача: ${parent.title}` })
  const relations = drawer.getByRole('region', { name: 'Связанные задачи' })
  await expect(relations.getByRole('button', { name: 'Добавить связь' })).toBeFocused()
  const child = relations.getByRole('button', { name: part.title, exact: true })
  await expect(child).toHaveAccessibleDescription('Часть задачи')
  await child.click()
  await expect(page.getByRole('main', { name: `Задача: ${part.title}` })).toBeVisible()
  await page.reload()
  await page.goto('/#/archive')
  await expect(archive.getByRole('listitem')).toHaveCount(2)
  const saved = await page.request.get('/api/state').then(response => response.json())
  expect(saved.items.find((item: { id: string }) => item.id === part.id)).toMatchObject({
    lane: 'backlog', parentId: parent.id, sprintId: null, archivedAt: null,
  })
})

test('восстановление из архива сообщает об отказе и успехе через уведомления', async ({ page }) => {
  const { last } = await seedArchive(page)
  await page.route('**/api/items/*/move', route => route.fulfill({ status: 503, body: '{}' }))
  await page.request.post('/__test/control', { data: { rejectWrites: true } })
  await page.getByRole('button', { name: `Вернуть в задачи: ${last.title}`, exact: true }).click()
  const notifications = page.getByRole('region', { name: 'Уведомления' })
  await expect(notifications.getByRole('alert')).toHaveText('Не удалось сохранить изменения доски.')
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0)
  await expect(notifications.getByText('Тестовый отказ записи')).toBeHidden()
  await notifications.getByText('Подробности').click()
  await expect(notifications.getByText('Тестовый отказ записи')).toBeVisible()
  await expect(notifications.getByText('В списке задач', { exact: false })).toHaveCount(0)

  await page.request.post('/__test/control', { data: { rejectWrites: false, failWrites: true } })
  await notifications.getByRole('button', { name: 'Повторить' }).click()
  await expect(notifications.getByRole('status')).toContainText('Повторяем подключение')
  await page.request.post('/__test/control', { data: { failWrites: false } })
  await expect(notifications.getByRole('status')).toHaveText(`В списке задач · ${last.title}`)
  await notifications.getByRole('button', { name: 'Открыть задачу' }).click()
  await expect(page.getByRole('main', { name: `Задача: ${last.title}` })).toBeVisible()
})

test('меню реакций возвращает клавиатурный фокус к кнопке', async ({ page }) => {
  await seedArchive(page)
  const trigger = page.getByRole('button', { name: 'Добавить реакцию' }).first()
  const menu = page.getByRole('menu', { name: 'Выберите реакцию' })

  await trigger.press('Enter')
  await page.keyboard.press('Tab')
  await expect(menu.getByRole('menuitem').first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(trigger).toBeFocused()

  await trigger.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(menu).toBeHidden()
  await expect(trigger).toBeFocused()
  await expect(page.getByRole('listitem').first().locator('.reaction-chip[aria-pressed="true"]')).toHaveCount(1)
})
