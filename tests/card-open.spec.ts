import { expect, test, type Locator, type Page } from '@playwright/test'
import { openBoardSection } from './board-navigation'
import { createSeed } from '../src/seed'

async function openAndReturn(page: Page, card: Locator, click: () => Promise<void>) {
  const title = card.locator('.task-title')
  const drawer = page.getByRole('main', { name: `Задача: ${await title.textContent()}`, exact: true })
  await click()
  await expect(drawer).toBeVisible()
  await drawer.getByRole('button', { name: 'Назад' }).click()
  await expect(title).toBeFocused()
}

test('корпус карточки и строки открывает задачу, вложенные действия остаются независимыми', async ({ page }) => {
  const board = createSeed()
  board.items.push({ ...board.items[0], id: 'archived-card', lane: 'archive', archivedAt: Date.now() })
  expect((await page.request.post('/__test/reset', { data: board })).ok()).toBeTruthy()
  await page.goto('/#/sprint')
  const sprint = page.locator('.sprint-card-slot .task-card').first()
  await openAndReturn(page, sprint, () => sprint.locator('.task-preview').click())
  const actions = sprint.getByRole('button', { name: 'Действия с задачей' })
  await actions.click()
  await expect(sprint.locator('.action-menu')).toBeVisible()
  for (const reaction of [sprint.locator('.reaction-chip').last(), sprint.getByRole('button', { name: 'Добавить реакцию' })]) {
    const coveringButton = await reaction.evaluate(button => {
      const { x, y, width, height } = button.getBoundingClientRect()
      return Boolean(document.elementFromPoint(x + width / 2, y + height / 2)?.closest('.card-menu button'))
    })
    expect(coveringButton).toBe(true)
  }
  await expect(page.locator('.task-page')).toHaveCount(0)
  await actions.click()
  await openAndReturn(page, sprint, () => sprint.locator('.task-number').click())

  await openBoardSection(page, 'Задачи')
  const matrix = page.locator('.matrix-card').first()
  await openAndReturn(page, matrix, () => matrix.locator('.task-number').click())
  await page.getByRole('button', { name: 'Список', exact: true }).click()
  const row = page.locator('.backlog-table tbody tr').first()
  await openAndReturn(page, row, () => row.locator('.list-subject').click({ position: { x: 2, y: 2 } }))

  await openBoardSection(page, 'Задачи')
  await page.getByRole('button', { name: 'Матрица', exact: true }).click()
  const inbox = page.locator('#matrix-column-inbox .matrix-card').first()
  const description = inbox.locator('.task-preview')
  await description.scrollIntoViewIfNeeded()
  const rect = (await description.boundingBox())!
  // Dragging a kanban card now moves it. Select its description as text before testing the click guard.
  await description.evaluate(node => {
    const range = document.createRange()
    range.selectNodeContents(node)
    getSelection()?.removeAllRanges()
    getSelection()?.addRange(range)
    node.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
  expect(rect.width).toBeGreaterThan(0)
  await expect(page.locator('.task-page')).toHaveCount(0)
  await openAndReturn(page, inbox, () => inbox.click({ position: { x: 4, y: 4 } }))
  const reaction = inbox.getByRole('button', { name: 'Добавить реакцию' })
  await reaction.click()
  await inbox.getByRole('menuitem', { name: 'сердце', exact: true }).click()
  await expect(inbox.getByRole('button', { name: 'сердце, реакций: 1' })).toBeVisible()
  await expect(page.locator('.task-page')).toHaveCount(0)

  await openBoardSection(page, 'Архив')
  const archived = page.locator('.archive-list .task-card').first()
  await openAndReturn(page, archived, () => archived.locator('.task-preview').click())
  await archived.getByRole('button', { name: /Вернуть в задачи/ }).click()
  await expect(archived).toHaveCount(0)
  await expect(page.locator('.task-page')).toHaveCount(0)
})
