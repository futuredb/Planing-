import { expect, test } from '@playwright/test'
import { createSeed } from '../src/seed'
import { openCriterionSettings, openSettings, settingsSection } from './open-settings'

test('на телефоне настройки открывают список, дают вернуться из раздела и закрываются из него', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile')
  await page.setViewportSize({ width: 320, height: 740 })
  expect((await page.request.post('/__test/reset', { data: createSeed() })).ok()).toBeTruthy()
  await page.goto('/#/backlog')
  const route = page.url()
  const trigger = await openSettings(page)
  const dialog = page.getByRole('dialog', { name: 'Настройки', exact: true })
  const menu = dialog.getByRole('navigation', { name: 'Разделы настроек' })
  const close = dialog.getByRole('button', { name: 'Закрыть настройки' })
  const back = dialog.getByRole('button', { name: 'К разделам настроек' })
  const general = menu.getByRole('button', { name: 'Общие', exact: true })
  const criteria = settingsSection(page, 'Общие').getByRole('region', { name: 'Критерии оценки' })

  await expect(menu.getByRole('button')).toHaveText(['Общие', 'Кастомизация', 'Токены MCP'])
  await expect(close).toBeFocused()
  await expect(criteria).toBeHidden()
  await expect(back).toBeHidden()
  const sheet = (await dialog.boundingBox())!
  expect(sheet.x).toBe(0)
  expect(sheet.width).toBe(320)
  expect(sheet.y).toBeGreaterThan(0)
  expect(sheet.y + sheet.height).toBe(740)
  expect(sheet.height).toBeGreaterThan(740 * 0.9)
  await expect(dialog).toHaveCSS('border-bottom-left-radius', '0px')
  const outerRadius = Number.parseFloat(await general.evaluate(row => getComputedStyle(row).borderTopLeftRadius))
  const innerRadius = Number.parseFloat(await general.evaluate(row => getComputedStyle(row).borderBottomLeftRadius))
  expect(outerRadius).toBeGreaterThan(innerRadius)
  expect(await dialog.evaluate(sheet => sheet.getAnimations().length)).toBe(0)

  await general.press('Enter')
  await expect(dialog.getByRole('heading', { name: 'Общие', exact: true })).toBeFocused()
  await expect(menu).toBeHidden()
  await criteria.getByRole('button', { name: 'Добавить критерий' }).click()
  const draft = criteria.getByRole('form', { name: 'Новый критерий' }).getByRole('textbox', { name: 'Название' })
  await draft.fill('Черновик критерия')
  await back.click()
  await expect(general).toBeFocused()
  await general.click()
  await expect(draft).toHaveValue('Черновик критерия')
  await close.click()
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()
  await expect(page).toHaveURL(route)
  await openSettings(page)
  await expect(menu).toBeVisible()
})

test('кнопки критерия на телефоне остаются рядом на любой строке', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile')
  await page.setViewportSize({ width: 320, height: 740 })
  expect((await page.request.post('/__test/reset', { data: createSeed() })).ok()).toBeTruthy()
  await page.goto('/#/backlog')

  const criteria = await openCriterionSettings(page)
  const heading = criteria.getByRole('heading', { name: 'Критерии оценки' })
  const add = criteria.getByRole('button', { name: 'Добавить критерий' })
  const row = criteria.getByRole('form', { name: 'Критерий «Охват»' })
  const name = row.getByRole('textbox', { name: 'Название' })
  const maximum = row.getByRole('spinbutton', { name: 'Максимум баллов' })
  const save = row.getByRole('button', { name: 'Сохранить критерий' })
  const remove = row.getByRole('button', { name: 'Удалить критерий «Охват»' })
  await expect(add).toHaveText('Добавить')
  await page.evaluate(() => document.fonts.ready)

  for (const width of [320, 393]) {
    await page.setViewportSize({ width, height: 740 })
    const [title, addButton, nameField, maximumField, saveButton, removeButton] = await Promise.all(
      [heading, add, name, maximum, save, remove].map(control => control.boundingBox().then(box => box!)),
    )
    expect(title.y + title.height / 2).toBeCloseTo(addButton.y + addButton.height / 2, 0)
    expect(addButton.height).toBeGreaterThanOrEqual(44)
    expect(saveButton.height).toBeGreaterThanOrEqual(44)
    expect(removeButton.width).toBeGreaterThanOrEqual(44)
    expect(removeButton.height).toBeGreaterThanOrEqual(44)
    expect(saveButton.y).toBe(removeButton.y)
    const actionGap = removeButton.x - saveButton.x - saveButton.width
    expect(actionGap).toBeGreaterThanOrEqual(4)
    expect(actionGap).toBeLessThanOrEqual(12)
    expect(removeButton.x + removeButton.width).toBeLessThanOrEqual(width)
    expect(nameField.y).toBe(maximumField.y)
    if (width === 320) expect(saveButton.y).toBeGreaterThanOrEqual(nameField.y + nameField.height)
    else expect(saveButton.y).toBe(nameField.y)
  }
})

test('поиск спринта на телефоне сохраняет запрос при смене периода', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile')
  await page.setViewportSize({ width: 320, height: 740 })
  await page.clock.setFixedTime(new Date(2026, 11, 24, 12))
  const current = '2026-12-21'
  const next = '2026-12-28'
  const board = createSeed()
  const sprint = board.sprints[0]
  const task = board.items.find(item => item.lane === 'todo')!
  board.sprints = [current, next].map(weekStart => ({ ...sprint, id: weekStart, weekStart }))
  board.items = [
    { ...task, id: 'search-current', title: 'Отчёт за текущую неделю', sprintId: current },
    { ...task, id: 'search-next', title: 'Отчёт за следующую неделю', sprintId: next },
    { ...task, id: 'search-backlog', title: 'Отчёт без спринта', lane: 'backlog', sprintId: null },
  ]
  board.comments = []
  expect((await page.request.post('/__test/reset', { data: board })).ok()).toBeTruthy()
  await page.goto('/#/sprint')

  const period = page.getByRole('group', { name: 'Выбор недели' })
  const previous = period.getByRole('button', { name: 'Предыдущая неделя' })
  const following = period.getByRole('button', { name: 'Следующая неделя' })
  const input = period.getByRole('searchbox', { name: 'Поиск по задачам' })
  const heading = page.getByRole('banner').getByRole('heading', { name: 'Спринт', exact: true })
  await expect(input).toHaveAttribute('placeholder', '21 дек – 27 дек')
  await expect(period.getByRole('button')).toHaveCount(2)
  await expect(heading).toHaveAttribute('aria-current', 'true')
  await expect(page.locator('.week-goal-summary .sprint-name')).not.toHaveAttribute('data-live')
  const arrowPositions = () => Promise.all([previous.boundingBox(), following.boundingBox()])
  const [left, right] = await arrowPositions()
  const field = (await input.boundingBox())!
  expect(left!.x + left!.width).toBeLessThan(field.x)
  expect(field.x + field.width).toBeLessThan(right!.x)
  expect(left!.y).toBe(right!.y)
  expect(field.y).toBe(left!.y)

  await input.fill('отчёт')
  const results = page.locator('.search-results')
  const status = page.getByRole('main').getByRole('status')
  await expect(results.getByRole('button')).toHaveCount(1)
  await expect(results).toContainText('Отчёт за текущую неделю')
  await following.click()
  await expect(input).toHaveValue('отчёт')
  await expect(status).toContainText('28 дек – 03 янв')
  await expect(heading).not.toHaveAttribute('aria-current')
  await expect(page.getByRole('button', { name: 'Вернуться к текущей неделе' })).toHaveCount(0)
  await expect(results.getByRole('button')).toHaveCount(1)
  await expect(results).toContainText('Отчёт за следующую неделю')
  expect(await arrowPositions()).toEqual([left, right])

  await previous.click()
  await expect(heading).toHaveAttribute('aria-current', 'true')
  await expect(input).toHaveValue('отчёт')
  await expect(results).toContainText('Отчёт за текущую неделю')
  await input.press('Escape')
  await expect(input).toHaveValue('')
  await previous.click()
  await expect(input).toHaveAttribute('placeholder', '14 дек – 20 дек')
  expect(await arrowPositions()).toEqual([left, right])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('на телефоне спринт закрывается кнопкой справа от колонок', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile')
  await page.setViewportSize({ width: 320, height: 740 })
  const state = createSeed()
  const [week, nextWeek] = state.sprints
  const unfinished = state.items.find(item => item.sprintId === week.id && item.lane === 'doing')!
  state.items.push({ ...unfinished, id: 'done-before-close', lane: 'done' })
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBe(true)
  await page.goto(`/#/sprint/${week.id}`)

  const row = page.locator('.sprint-page .lane-tab-bar')
  const tabs = row.getByRole('group', { name: 'Колонки спринта' })
  const close = row.getByRole('button', { name: 'Закрыть спринт', exact: true })
  await expect(close).toBeInViewport({ ratio: 1 })
  await expect(tabs.getByRole('button')).toHaveCount(3)
  await expect(page.getByRole('button', { name: 'Закрыть спринт', exact: true })).toHaveCount(1)
  const button = (await close.boundingBox())!
  const segments = (await tabs.boundingBox())!
  expect(button.width).toBe(button.height)
  expect(button.height).toBeGreaterThanOrEqual(44)
  expect(button.y).toBe(segments.y)
  expect(button.height).toBe(segments.height)
  expect(button.x).toBeGreaterThan(segments.x + segments.width)

  await close.click()
  const dialog = page.getByRole('alertdialog', { name: 'Закрыть этот спринт?' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Закрыть спринт', exact: true }).click()
  await expect(dialog).toBeHidden()
  const closed = row.getByRole('img', { name: 'Спринт закрыт', exact: true })
  await expect(closed).toBeVisible()
  await expect(close).toHaveCount(0)
  await expect.poll(async () => {
    const saved: typeof state = await page.request.get('/api/state').then(response => response.json())
    return {
      closed: saved.sprints.find(sprint => sprint.id === week.id)?.closed,
      archivedLane: saved.items.find(item => item.id === 'done-before-close')?.lane,
      unfinished: saved.items.find(item => item.id === unfinished.id),
    }
  }).toMatchObject({ closed: true, archivedLane: 'archive', unfinished: { lane: 'todo', sprintId: nextWeek.id } })
  await page.reload()
  await expect(closed).toBeVisible()
})

test('нижнее меню открывает разделы, колонки переключаются и листаются внутри экрана', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'mobile')
  await page.setViewportSize({ width: 320, height: 740 })
  expect((await page.request.post('/__test/reset', { data: createSeed() })).ok()).toBeTruthy()
  await page.goto('/')

  const menu = page.getByRole('navigation', { name: 'Мобильная навигация' })
  await expect(menu.getByRole('button')).toHaveText(['Спринт', 'Задачи', 'Команда', 'Ещё'])
  await expect(menu.getByRole('button', { name: 'Спринт', exact: true })).toHaveAttribute('aria-current', 'page')
  const sprintTabs = page.getByRole('main').locator('.lane-tabs')
  await expect(sprintTabs.getByRole('button')).toHaveCount(3)
  const doing = sprintTabs.getByRole('button', { name: /^В работе/ })
  await doing.click()
  await expect(doing).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('[data-lane="doing"]')).toHaveAttribute('data-lane-selected', 'true')
  await page.getByRole('button', { name: 'Следующая неделя' }).click()
  const week = new URL(page.url()).hash.split('/')[2]

  await menu.getByRole('button', { name: 'Задачи' }).click()
  await expect(page).toHaveURL(new RegExp(`/backlog/${week}$`))
  const matrix = page.getByRole('main').getByRole('complementary', { name: 'Сводка по колонкам' })
  const scrollport = matrix.locator('[data-lane-shortcuts]')
  const inbox = matrix.getByRole('button', { name: 'Входящие', exact: true })
  const unassigned = matrix.getByRole('button', { name: 'Не разобрано', exact: true })
  await expect(matrix.getByRole('button', { name: 'Массовая переоценка' })).toHaveCount(0)
  const addColumn = (await matrix.getByRole('button', { name: 'Добавить колонку' }).boundingBox())!
  const segments = (await scrollport.boundingBox())!
  expect(addColumn.width).toBe(addColumn.height)
  expect(addColumn.height).toBe(segments.height)
  expect(addColumn.x).toBeGreaterThan(segments.x + segments.width)
  await expect(matrix.locator('.matrix-shortcut-title:visible')).toHaveText(['Входящие'])
  await expect(unassigned).toBeVisible()
  await expect(unassigned.locator('.matrix-shortcut-count')).toBeHidden()
  expect(await scrollport.evaluate(node => node.scrollWidth - node.clientWidth)).toBeGreaterThan(0)
  const strip = (await scrollport.boundingBox())!
  const touch = await context.newCDPSession(page)
  const y = strip.y + strip.height / 2
  const x = strip.x + strip.width - 12
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  for (const distance of [25, 55, 85, 115]) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - distance, y }] })
  }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect.poll(() => scrollport.evaluate(node => node.scrollLeft)).toBeGreaterThan(0)
  const last = matrix.getByRole('button', { name: 'Нужно прояснить', exact: true })
  await last.click()
  await expect(last).toHaveAttribute('aria-pressed', 'true')
  await expect(matrix.locator('.matrix-shortcut-title:visible')).toHaveText(['Нужно прояснить'])
  await expect(inbox.locator('.matrix-shortcut-count')).toBeHidden()
  await expect(page.locator('[data-lane="need-clarify"]')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)

  await menu.getByRole('button', { name: 'Команда' }).click()
  await expect(page.getByRole('heading', { name: 'Команда', exact: true })).toBeVisible()
  await menu.getByRole('button', { name: 'Ещё' }).click()
  await menu.getByRole('button', { name: 'Архив' }).click()
  await expect(page.getByRole('heading', { name: 'Архив', exact: true })).toBeVisible()
  await menu.getByRole('button', { name: 'Спринт', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/sprint/${week}$`))
  await expect(sprintTabs).toBeVisible()
})
