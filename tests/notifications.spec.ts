import { expect, test, type Route } from '@playwright/test'
import { createSeed } from '../src/seed'
import { openBoardSection } from './board-navigation'

test('ошибка сохранения не меняет положение карточки, свойств и навигации', async ({ page }) => {
  const state = createSeed()
  const item = state.items[0]
  await page.request.post('/__test/reset', { data: state })
  await page.goto(`/#/backlog/${state.sprints[0].id}/task/${item.id}`)
  const main = page.locator('main.task-page')
  const title = main.getByRole('textbox', { name: 'Название задачи' })
  await expect(title).toHaveValue(item.title)
  await expect(main.getByRole('textbox', { name: 'Описание задачи' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const navigation = page.locator('#sidebar-navigation:visible, .mobile-nav:visible')
  const layout = [title, main.locator('.drawer-content'), main.locator('.task-properties'), navigation]
  const geometry = () => Promise.all(layout.map(locator => locator.boundingBox()))
  const before = await geometry()

  await page.request.post('/__test/control', { data: { rejectWrites: true } })
  const changedTitle = item.title.replace(/\S/, 'Я')
  await title.fill(changedTitle)
  const notifications = page.getByRole('region', { name: 'Уведомления' })
  await expect(notifications.getByRole('alert')).toHaveText('Не удалось сохранить изменения доски.')
  expect(await geometry()).toEqual(before)
  await expect(main.getByRole('alert')).toHaveCount(0)

  await openBoardSection(page, 'Команда')
  await expect(notifications.getByRole('alert')).toBeVisible()
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0)
  await page.request.post('/__test/control', { data: { rejectWrites: false } })
  await notifications.getByRole('button', { name: 'Повторить' }).click()
  await expect(notifications.getByRole('alert')).toHaveCount(0)
  await expect.poll(async () => {
    const saved: typeof state = await page.request.get('/api/state').then(response => response.json())
    return saved.items.find(entry => entry.id === item.id)?.title
  }).toBe(changedTitle)
})

test('уведомление о закрытом спринте не меняет положение канваса', async ({ page }) => {
  const state = createSeed()
  state.sprints[0].closed = true
  await page.request.post('/__test/reset', { data: state })
  await page.goto(`/#/sprint/${state.sprints[0].id}`)
  const canvas = page.locator('.sprint-page .kanban')
  await expect(canvas).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const notifications = page.getByRole('region', { name: 'Уведомления' })
  await expect(notifications.getByRole('status')).toContainText('Этот спринт закрыт.')
  const before = await canvas.boundingBox()
  await notifications.getByRole('button', { name: 'Скрыть сообщение' }).click()
  await expect(notifications.getByRole('status')).toHaveCount(0)
  expect(await canvas.boundingBox()).toEqual(before)
})

test('ошибка загрузки доски показывается через уведомления и допускает повтор', async ({ page }) => {
  await page.request.post('/__test/reset', { data: createSeed() })
  const failLoad = (route: Route) => route.fulfill({ status: 503, body: '' })
  await page.route('**/api/state', failLoad)
  await page.goto('/')
  const notifications = page.getByRole('region', { name: 'Уведомления' })
  await expect(notifications.getByRole('alert')).toHaveText('Не удалось загрузить доску. Проверьте соединение.')
  await page.unroute('**/api/state', failLoad)
  await notifications.getByRole('button', { name: 'Повторить' }).click()
  await expect(page.locator('.sprint-page .kanban')).toBeVisible()
  await expect(notifications.getByRole('alert')).toHaveCount(0)
})
