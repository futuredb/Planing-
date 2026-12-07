import { expect, test } from '@playwright/test'
import { createSeed } from '../src/seed'
import { showAssigneeFilters } from './assignee-filters'
import { useQuickTaskCreation } from './open-settings'
import { returnAfterMobileCreation, taskSubmit } from './task-composer'
import { selectTaskSection } from './task-sections'

test.beforeEach(async ({ page }) => {
  const state = createSeed()
  const base = { ...state.items[0], lane: 'backlog' as const, sprintId: null, parentId: null,
    placedWithoutScore: true, number: undefined, scores: {} }
  state.items = [
    { ...base, id: 'list-high', title: 'Проверить выгрузку', matrixBucket: 'take-next', priorityScore: 8, assigneeId: 'm1' },
    { ...base, id: 'list-low', title: 'Обновить правила', matrixBucket: 'take-next', priorityScore: 2, assigneeId: 'm2' },
    { ...base, id: 'list-unscored', title: 'Уточнить сроки', matrixBucket: 'need-clarify', priorityScore: undefined, assigneeId: 'm1' },
  ]
  state.comments = []
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBe(true)
})

test('поиск и исполнитель общие, колонки и оценка фильтруют только список', async ({ page }) => {
  await page.goto('/#/backlog')
  const modes = page.getByRole('group', { name: 'Вид задач' })
  const matrix = page.getByRole('button', { name: 'Матрица', exact: true })
  const list = page.getByRole('button', { name: 'Список', exact: true })
  const mobile = page.viewportSize()!.width < 768
  if (mobile) {
    await list.press('Enter')
    await expect(matrix).toBeFocused()
  } else {
    await matrix.press('ArrowLeft')
    await expect(list).toBeFocused()
    await expect(list).toHaveAttribute('aria-pressed', 'true')
  }

  const columns = page.getByRole('button', { name: 'Фильтр · Колонки' })
  const score = page.getByRole('button', { name: 'Фильтр · Оценка' })
  const add = page.getByRole('button', { name: 'Добавить задачу', exact: true })
  const details = page.getByRole('group', { name: 'Фильтры задач' }).getByRole('button', { name: 'Подробно' })
  const [columnsBox, scoreBox, addBox] = await Promise.all([columns, score, add].map(control => control.boundingBox()))
  expect(columnsBox!.x + columnsBox!.width).toBeLessThan(scoreBox!.x)
  expect(scoreBox!.x + scoreBox!.width).toBeLessThan(addBox!.x)
  expect(columnsBox!.y).toBe(addBox!.y)
  expect(scoreBox!.y).toBe(addBox!.y)
  if (!mobile) {
    const detailsBox = (await details.boundingBox())!
    expect(detailsBox.x + detailsBox.width).toBeLessThan(columnsBox!.x)
    expect(detailsBox.y).toBe(columnsBox!.y)
    const viewsBox = (await modes.boundingBox())!
    const people = (await page.getByRole('button', { name: 'Показать все задачи' }).boundingBox())!
    expect(viewsBox.x + viewsBox.width).toBeLessThan(people.x)
    expect(people.x + people.width).toBeLessThan(columnsBox!.x)
    expect(viewsBox.y + viewsBox.height / 2).toBeCloseTo(addBox!.y + addBox!.height / 2, 0)
  }

  const titles = page.getByRole('table').locator('.task-title')
  await expect(titles).toHaveText(['Проверить выгрузку', 'Обновить правила', 'Уточнить сроки'])
  const criteria = page.getByRole('table').locator('thead .list-criterion-heading')
  await expect(criteria).toHaveCount(0)
  if (mobile) {
    await expect(details).toHaveCount(0)
    await expect(page.locator('.backlog-table tbody .list-criterion, .backlog-table tbody .list-unified-score')).toHaveCount(0)
  } else {
    const stageHeading = page.getByRole('columnheader', { name: 'Колонка' })
    const shortHeading = (await stageHeading.boundingBox())!
    const shortRow = (await titles.first().boundingBox())!
    await expect(details).toHaveAttribute('aria-pressed', 'false')
    await details.click()
    await expect(details).toHaveAttribute('aria-pressed', 'true')
    await expect(criteria.first()).toHaveText('Охват')
    await expect(page.getByRole('table').getByRole('button', { name: 'Охват: 0', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Добавить критерий' })).toHaveCount(0)
    expect(await stageHeading.boundingBox()).toMatchObject({ y: shortHeading.y, height: shortHeading.height })
    expect(await titles.first().boundingBox()).toMatchObject({ y: shortRow.y })
    await details.click()
    await expect(details).toHaveAttribute('aria-pressed', 'false')
    await expect(criteria).toHaveCount(0)
  }
  const sort = page.getByRole('button', { name: 'Сортировка задач', exact: true })
  if (await sort.isVisible()) {
    await expect(page.getByRole('group', { name: 'Сортировка задач' })).toBeHidden()
    await sort.click()
    await page.getByRole('group', { name: 'Сортировка задач' }).getByRole('button', { name: 'Приоритет' }).click()
  } else {
    await page.getByRole('columnheader', { name: 'Приоритет' }).getByRole('button').click()
  }
  await expect(titles).toHaveText(['Обновить правила', 'Проверить выгрузку', 'Уточнить сроки'])

  await columns.click()
  await page.getByRole('checkbox', { name: 'Берём следующим' }).check()
  await page.getByRole('checkbox', { name: 'Нужно прояснить' }).check()
  await page.keyboard.press('Escape')
  const assignees = await showAssigneeFilters(page)
  await assignees.getByRole('button', { name: 'Фильтр по исполнителю: Лиля' }).click()
  await expect(titles).toHaveText(['Проверить выгрузку', 'Уточнить сроки'])

  await columns.click()
  await page.getByRole('checkbox', { name: 'Берём следующим' }).uncheck()
  await page.keyboard.press('Escape')
  await score.click()
  await page.getByRole('checkbox', { name: 'Без оценки' }).check()
  await page.keyboard.press('Escape')
  await expect(titles).toHaveText(['Уточнить сроки'])
  if (mobile) {
    await matrix.press('Enter')
    await expect(list).toBeFocused()
  } else {
    await list.press('ArrowRight')
    await expect(matrix).toBeFocused()
  }
  await expect(columns).toHaveCount(0)
  await expect(score).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'Фильтры задач' })).toHaveCount(0)
  if (mobile) await page.locator('[data-drop-lane="take-next"]').click()
  await expect(page.locator('#matrix-column-take-next .task-title')).toHaveText(['Проверить выгрузку'])

  const query = page.getByRole('searchbox', { name: 'Поиск по задачам' })
  if (!mobile) {
    const title = page.getByRole('banner').getByRole('heading', { name: 'Задачи' })
    const [titleBox, searchBox, viewsBox] = await Promise.all([title, query, modes].map(control => control.boundingBox()))
    const allAssignees = (await page.getByRole('button', { name: 'Показать все задачи' }).boundingBox())!
    expect(titleBox!.x + titleBox!.width).toBeLessThan(searchBox!.x)
    expect(titleBox!.y + titleBox!.height / 2).toBeCloseTo(searchBox!.y + searchBox!.height / 2, 0)
    expect(viewsBox!.x + viewsBox!.width).toBeLessThan(allAssignees.x)
  }
  await query.fill('выгрузку')
  await expect(page.locator('.backlog-matrix .task-title')).toHaveText(['Проверить выгрузку'])
  if (mobile) {
    await page.locator('[data-drop-lane="need-clarify"]').click()
    await expect(page.locator('.backlog-matrix .task-title')).toHaveCount(0)
  }
  await list.click()
  await expect(query).toHaveValue('выгрузку')
  await expect(page.getByText('Нет задач по выбранным фильтрам.', { exact: true })).toBeVisible()
  await expect(columns).toHaveAccessibleDescription('Нужно прояснить')
  await expect(score).toHaveAccessibleDescription('Без оценки')
  await expect(page.getByRole('status', { name: '0 из 3 задач' })).toHaveClass('sr-only')
  await page.getByRole('button', { name: 'Сбросить', exact: true }).click()
  await expect(query).toBeFocused()
  await expect(titles).toHaveText(['Обновить правила', 'Проверить выгрузку', 'Уточнить сроки'])

  await page.goto('/#/backlog?q=' + encodeURIComponent('Проверить выгрузку'))
  await expect(page.locator('.search-results')).toContainText('Проверить выгрузку')
  await query.press('Escape')
  await expect(query).toBeFocused()
})

test('задачу можно перенести и создать в колонке из списка', async ({ page }) => {
  await useQuickTaskCreation(page)
  await page.goto('/#/backlog')
  const list = page.getByRole('button', { name: 'Список', exact: true })
  const matrix = page.getByRole('button', { name: 'Матрица', exact: true })
  await list.click()
  const row = page.getByRole('row').filter({ hasText: 'Проверить выгрузку' })
  await row.getByRole('combobox', { name: 'Колонка: Берём следующим' }).click()
  await page.getByRole('option', { name: 'Нужно прояснить', exact: true }).click()
  await expect(row.getByRole('combobox', { name: 'Колонка: Нужно прояснить' })).toBeVisible()

  await page.getByRole('button', { name: 'Фильтр · Колонки' }).click()
  await page.getByRole('checkbox', { name: 'Нужно прояснить' }).check()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Добавить задачу', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Новая задача' })
  const mobile = page.viewportSize()!.width < 768
  if (mobile) await dialog.getByRole('tab', { name: 'Свойства' }).click()
  await expect(dialog.getByRole('combobox', { name: 'Колонка' })).toHaveText('Нужно прояснить')
  if (mobile) await dialog.getByRole('tab', { name: 'Задача' }).click()
  await dialog.getByRole('textbox', { name: 'Название задачи' }).fill('Собрать вопросы')
  await taskSubmit(page).click()
  await returnAfterMobileCreation(page)
  const created = page.getByRole('table').getByRole('button', { name: 'Собрать вопросы', exact: true })
  await expect(created).toBeVisible()
  if (!mobile) {
    await expect(list).toHaveAttribute('aria-pressed', 'true')
    await expect(created).toBeFocused()
  }
  await matrix.click()
  if (page.viewportSize()!.width < 768) await page.locator('[data-drop-lane="need-clarify"]').click()
  const column = page.locator('#matrix-column-need-clarify')
  await expect(column.getByRole('button', { name: 'Проверить выгрузку', exact: true })).toBeVisible()
  await expect(column.getByRole('button', { name: 'Собрать вопросы', exact: true })).toBeVisible()
})

test('во «Входящие» можно перенести задачу из свойств и из списка', async ({ page }) => {
  await page.goto('/#/backlog')
  const list = page.getByRole('button', { name: 'Список', exact: true })
  await list.click()
  await page.getByRole('table').getByRole('button', { name: 'Проверить выгрузку', exact: true }).click()
  await selectTaskSection(page, 'Свойства')
  const task = page.getByRole('main', { name: 'Задача: Проверить выгрузку' })
  const column = task.getByRole('combobox', { name: 'Колонка' })
  await column.click()
  await page.getByRole('option', { name: 'Входящие', exact: true }).click()
  await expect(column).toHaveText('Входящие')
  await expect(task.getByRole('combobox', { name: 'Статус' })).toHaveText('Входящие')

  const savedTask = async (id: string) => {
    const state: ReturnType<typeof createSeed> = await page.request.get('/api/state').then(response => response.json())
    return state.items.find(item => item.id === id)
  }
  await expect.poll(() => savedTask('list-high')).toMatchObject({
    lane: 'inbox', matrixBucket: null, sprintId: null, priorityScore: 8, assigneeId: 'm1',
  })

  await page.goto('/#/backlog')
  const row = page.getByRole('row').filter({ hasText: 'Уточнить сроки' })
  await row.getByRole('combobox', { name: 'Колонка: Нужно прояснить' }).click()
  await page.getByRole('option', { name: 'Входящие', exact: true }).click()
  await expect(row.getByRole('combobox', { name: 'Колонка: Входящие' })).toBeVisible()
  await expect.poll(() => savedTask('list-unscored')).toMatchObject({ lane: 'inbox', matrixBucket: null, sprintId: null })

  await page.reload()
  const inbox = page.locator('#matrix-column-inbox')
  await expect(inbox.getByRole('button', { name: 'Проверить выгрузку', exact: true })).toBeVisible()
  await expect(inbox.getByRole('button', { name: 'Уточнить сроки', exact: true })).toBeVisible()
})
