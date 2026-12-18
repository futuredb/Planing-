import { expect, test, type Locator, type Page } from '@playwright/test'
import { showAssigneeFilters } from './assignee-filters'
import { openBoardSection } from './board-navigation'
import { createSeed } from '../src/seed'

function appearance(target: Element) {
  const { x, y, width, height } = target.getBoundingClientRect()
  const paint = [target, ...target.querySelectorAll(':scope > td')].map(element => {
    const style = getComputedStyle(element)
    return [style.outline, style.boxShadow, style.borderTop, style.borderRight, style.borderBottom, style.borderLeft]
  })
  return { x, y, width, height, paint }
}

async function dropWithoutJump(page: Page, source: Locator, target: Locator) {
  const transfer = await page.evaluateHandle(() => new DataTransfer())
  const drag = { dataTransfer: transfer }
  const before = await target.evaluate(appearance)
  await source.dispatchEvent('dragstart', drag)
  await target.dispatchEvent('dragenter', drag)
  await target.dispatchEvent('dragover', drag)
  await expect(target).toHaveClass(/item-drop-over/)
  expect(await target.evaluate(appearance)).toEqual(before)
  await target.dispatchEvent('dragleave', drag)
  await expect(target).not.toHaveClass(/item-drop-over/)
  expect(await target.evaluate(appearance)).toEqual(before)
  await target.dispatchEvent('dragenter', drag)
  await target.dispatchEvent('dragover', drag)
  await target.dispatchEvent('drop', drag)
  await source.dispatchEvent('dragend', drag)
  await expect(target).not.toHaveClass(/item-drop-over/)
  await transfer.dispose()
}

test('при переносе исполнителя или реакции карточки и строки сохраняют положение и обводку', async ({ page }) => {
  const response = await page.request.post('/__test/reset', { data: createSeed() })
  expect(response.ok()).toBeTruthy()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/#/sprint')
  const sprintTask = page.locator('.task-card').filter({ hasText: 'Автозаполнение реквизитов' })
  await expect(sprintTask).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await showAssigneeFilters(page)
  await dropWithoutJump(page, page.getByRole('button', { name: 'Фильтр по исполнителю: Лиля' }), sprintTask)
  await expect(sprintTask.locator('.owner-chip')).toHaveAccessibleName('Сменить исполнителя: Лиля')

  await openBoardSection(page, 'Задачи')
  if (page.viewportSize()!.width < 768) await page.getByRole('button', { name: 'Не разобрано', exact: true }).click()
  const matrixTask = page.locator('.matrix-card').filter({ hasText: 'Экспорт заявок' })
  await showAssigneeFilters(page)
  await dropWithoutJump(page, page.getByRole('button', { name: 'Фильтр по исполнителю: Лиля' }), matrixTask)
  await expect(matrixTask.locator('.owner-chip')).toHaveAccessibleName('Сменить исполнителя: Лиля')

  await page.getByRole('button', { name: 'Список', exact: true }).click()
  const row = page.getByRole('row').filter({ hasText: 'Экспорт заявок' })
  await page.getByRole('button', { name: 'Реакции', exact: true }).click()
  const star = page.getByRole('group', { name: 'Все реакции' }).getByRole('button', { name: 'звезда' })
  await dropWithoutJump(page, star, row)
  await expect(row.getByLabel(/звезда, реакций:/)).toHaveAttribute('aria-pressed', 'true')

  await page.getByRole('button', { name: 'Матрица', exact: true }).click()
  if (page.viewportSize()!.width < 768) await page.getByRole('button', { name: 'Входящие', exact: true }).click()
  const idea = page.locator('#matrix-column-inbox .matrix-card').first()
  await page.getByRole('button', { name: 'Реакции', exact: true }).click()
  await dropWithoutJump(page, star, idea)
  await expect(idea.getByLabel(/звезда, реакций:/)).toHaveAttribute('aria-pressed', 'true')
})

test('в бэклоге захват за имя назначает исполнителя в матрице и списке', async ({ page }) => {
  const board = createSeed()
  const task = board.items.find(item => item.lane === 'backlog' && !item.assigneeId)!
  expect((await page.request.post('/__test/reset', { data: board })).ok()).toBeTruthy()
  await page.goto('/')
  await openBoardSection(page, 'Задачи')
  if (page.viewportSize()!.width < 768) await page.getByRole('button', { name: 'Не разобрано', exact: true }).click()

  const filters = await showAssigneeFilters(page)
  const dasha = filters.getByRole('button', { name: 'Фильтр по исполнителю: Даша' })
  const matrixTask = page.locator('.matrix-card').filter({ hasText: task.title })
  await dasha.getByText('Даша', { exact: true }).dragTo(matrixTask)
  await expect(matrixTask.locator('.owner-chip')).toHaveAccessibleName('Сменить исполнителя: Даша')
  await expect(dasha).toHaveAttribute('aria-pressed', 'false')

  await dasha.click()
  await expect(page.locator('.matrix-card')).toHaveCount(1)
  await page.getByRole('button', { name: 'Список', exact: true }).click()
  const row = page.getByRole('row').filter({ hasText: task.title })
  await expect(row).toBeVisible()
  await showAssigneeFilters(page)
  await filters.getByText('Лиля', { exact: true }).dragTo(row)
  await expect(row).toHaveCount(0)
  await filters.getByRole('button', { name: 'Показать все задачи' }).click()
  await expect(row.locator('.owner-chip')).toHaveAccessibleName('Сменить исполнителя: Лиля')
  await expect.poll(async () => {
    const saved = await page.request.get('/api/state').then(response => response.json())
    return saved.items.find((item: { id: string }) => item.id === task.id).assigneeId
  }).toBe('m1')
})
