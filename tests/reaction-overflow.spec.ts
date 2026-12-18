import { test, expect, type Locator } from '@playwright/test'
import { openBoardSection } from './board-navigation'
import { createSeed } from '../src/seed'
import { STICKERS } from '../src/stickers'

test('реакции сворачиваются по доступной ширине и открываются наведением, нажатием и с клавиатуры', async ({ page }) => {
  const state = createSeed()
  const item = state.items.find(entry => entry.lane === 'inbox')!
  item.stickers = STICKERS.map(({ id }) => ({
    id: 'existing-' + id, sticker: id, by: 'm2', rot: 0, scale: 1, x: 0, y: 0,
  }))
  item.stickers.push({ ...item.stickers[0], id: 'second-heart', by: 'm3' })
  const backlogItem = state.items.find(entry => entry.lane === 'backlog')!
  backlogItem.stickers = item.stickers.map(sticker => ({ ...sticker, id: 'backlog-' + sticker.id }))
  const taskWithOneReaction = state.items.find(entry => entry.lane === 'backlog' && entry.id !== backlogItem.id)!
  taskWithOneReaction.stickers = [{ ...item.stickers[0], id: 'single-heart' }]
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBeTruthy()
  await page.setViewportSize({ width: 320, height: 840 })
  await page.goto('/')
  await openBoardSection(page, 'Задачи')
  const card = page.locator('#matrix-column-inbox .task-card').filter({ hasText: item.title })
  const trigger = card.getByRole('button', { name: /^Реакции задачи/ })
  const menu = card.getByRole('menu', { name: 'Выберите реакцию' })
  await expect(trigger).toBeVisible()
  await expect(card.getByRole('button', { name: /сердце, реакций/ })).toHaveCount(0)
  await trigger.hover()
  await expect(menu.getByRole('menuitem', { name: 'сердце, реакций: 2' })).toBeVisible()
  await expect(menu.getByRole('menuitem')).toHaveCount(10)
  const bounds = (await menu.boundingBox())!
  expect(bounds.height).toBeLessThan(220)
  expect(bounds.x).toBeGreaterThanOrEqual(0)
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(320)
  await page.mouse.move(0, 0)
  await expect(menu).toBeHidden()

  await trigger.press('Enter')
  await page.keyboard.press('Tab')
  await expect(menu.getByRole('menuitem').first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await trigger.click()
  await menu.getByRole('menuitem', { name: 'сердце, реакций: 2' }).click()
  await expect(menu).toBeHidden()
  await expect(trigger).toHaveAccessibleName('Реакции задачи: 12')
  await page.setViewportSize({ width: 568, height: 840 })
  await expect(card.getByRole('button', { name: 'сердце, реакций: 3' })).toBeVisible()
  await expect(card.getByRole('button', { name: 'Добавить реакцию' })).toBeVisible()

  await page.setViewportSize({ width: 320, height: 840 })
  await openBoardSection(page, 'Задачи')
  await page.getByRole('button', { name: 'Не разобрано', exact: true }).click()
  async function checkOverflow(task: Locator) {
    await task.getByRole('button', { name: /^Реакции задачи/ }).click()
    await expect(task.getByRole('menuitem', { name: 'сердце, реакций: 2' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  }
  await checkOverflow(page.locator('.matrix-card').filter({ hasText: backlogItem.title }))
  await page.getByRole('button', { name: 'Список', exact: true }).click()
  await checkOverflow(page.getByRole('row').filter({ hasText: backlogItem.title }))

  const row = page.getByRole('row').filter({ hasText: taskWithOneReaction.title })
  const add = row.getByRole('button', { name: 'Добавить реакцию' })
  const heart = row.getByRole('button', { name: 'сердце, реакций: 1' })
  const actions = row.getByRole('button', { name: 'Действия с задачей' })
  await expect(heart).toBeVisible()
  const [addBox, heartBox, actionsBox] = await Promise.all([add, heart, actions].map(button => button.boundingBox()))
  expect(addBox!.x + addBox!.width).toBeLessThan(heartBox!.x)
  expect(actionsBox!.x - heartBox!.x - heartBox!.width).toBeGreaterThanOrEqual(12)

  await add.press('Enter')
  await page.keyboard.press('Tab')
  await expect(row.getByRole('menuitem').first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(add).toBeFocused()
})
