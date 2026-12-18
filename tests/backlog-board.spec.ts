import { expect, test, type Locator, type Page } from '@playwright/test'
import { showAssigneeFilters } from './assignee-filters'
import { shiftMonday } from '../src/dates'
import { createSeed } from '../src/seed'
import type { AppState, MatrixBucket } from '../src/types'
import { selectTaskSection } from './task-sections'

const isMobile = (page: Page) => page.viewportSize()!.width < 768

async function selectMobileColumn(page: Page, lane: string) {
  if (isMobile(page)) await page.locator(`[data-drop-lane="${lane}"]`).click()
}

async function openMatrix(page: Page) {
  const state = createSeed()
  const makeTask = (id: string, score: number, bucket: MatrixBucket | null) => ({
    ...state.items[0], id, title: id, lane: 'backlog' as const, sprintId: null, parentId: null,
    matrixBucket: bucket, priorityScore: score, number: undefined,
  })
  state.items.push(
    makeTask('Без оценки', 0, null), makeTask('Средняя', 5, 'take-next'),
    makeTask('Высокая', 8, 'research-next'), makeTask('Низкая', 2, 'research-next'),
  )
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBeTruthy()
  await page.goto('/')
  await page.getByRole('button', { name: 'Задачи', exact: true }).click()
  await expect(page.locator('.backlog-matrix')).toBeVisible()
}

async function createColumn(page: Page, title: string) {
  await page.getByRole('button', { name: 'Добавить колонку', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Новая колонка' })
  await dialog.getByLabel('Название').fill(title)
  await dialog.getByRole('button', { name: 'Создать' }).click()
  await expect(dialog).toHaveCount(0)
}

test('на широком экране прокрутка обрезает карточки у края панели задач', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop')
  await page.setViewportSize({ width: 1920, height: 900 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await openMatrix(page)

  const firstCard = page.locator('#matrix-column-inbox .matrix-card').first()
  await expect(firstCard).toBeVisible()
  const edges = await firstCard.evaluate(card => {
    const board = card.closest('.board')!
    const panel = card.closest('.app-main')!.getBoundingClientRect()
    board.scrollLeft = card.clientWidth / 2
    const bounds = card.getBoundingClientRect()
    const y = bounds.top + bounds.height / 2
    return {
      panel: panel.left,
      board: board.getBoundingClientRect().left,
      insidePanel: card.contains(document.elementFromPoint(panel.left + 2, y)),
      outsidePanel: card.contains(document.elementFromPoint(panel.left - 2, y)),
    }
  })
  expect(edges.board).toBeCloseTo(edges.panel, 0)
  expect(edges.insidePanel).toBe(true)
  expect(edges.outsidePanel).toBe(false)
})

test('каретка в разделителе управляет колонками и следует за прокруткой матрицы', async ({ page }) => {
  test.skip(isMobile(page))
  await openMatrix(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const caret = page.getByRole('slider', { name: 'Горизонтальная прокрутка колонок' })
  const board = page.locator('.backlog-matrix .board')
  const filters = page.getByRole('group', { name: 'Фильтр по исполнителям' })
  await expect(caret).toBeVisible()
  await expect(caret).toHaveCSS('opacity', '0')
  await expect(caret).toHaveAttribute('aria-controls', (await board.getAttribute('id'))!)
  const track = (await caret.boundingBox())!
  const filterBox = (await filters.boundingBox())!
  expect(track.y).toBeGreaterThanOrEqual(filterBox.y + filterBox.height - 1)
  expect(track.y + track.height).toBeLessThanOrEqual((await board.boundingBox())!.y + 1)

  await caret.press('End')
  await expect(caret).toHaveCSS('opacity', '1')
  await expect.poll(() => board.evaluate(el => el.scrollWidth - el.clientWidth - el.scrollLeft)).toBeLessThanOrEqual(1)
  await caret.press('Home')
  await expect.poll(() => board.evaluate(el => el.scrollLeft)).toBe(0)
  await page.mouse.move(track.x + 18, track.y + track.height / 2)
  await page.mouse.down()
  await page.mouse.move(track.x + track.width / 2, track.y + track.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect.poll(() => board.evaluate(el => el.scrollLeft / (el.scrollWidth - el.clientWidth))).toBeCloseTo(.5, 1)

  await caret.blur()
  const position = await board.evaluate(el => {
    const next = el.children[1] as HTMLElement
    return next.offsetLeft - (el.firstElementChild as HTMLElement).offsetLeft - 33
  })
  await board.evaluate((el, left) => { el.scrollLeft = left }, position)
  await expect.poll(() => board.evaluate(el => el.scrollLeft)).toBe(position)
  await expect.poll(async () => Number(await caret.inputValue())).toBeCloseTo(
    await board.evaluate(el => 100 * el.scrollLeft / (el.scrollWidth - el.clientWidth)), 2)

  const shortcuts = page.locator('.matrix-overview-list .matrix-shortcut')
  await shortcuts.last().click()
  await expect.poll(async () => Number(await caret.inputValue())).toBeGreaterThan(99)
  await shortcuts.first().click()
  await expect.poll(async () => Number(await caret.inputValue())).toBeLessThan(1)
})

test('каретка матрицы появляется при прокрутке и плавно затухает после остановки', async ({ page }) => {
  test.skip(isMobile(page))
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await openMatrix(page)
  const caret = page.getByRole('slider', { name: 'Горизонтальная прокрутка колонок' })
  const board = page.locator('.backlog-matrix .board')
  await expect(caret).toHaveCSS('opacity', '0')
  const track = (await caret.boundingBox())!
  const viewport = (await board.boundingBox())!

  await page.mouse.move(viewport.x + viewport.width / 2, viewport.y + viewport.height / 2)
  await page.mouse.wheel(100, 0)
  await expect(caret).toHaveCSS('opacity', '1')
  await page.waitForFunction(() => {
    const opacity = Number(getComputedStyle(document.querySelector('.board-scroll-caret')!).opacity)
    return opacity > 0 && opacity < 1
  })
  await expect(caret).toHaveCSS('opacity', '0')
  expect(await caret.boundingBox()).toEqual(track)
  expect(await board.boundingBox()).toEqual(viewport)
  await expect.poll(() => board.evaluate(el => el.scrollLeft)).toBeGreaterThan(0)

  await page.mouse.wheel(-100, 0)
  await expect(caret).toHaveCSS('opacity', '1')
  await expect(caret).toHaveCSS('opacity', '0')
  await expect.poll(() => board.evaluate(el => el.scrollLeft)).toBe(0)
})

test('прокрутка ограничена карточками одной колонки, затемнения следуют за её краями', async ({ page }) => {
  test.skip(isMobile(page))
  const state = createSeed()
  state.items = Array.from({ length: 28 }, (_, i) => ({
    ...state.items[0], id: `scroll-${i}`, title: `Карточка ${i + 1}`,
    lane: i < 14 ? 'inbox' : 'backlog', matrixBucket: null, sprintId: null, parentId: null,
  }))
  state.comments = []
  await page.request.post('/__test/reset', { data: state })
  await page.goto('/#/backlog')
  const inbox = page.locator('#matrix-column-inbox')
  const pane = inbox.locator('.column-body')
  const other = page.locator('.matrix-unassigned .column-body')
  const empty = page.locator('#matrix-column-take-next .column-body')
  const caret = inbox.getByRole('slider', { name: 'Вертикальная прокрутка колонки «Входящие»' })
  await pane.scrollIntoViewIfNeeded()
  const title = await inbox.getByRole('heading').boundingBox()
  const column = (await inbox.boundingBox())!
  const box = (await pane.boundingBox())!
  const track = (await caret.boundingBox())!
  expect(box.y).toBeCloseTo(title!.y + title!.height + 4, 1)
  expect(track.x).toBeCloseTo(column.x + column.width, 0)
  expect(track.y).toBeCloseTo(box.y, 0)
  expect(track.height).toBeCloseTo(box.height, 0)
  await expect(caret).toHaveAttribute('aria-orientation', 'vertical')
  await expect(caret).toHaveAttribute('aria-controls', (await pane.getAttribute('id'))!)
  await expect(page.locator('#matrix-column-take-next').getByRole('slider')).toBeHidden()
  await expect(caret).toHaveCSS('opacity', '0')
  await expect(pane).toHaveAttribute('data-fade-bottom', '')
  await expect(pane).not.toHaveAttribute('data-fade-top', '')
  await expect(empty).not.toHaveAttribute('data-fade-bottom', '')
  const initialPageY = await page.evaluate(() => scrollY)
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, 170)
  await expect(caret).toHaveCSS('opacity', '1')
  await expect(pane).toHaveAttribute('data-fade-top', '')
  await expect(pane).toHaveAttribute('data-fade-bottom', '')
  expect(await other.evaluate(el => el.scrollTop)).toBe(0)
  expect(await page.evaluate(() => scrollY)).toBe(initialPageY)
  expect(await inbox.getByRole('heading').boundingBox()).toEqual(title)
  const scrollFraction = () => pane.evaluate(el => el.scrollTop / (el.scrollHeight - el.clientHeight))
  await expect.poll(async () => Number(await caret.inputValue()) / 100).toBeCloseTo(await scrollFraction(), 2)
  await expect(caret).toHaveCSS('opacity', '0')

  await caret.press('Home')
  await expect.poll(scrollFraction).toBe(0)
  await caret.press('ArrowDown')
  await expect.poll(scrollFraction).toBeGreaterThan(0)
  await caret.press('Home')
  const x = track.x + track.width / 2 - 1
  await page.mouse.move(x, track.y + 18)
  await page.mouse.down()
  await page.mouse.move(x, track.y + track.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect.poll(scrollFraction).toBeCloseTo(.5, 1)
  await caret.press('End')
  await expect(pane).not.toHaveAttribute('data-fade-bottom', '')
  await expect(pane).toHaveAttribute('data-fade-top', '')
  const priority = inbox.locator('.backlog-priority').last()
  await priority.click()
  await expect(priority).toHaveAttribute('aria-expanded', 'true')
  await pane.evaluate(el => { el.scrollTop = 0 })
  await expect(priority).toHaveAttribute('aria-expanded', 'false')
  await expect(pane).not.toHaveAttribute('data-fade-top', '')
})

test('в мобильных задачах закреплены фильтры матрицы и списка, а карточки прокручиваются внутри раздела', async ({ page }) => {
  test.skip(!isMobile(page))
  const state = createSeed()
  state.items = Array.from({ length: 15 }, (_, index) => ({
    ...state.items[0], id: `mobile-${index}`, title: `Карточка ${index + 1}`, number: undefined,
    lane: 'inbox', sprintId: null, parentId: null, matrixBucket: null,
    assigneeId: index ? null : 'm1',
  }))
  state.comments = []
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBe(true)
  await page.goto('/#/backlog')

  const overview = page.getByRole('complementary', { name: 'Сводка по колонкам' })
  const tabs = overview.getByRole('list')
  const pane = page.locator('#matrix-column-inbox .column-body')
  const viewport = page.getByRole('main').filter({ has: page.locator('.backlog-page') })
  const header = page.getByRole('banner')
  const inboxTab = overview.getByRole('button', { name: 'Входящие', exact: true })
  expect(await tabs.evaluate(node => node.scrollWidth - node.clientWidth)).toBeGreaterThan(0)
  expect(await tabs.evaluate(node => new Set(Array.from(node.querySelectorAll('button'), button => button.offsetTop)).size)).toBe(1)
  await expect(inboxTab).toHaveAttribute('aria-pressed', 'true')
  await expect(inboxTab.locator('.matrix-tab-icon .matrix-shortcut-count')).toHaveText('15')
  await expect(page.getByRole('slider', { name: 'Горизонтальная прокрутка колонок' })).toHaveCount(0)
  await expect(pane).toHaveCSS('overflow-y', 'visible')
  async function checkScroll(controls: Locator, cards: Locator) {
    await expect(controls).toBeInViewport({ ratio: 1 })
    const first = cards.first()
    const position = (await controls.boundingBox())!
    const banner = (await header.boundingBox())!
    const task = (await first.boundingBox())!
    expect(position.y).toBeGreaterThanOrEqual(banner.y + banner.height)
    await cards.nth(6).scrollIntoViewIfNeeded()
    await expect.poll(() => viewport.evaluate(element => element.scrollTop)).toBeGreaterThan(100)
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    expect((await first.boundingBox())!.y).toBeLessThan(task.y - 100)
    expect(await controls.boundingBox()).toEqual(position)
    expect(await header.boundingBox()).toEqual(banner)
  }
  await checkScroll(overview, pane.locator('.task-title'))
  expect(await pane.evaluate(element => element.scrollTop)).toBe(0)
  await page.getByRole('button', { name: 'Список', exact: true }).click()
  await viewport.evaluate(element => { element.scrollTop = 0 })
  await checkScroll(page.getByRole('group', { name: 'Фильтры задач' }), page.locator('.backlog-table .task-title'))
  await page.getByRole('button', { name: 'Фильтр · Колонки', exact: true }).click()
  await expect(page.getByRole('checkbox', { name: 'Входящие' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Матрица', exact: true }).click()
  await viewport.evaluate(element => { element.scrollTop = 0 })

  const last = overview.getByRole('button', { name: 'Нужно прояснить', exact: true })
  await last.press('Enter')
  await expect(last).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.board-column')).toHaveAttribute('data-lane', 'need-clarify')
  await expect.poll(() => tabs.evaluate(node => node.scrollLeft)).toBeGreaterThan(0)
  await inboxTab.click()
  const filters = await showAssigneeFilters(page)
  await filters.getByRole('button', { name: 'Фильтр по исполнителю: Лиля' }).click()
  await expect(inboxTab.locator('.matrix-tab-icon .matrix-shortcut-count')).toHaveText('1')
  await expect(inboxTab).toHaveAccessibleDescription('Задач: 1 из 15')
  await expect(pane.locator('.task-title')).toHaveCount(1)
})

test('карточка сжимается над сводкой, раскрывается за её пределами и переносится в «Не разобрано»', async ({ page }) => {
  const state = createSeed()
  const task = state.items.find(item => item.lane === 'inbox')!
  state.items = [task]
  state.comments = []
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBe(true)
  await page.goto('/#/backlog')
  const source = page.locator('#matrix-column-inbox .task-title')
  const row = page.locator('.matrix-stage-row[data-stage="unassigned"]')
  const target = isMobile(page) ? row.locator('.matrix-shortcut') : row.locator('.matrix-icon-edit')
  const preview = page.locator('.sprint-drag-preview')
  const surface = preview.locator('.card-drag-surface')
  const face = surface.locator('.assignee-trigger > .face')
  const number = surface.locator('.task-number')
  await source.hover()
  const from = (await source.boundingBox())!
  const x = from.x + from.width / 2
  const y = from.y + from.height / 2
  await page.mouse.down()
  await page.mouse.move(x + 10, y)
  const full = (await surface.boundingBox())!
  await expect(surface).not.toHaveAttribute('data-compact')
  await expect(page.locator('.sprint-drop-layer')).toHaveCount(0)
  await target.hover()
  await expect(row).toHaveCSS('outline-style', 'dashed')
  await expect(surface).toHaveAttribute('data-compact', '')
  await expect(preview).toHaveCSS('opacity', '1')
  await expect(surface.locator('.task-title')).toHaveCSS('opacity', '0')
  await expect(surface).toHaveCSS('height', '36px')
  await expect(number).toHaveText(/^#\d+$/)
  const chip = (await surface.boundingBox())!
  const avatar = (await face.boundingBox())!
  const label = (await number.boundingBox())!
  expect(chip.width).toBeLessThan(full.width / 2)
  expect(avatar.x).toBeCloseTo(chip.x + 8, 0)
  expect(label.x).toBeCloseTo(avatar.x + avatar.width + 7, 0)
  expect(label.y + label.height / 2).toBeCloseTo(chip.y + chip.height / 2, 0)

  await page.mouse.move(0, 0)
  await expect(surface).not.toHaveAttribute('data-compact')
  await expect(surface.locator('.task-title')).toHaveCSS('opacity', '1')
  await expect.poll(async () => (await surface.boundingBox())!.width).toBeCloseTo(full.width, 0)
  await row.locator('.matrix-shortcut').hover()
  await expect(surface).toHaveAttribute('data-compact', '')
  await page.mouse.up()
  await expect(preview).toHaveCount(0)
  await expect(row.locator('.matrix-shortcut-count')).toHaveText('1')
  await expect.poll(async () => {
    const saved = await page.request.get('/api/state').then(response => response.json())
    return saved.items[0].lane
  }).toBe('backlog')
  await page.reload()
  await selectMobileColumn(page, 'unassigned')
  await expect(page.locator('#matrix-column-unassigned .task-title')).toHaveText(task.title)
})

test('из «Не разобрано» можно перенести задачи с нулём и без оценки', async ({ page }) => {
  const state = createSeed()
  const task = { ...state.items[0], lane: 'backlog' as const, matrixBucket: null, scores: {} }
  state.items = [
    { ...task, id: 'zero', title: 'Нулевой приоритет', priorityScore: 0 },
    { ...task, id: 'unrated', title: 'Без оценки' },
  ]
  state.comments = []
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBe(true)
  await page.goto('/#/backlog')
  await page.locator('[data-drop-lane="unassigned"]').click()
  const source = page.locator('#matrix-column-unassigned')
  await expect(source.locator('.matrix-score')).toHaveText(['0', '—'])

  await source.locator('[data-card-id="zero"] .task-title').dragTo(page.locator('[data-drop-lane="take-next"]'))
  const placedZero = page.locator('#matrix-column-take-next [data-card-id="zero"]')
  await selectMobileColumn(page, 'take-next')
  await expect(placedZero.locator('.matrix-score')).toHaveText('0')

  await selectMobileColumn(page, 'unassigned')
  const unrated = source.locator('[data-card-id="unrated"]')
  await unrated.getByRole('button', { name: 'Действия с задачей' }).click()
  await unrated.getByRole('button', { name: 'В «Нужно закончить»' }).click()
  const placedUnrated = page.locator('#matrix-column-need-finish [data-card-id="unrated"]')
  await expect(placedUnrated.getByRole('button', { name: 'Действия с задачей' })).toBeFocused()
  await expect.poll(async () => {
    const saved = await page.request.get('/api/state').then(response => response.json())
    return saved.items.map((item: { matrixBucket: string }) => item.matrixBucket)
  }).toEqual(['take-next', 'need-finish'])
  await page.reload()
  await selectMobileColumn(page, 'take-next')
  await expect(placedZero.locator('.matrix-score')).toHaveText('0')
  await selectMobileColumn(page, 'need-finish')
  await expect(placedUnrated.locator('.matrix-score')).toHaveText('—')
})

test('первая карточка в пустой колонке матрицы подсвечивает место без смещения кота', async ({ page }) => {
  test.skip(isMobile(page))
  const state = createSeed()
  const item = state.items.find(item => item.lane === 'inbox' && !item.parentId)!
  state.items = [item]
  state.comments = []
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBeTruthy()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/#/backlog')
  const source = page.locator('#matrix-column-inbox').getByRole('button', { name: item.title, exact: true })
  const destination = page.locator('#matrix-column-unassigned')
  const cat = destination.locator('.column-empty-art')
  const hint = destination.locator('.column-empty-copy')
  const tail = destination.locator('.sprint-drop-tail')
  await expect(cat).toBeInViewport()
  await page.evaluate(() => document.fonts.ready)
  const catPosition = (await cat.boundingBox())!
  const hintPosition = await hint.boundingBox()
  const start = (await source.boundingBox())!
  const x = start.x + start.width / 2
  const y = start.y + start.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 10, y)
  await expect(page.locator('.sprint-drag-preview')).toBeVisible()
  await page.mouse.move(catPosition.x + catPosition.width / 2, catPosition.y + catPosition.height / 2)

  await expect(tail).toHaveAttribute('data-insert', '')
  expect(await tail.evaluate(el => parseFloat(getComputedStyle(el, '::before').height))).toBeGreaterThan(0)
  expect(await cat.boundingBox()).toEqual(catPosition)
  expect(await hint.boundingBox()).toEqual(hintPosition)
  await page.mouse.up()
  await expect(destination.getByRole('button', { name: item.title, exact: true })).toBeVisible()
  await expect(cat).toBeHidden()
})

test('перенос в матрице сохраняет выбранную позицию в начале, середине и конце колонки', async ({ page }) => {
  test.skip(isMobile(page))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openMatrix(page)
  const board = page.locator('.backlog-matrix .board')
  const destination = board.locator('[data-lane="research-next"]')
  const card = board.locator('[data-card-id="Средняя"]')
  const high = destination.locator('[data-card-id="Высокая"]')
  const low = destination.locator('[data-card-id="Низкая"]')
  const tail = destination.locator('.sprint-drop-tail')

  async function pickUp() {
    const description = card.locator('.task-preview')
    await description.scrollIntoViewIfNeeded()
    const source = (await description.boundingBox())!
    const x = source.x + 2
    const y = source.y + 8
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 12, y, { steps: 5 })
    await expect(card).toHaveAttribute('data-drag-source', '')
    expect(await page.evaluate(() => getSelection()?.isCollapsed)).toBe(true)
  }

  async function pointAt(target: Locator, fromTop: number) {
    const to = (await target.boundingBox())!
    await page.mouse.move(to.x + to.width / 2, to.y + to.height * fromTop)
  }

  await page.locator('[data-drop-lane="take-next"]').click()
  await pickUp()
  await expect(card.locator('.sprint-card-outline')).toBeVisible()
  await high.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const preview = page.locator('.card-drag-surface')
  await page.locator('[data-drop-lane="research-next"]').hover()
  await expect(preview).toHaveCSS('height', '36px')
  await pointAt(high, .2)
  await expect(high).toHaveAttribute('data-insert', '')
  await page.mouse.up()
  await expect(preview).toHaveCount(0)
  await expect(destination.locator('.task-title')).toHaveText(['Средняя', 'Высокая', 'Низкая'])

  await pickUp()
  await pointAt(low, .2)
  await expect(low).toHaveAttribute('data-insert', '')
  await page.mouse.up()
  await expect(destination.locator('.task-title')).toHaveText(['Высокая', 'Средняя', 'Низкая'])

  await pickUp()
  await pointAt(low, .8)
  await expect(tail).toHaveAttribute('data-insert', '')
  await page.mouse.up()
  await expect(destination.locator('.task-title')).toHaveText(['Высокая', 'Низкая', 'Средняя'])
  await expect.poll(async () => {
    const saved = await page.request.get('/api/state').then(response => response.json())
    return {
      column: saved.items.find((item: { id: string }) => item.id === 'Средняя').matrixBucket,
      order: saved.matrixCardOrder?.['research-next'],
    }
  }).toEqual({ column: 'research-next', order: ['Высокая', 'Низкая', 'Средняя'] })
  await page.reload()
  await expect(destination.locator('.task-title')).toHaveText(['Высокая', 'Низкая', 'Средняя'])
  await page.getByRole('button', { name: 'Список', exact: true }).click()
  await expect(page.getByRole('table').getByRole('button', { name: /^(Высокая|Низкая|Средняя)$/ }))
    .toHaveText(['Высокая', 'Средняя', 'Низкая'])
})

test('матрица открывает неразобранные задачи и позволяет выбрать колонку с клавиатуры', async ({ page }) => {
  const state = createSeed()
  state.items = [{ ...state.items[0], lane: 'backlog', matrixBucket: null, priorityScore: 4, sprintId: null, parentId: null }]
  state.comments = []
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBeTruthy()
  await page.goto('/')
  await page.getByRole('button', { name: 'Задачи', exact: true }).click()
  const card = page.locator('.matrix-unassigned .matrix-card')
  await expect(page.locator('.backlog-matrix .column-head h2').first()).toHaveText('Входящие')
  await expect(page.locator('.backlog-matrix .board-column').first()).toHaveAttribute('data-lane', 'inbox')
  await page.locator('[data-drop-lane="unassigned"]').click()
  await expect(card).toBeInViewport({ ratio: .9 })
  const trigger = card.getByRole('button', { name: 'Действия с задачей' })
  await trigger.focus()
  await trigger.press('Enter')
  await card.getByRole('button', {name:'В «Берём следующим»'}).focus()
  await page.keyboard.press('Enter')
  const moved = page.locator('[data-lane="take-next"] .matrix-card')
  await expect(moved).toHaveCount(1)
  await expect(moved.getByRole('button', { name: 'Действия с задачей' })).toBeFocused()
  await expect(page.locator('[data-drop-lane="unassigned"] .matrix-shortcut-count')).toHaveText('0')
  await expect(page.locator('.backlog-matrix .board-column')).toHaveCount(isMobile(page) ? 1 : 7)

  await moved.getByRole('button', { name: 'Действия с задачей' }).press('Enter')
  await moved.getByRole('button', { name: 'В «Входящие»', exact: true }).press('Enter')
  await expect(page.locator('#matrix-column-inbox .task-title')).toHaveText(state.items[0].title)
  await expect.poll(async () => {
    const saved: ReturnType<typeof createSeed> = await page.request.get('/api/state').then(response => response.json())
    return saved.items[0]
  }).toMatchObject({ lane: 'inbox', matrixBucket: null, priorityScore: 4 })
})

test('колонки прокручиваются рядом со сводкой, счётчики учитывают фильтр', async ({ page }) => {
  test.skip(isMobile(page))
  const state = createSeed()
  delete state.matrixStages
  delete state.matrixStageOrder
  state.items = Array.from({ length: 5 }, (_, i) => ({
    ...state.items[0], id: `task-${i}`, title: `Задача ${i + 1}`, lane: 'backlog', sprintId: null,
    parentId: null, matrixBucket: 'take-next', priorityScore: 5, assigneeId: i === 0 ? 'm1' : null,
  }))
  state.comments = []
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBeTruthy()
  await page.goto('/')
  await page.getByRole('button', { name: 'Задачи', exact: true }).click()
  const header = page.getByRole('banner')
  await expect(header.getByRole('heading', { name: 'Задачи', exact: true })).toBeVisible()
  await expect(page.getByRole('main').getByRole('group', { name: 'Вид задач' })).toBeVisible()
  await expect(header.getByRole('group', { name: 'Выбор недели' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Задачи', exact: true })).toHaveCount(1)
  const board = page.locator('.backlog-matrix .board')
  const rows = board.locator('[data-lane="take-next"] .matrix-card')
  await expect(rows).toHaveCount(5)
  const boxes = await rows.evaluateAll(cards => cards.map(card => card.getBoundingClientRect().toJSON()))
  for (let i = 1; i < boxes.length; i++) {
    expect(boxes[i].left).toBe(boxes[0].left)
    expect(boxes[i].top).toBeGreaterThanOrEqual(boxes[i - 1].bottom)
  }
  const track = (await board.boundingBox())!
  const sections = await board.locator('.board-column').evaluateAll(elements => elements.map(el => el.getBoundingClientRect().toJSON()))
  const visible = sections.filter(box => box.left >= track.x - 1 && box.right <= track.x + track.width + 1)
  const width = (await page.locator('.backlog-matrix').boundingBox())!.width
  expect(visible).toHaveLength(width > 810 ? 3 : width > 580 ? 2 : 1)
  const overview = page.getByRole('complementary', { name: 'Сводка по колонкам' })
  const summary = (await overview.boundingBox())!
  const panel = (await page.locator('.app-main').boundingBox())!
  const rightEdge = width > 580 ? summary.x : panel.x + panel.width
  expect(track.x).toBeCloseTo(panel.x, 0)
  expect(track.x + track.width).toBeCloseTo(rightEdge, 0)
  const padding = await board.evaluate(el => getComputedStyle(el.closest('.app-main')!).paddingLeft)
  expect(sections[0].left - track.x).toBeCloseTo(parseFloat(padding), 1)
  if (width <= 580) expect(summary.y + summary.height).toBeLessThanOrEqual(track.y + 1)
  const count = overview.locator('[data-drop-lane="take-next"] .matrix-shortcut-count')
  await expect(count).toHaveText('5')
  await overview.locator('[data-drop-lane="need-clarify"]').click()
  const last = board.locator('[data-lane="need-clarify"]')
  await expect.poll(() => last.evaluate(el => el.getBoundingClientRect().right <= el.parentElement!.getBoundingClientRect().right + 1)).toBe(true)
  expect(await board.evaluate(el => el.scrollLeft)).toBeGreaterThan(0)
  expect((await overview.boundingBox())!.x).toBe(summary.x)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await (await showAssigneeFilters(page)).getByRole('button', { name: 'Фильтр по исполнителю: Лиля' }).click()
  await expect(count).toHaveText('1 из 5')
  await expect(rows).toHaveCount(1)
  const order = await count.evaluate(el => {
    const row = el.closest('li')!
    return ['.matrix-stage-icon', '.matrix-shortcut-count', '.matrix-shortcut-title', '.matrix-stage-more']
      .map(selector => row.querySelector(selector)!.getBoundingClientRect().left)
  })
  expect(order).toEqual([...order].sort((a, b) => a - b))

})

test('колонка появляется только после подтверждения непустого названия', async ({ page }) => {
  await openMatrix(page)
  const savedStages = async () => (await (await page.request.get('/api/state')).json()).matrixStages
  const initialStages = await savedStages()
  const overview = page.getByRole('complementary', { name: 'Сводка по колонкам' })
  const rows = page.locator('.matrix-stage-row')
  const add = overview.getByRole('button', { name: 'Добавить колонку' })
  const dialog = page.getByRole('dialog', { name: 'Новая колонка' })
  const title = dialog.getByLabel('Название')
  const submit = dialog.getByRole('button', { name: 'Создать' })
  const flag = dialog.getByRole('radio', { name: 'Флаг' })
  await add.click()
  await expect(title).toBeFocused()
  await expect(title).toHaveValue('')
  await expect(flag).toBeChecked()
  await expect(submit).toBeDisabled()
  await expect(rows).toHaveCount(initialStages.length)
  await title.fill('   ')
  await title.press('Enter')
  await expect(submit).toBeDisabled()
  await expect(dialog).toBeVisible()
  await title.fill('Черновик колонки')
  await dialog.getByRole('radio', { name: 'Колба' }).check()
  await expect(rows).toHaveCount(initialStages.length)
  expect(await savedStages()).toEqual(initialStages)
  await dialog.getByRole('button', { name: 'Отмена' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(add).toBeFocused()
  expect(await savedStages()).toEqual(initialStages)

  await add.press('Enter')
  await expect(title).toHaveValue('')
  await expect(flag).toBeChecked()
  await title.fill('  Согласование  ')
  await title.press('Enter')
  await expect(dialog).toHaveCount(0)
  await expect(rows).toHaveCount(initialStages.length + 1)
  const heading = page.locator('.board-column').getByRole('heading', { name: 'Согласование', exact: true })
  if (isMobile(page)) {
    await expect(overview.getByRole('button', { name: 'Согласование', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(heading).toBeVisible()
  } else await expect(heading).toBeFocused()
  await expect.poll(savedStages).toEqual([...initialStages, expect.objectContaining({ title: 'Согласование', icon: 'flag', color: 'neutral' })])

  const more = page.getByRole('button', { name: 'Действия с колонкой «Согласование»' })
  await more.press('Enter')
  const menu = page.getByRole('group', { name: 'Действия с колонкой' })
  await expect(menu).toBeVisible()
  await expect(menu).toHaveCSS('border-top-width', '0px')
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
})

test('палитра колонок переключается вместе с системной темой', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await openMatrix(page)
  await page.getByRole('button', { name: 'Добавить колонку', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Новая колонка' })
  const swatches = dialog.locator('.stage-swatches label span')
  const preview = dialog.locator('.modal-icon-grid .matrix-stage-icon').first()
  const columns = ['unassigned', 'take-next', 'need-finish', 'research-next', 'automate', 'need-clarify']
  const lightColors = await swatches.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).backgroundColor))

  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    await expect(swatches.nth(2)).toHaveCSS('background-color', scheme === 'light' ? 'rgb(27, 150, 84)' : 'rgb(133, 186, 150)')
    for (const [index, column] of columns.entries()) {
      const swatch = swatches.nth(index)
      const color = await swatch.evaluate(node => getComputedStyle(node).backgroundColor)
      await dialog.locator('.stage-swatches input').nth(index).check()
      await expect(preview).toHaveCSS('color', color)
      await expect(page.locator(`.matrix-stage-row[data-stage="${column}"] .matrix-stage-icon`)).toHaveCSS('color', color)
      if (scheme === 'dark') expect(color).not.toBe(lightColors[index])
    }
  }
})

test('настройка и перенос этапов сохраняются вместе с назначением задач', async ({ page }) => {
  test.skip(isMobile(page))
  await openMatrix(page)
  const overview = page.getByRole('complementary', { name: 'Сводка по колонкам' })
  await expect(page.getByRole('banner').getByRole('button', { name: 'Настроить этапы' })).toHaveCount(0)
  async function actions(name: string) {
    await overview.getByRole('button', { name: `Действия с колонкой «${name}»` }).click()
    return overview.getByRole('group', { name: 'Действия с колонкой' })
  }
  await (await actions('Берём следующим')).getByRole('button', { name: 'Редактировать' }).click()
  const dialog = page.getByRole('dialog', { name: 'Редактировать колонку' })
  await dialog.getByLabel('Название').fill('На этой неделе')
  await dialog.getByRole('radio', { name: 'Мишень' }).check()
  await dialog.getByRole('radio', { name: 'Розовый' }).check()
  await dialog.getByRole('button', { name: 'Сохранить' }).click()
  const next = overview.locator('[data-drop-lane="take-next"]')
  const firstRow = overview.locator('[data-drop-lane="inbox"]')
  await next.dragTo(firstRow, { targetPosition: { x: 18, y: 3 } })
  await expect(overview.locator('.matrix-stage-row').first()).toHaveAttribute('data-stage', 'take-next')
  await overview.getByRole('button', { name: 'Добавить колонку' }).click()
  const create = page.getByRole('dialog', { name: 'Новая колонка' })
  await create.getByLabel('Название').fill('Проверка релиза')
  await create.getByRole('radio', { name: 'Колба' }).check()
  await create.getByRole('radio', { name: 'Фиолетовый' }).check()
  await create.getByRole('button', { name: 'Создать' }).click()
  await (await actions('Проверка релиза')).getByRole('button', { name: 'Переместить выше' }).click()
  const sections = page.locator('.backlog-matrix .board-column')
  const first = sections.first()
  await expect(first.getByRole('heading')).toHaveText('На этой неделе')
  await expect(first.locator('.column-head [data-role-icon="target"]')).toHaveCount(1)
  await expect(first.locator('[data-card-id="Средняя"]')).toHaveCount(1)
  await expect(page.locator('.matrix-unassigned [data-card-id="Без оценки"]')).toHaveCount(1)
  const card = first.locator('[data-card-id="Средняя"]')
  await card.getByRole('button', { name: 'Действия с задачей' }).click()
  await card.getByRole('button', { name: 'В «Проверка релиза»' }).click()
  await expect.poll(async () => {
    const saved = await (await page.request.get('/api/state')).json()
    const stage = saved.matrixStages?.find((s: {title: string}) => s.title === 'Проверка релиза')
    return Boolean(stage && stage.id === saved.items.find((i: {id: string}) => i.id === 'Средняя').matrixBucket &&
      stage.color === 'purple' && stage.icon === 'flask' && saved.matrixStageOrder.at(-2) === stage.id)
  }).toBe(true)
  // A legacy full-board save must preserve newer clients' stage definitions and order.
  const legacy = await (await page.request.get('/api/state')).json()
  delete legacy.matrixStages
  delete legacy.matrixStageOrder
  expect((await page.request.put('/api/state', {
    headers: { 'X-Funban-Base-Updated-At': String(legacy.updatedAt) }, data: legacy,
  })).ok()).toBe(true)
  await page.reload()
  await page.getByRole('button', { name: 'Задачи', exact: true }).click()
  await expect(first.getByRole('heading')).toHaveText('На этой неделе')
  const custom = sections.filter({ has: page.getByRole('heading', {name: 'Проверка релиза'}) })
  await expect(custom.getByRole('heading')).toHaveText('Проверка релиза')
  await expect(custom.locator('[data-card-id="Средняя"]')).toHaveCount(1)
  await expect(custom.locator('.column-head [data-role-icon="flask"]')).toHaveCount(1)
})

test('сводка добавляет колонку и принимает карточку для этапа за краем доски', async ({ page }) => {
  test.skip(isMobile(page))
  await openMatrix(page)
  const overview = page.getByRole('complementary', { name: 'Сводка по колонкам' })
  await createColumn(page, 'Дальняя колонка')
  await expect(overview.getByRole('textbox')).toHaveCount(0)
  const newLane = page.locator('.board-column').filter({ has: page.getByRole('heading', { name: 'Дальняя колонка' }) })
  await expect(newLane.getByRole('heading')).toBeFocused()
  await expect(newLane.locator('.matrix-card')).toHaveCount(0)
  const icon = newLane.getByRole('button', { name: 'Редактировать колонку «Дальняя колонка»' })
  await icon.click()
  const editor = page.getByRole('dialog', { name: 'Редактировать колонку' })
  await expect(editor.getByLabel('Название')).toHaveValue('Дальняя колонка')
  await editor.getByRole('button', { name: 'Отмена' }).click()
  await expect(icon).toBeFocused()
  const row = overview.locator('.matrix-stage-row').filter({ hasText: 'Дальняя колонка' })
  const shortcut = row.locator('.matrix-shortcut')
  await expect(shortcut.locator('.matrix-shortcut-count')).toHaveText('0')
  await overview.locator('[data-drop-lane="take-next"]').click()
  const card = page.locator('[data-card-id="Средняя"]')
  const title = card.locator('.task-title')
  await expect(title).toBeInViewport({ ratio: .95 })
  await expect(newLane).not.toBeInViewport()
  await title.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }))
  const source = (await title.boundingBox())!
  const x = source.x + source.width / 2
  const y = source.y + source.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 12, y)
  await expect(card).toHaveAttribute('data-drag-source', '')
  await shortcut.evaluate(el => el.scrollIntoView({ block: 'nearest', behavior: 'instant' }))
  for (const target of [shortcut, row.locator('.matrix-stage-more'), row.locator('.matrix-icon-edit')]) {
    const dest = (await target.boundingBox())!
    await page.mouse.move(dest.x + dest.width / 2, dest.y + dest.height / 2)
    await expect(row).toHaveCSS('outline-style', 'dashed')
  }
  await page.mouse.up()
  await expect(row).not.toHaveCSS('outline-style', 'dashed')
  await expect(shortcut.locator('.matrix-shortcut-count')).toHaveText('1')
  await expect(overview.locator('[data-drop-lane="take-next"] .matrix-shortcut-count')).toHaveText('0')
  await expect(newLane.locator('[data-card-id="Средняя"]')).toHaveCount(1)
  const laneId = await shortcut.getAttribute('data-drop-lane')
  await expect.poll(async () => {
    const saved = await (await page.request.get('/api/state')).json()
    return saved.items.find((item: { id: string }) => item.id === 'Средняя').matrixBucket
  }).toBe(laneId)
  await page.reload()
  await expect(shortcut.locator('.matrix-shortcut-count')).toHaveText('1')
  await expect(newLane.locator('[data-card-id="Средняя"]')).toHaveCount(1)
})

test('удаляется любая колонка, кроме колонки возврата задач', async ({ page }) => {
  const state = createSeed()
  state.matrixStages = state.matrixStages!.filter(stage => ['inbox', 'unassigned', 'take-next'].includes(stage.id))
  state.items = [
    { ...state.items[0], id: 'plain', title: 'Идея', lane: 'inbox', matrixBucket: null },
    { ...state.items[0], id: 'scored', title: 'Макет', lane: 'backlog', priorityScore: 4, matrixBucket: 'take-next' },
  ]
  state.comments = []
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBe(true)
  await page.goto('/#/backlog')
  const overview = page.getByRole('complementary', { name: 'Сводка по колонкам' })
  const menu = page.getByRole('group', { name: 'Действия с колонкой' })
  async function actions(title: string) {
    if (isMobile(page)) await overview.getByRole('button', { name: title, exact: true }).click()
    await page.getByRole('button', { name: `Действия с колонкой «${title}»` }).click()
  }
  await actions('Не разобрано')
  await expect(menu.getByRole('button', { name: 'Удалить' })).toHaveCount(0)
  await menu.getByRole('button', { name: 'Редактировать' }).click()
  const editor = page.getByRole('dialog', { name: 'Редактировать колонку' })
  await editor.getByLabel('Название').fill('На разбор')
  await editor.getByRole('button', { name: 'Сохранить' }).click()
  await actions('На разбор')
  await menu.getByRole('button', { name: 'Переместить выше' }).click()
  await expect(overview.locator('[data-stage]').first()).toHaveAttribute('data-stage', 'unassigned')

  async function remove(title: string, cancel = false) {
    await actions(title)
    await menu.getByRole('button', { name: 'Удалить' }).click()
    const dialog = page.getByRole('dialog', { name: 'Удалить колонку?' })
    await expect(dialog).toHaveAccessibleDescription(`Перенесём 1 карточку из «${title}» в «На разбор».`)
    await dialog.getByRole('button', { name: cancel ? 'Отмена' : 'Удалить' }).click()
    await expect(dialog).toHaveCount(0)
  }
  await remove('Входящие', true)
  await expect(overview.locator('.matrix-shortcut')).toHaveCount(3)
  await remove('Входящие')
  await remove('Берём следующим')
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).matrixStages.length).toBe(1)

  const saved = await (await page.request.get('/api/state')).json()
  const attempt = await page.request.put('/api/state', {
    headers: { 'X-Funban-Base-Updated-At': String(saved.updatedAt) },
    data: { ...saved, matrixStages: [], matrixStageOrder: [] },
  })
  expect(attempt.status()).toBe(422)
  await page.reload()
  const column = page.locator('#matrix-column-unassigned')
  await expect(column.getByRole('heading')).toHaveText('На разбор')
  await expect(column.locator('.task-title')).toHaveText(['Макет', 'Идея'])
  await actions('На разбор')
  await expect(menu.getByRole('button', { name: 'Удалить' })).toHaveCount(0)
})

test('удаление своей колонки учитывает карточки, скрытые фильтром', async ({ page }) => {
  const state = createSeed()
  state.matrixStages!.push({ id: 'stage-review', title: 'На проверке', icon: 'flag', color: 'blue' })
  state.items = ['m1', null].map((assigneeId, i) => ({
    ...state.items[0], id: `review-${i}`, title: `Макет ${i + 1}`, number: undefined,
    lane: 'backlog', matrixBucket: 'stage-review', placedWithoutScore: true, priorityScore: 0,
    sprintId: null, parentId: null, assigneeId,
  }))
  state.comments = []
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBe(true)
  await page.goto('/#/backlog')
  const overview = page.getByRole('complementary', { name: 'Сводка по колонкам' })
  const dialog = page.getByRole('dialog', { name: 'Удалить колонку?' })
  const touch = await page.evaluate(() => matchMedia('(hover: none)').matches && navigator.maxTouchPoints > 0)
  async function requestRemoval(title: string) {
    if (isMobile(page)) await overview.getByRole('button', { name: title, exact: true }).click()
    const more = page.getByRole('button', { name: `Действия с колонкой «${title}»` })
    if (touch) {
      await expect(more.locator('svg')).toHaveCSS('opacity', '1')
      await more.tap()
    } else await more.click()
    await page.getByRole('group', { name: 'Действия с колонкой' }).getByRole('button', { name: 'Удалить', exact: true }).click()
  }
  await createColumn(page, 'Пустая колонка')
  await requestRemoval('Пустая колонка')
  await expect(dialog).toHaveAccessibleDescription('В колонке «Пустая колонка» нет карточек.')
  await dialog.getByRole('button', { name: 'Удалить' }).click()
  await expect(page.getByRole('button', { name: 'Действия с колонкой «Пустая колонка»' })).toHaveCount(0)

  await (await showAssigneeFilters(page)).getByRole('button', { name: 'Фильтр по исполнителю: Лиля' }).click()
  const source = overview.locator('[data-drop-lane="stage-review"] .matrix-shortcut-count')
  await expect(source).toHaveText(isMobile(page) ? '1' : '1 из 2')
  await requestRemoval('На проверке')
  await expect(dialog).toHaveAccessibleDescription('Перенесём 2 карточки из «На проверке» в «Не разобрано».')
  await dialog.getByRole('button', { name: 'Отмена' }).click()
  await expect(source).toHaveText(isMobile(page) ? '1' : '1 из 2')
  await requestRemoval('На проверке')
  await dialog.getByRole('button', { name: 'Удалить' }).click()
  await expect(source).toHaveCount(0)
  await expect.poll(async () => {
    const saved = await (await page.request.get('/api/state')).json()
    return saved.items.map((item: { matrixBucket: string | null }) => item.matrixBucket)
  }).toEqual([null, null])
  await page.reload()
  await expect(overview.locator('[data-stage="stage-review"]')).toHaveCount(0)
  await selectMobileColumn(page, 'unassigned')
  for (const card of state.items) {
    await expect(page.locator(`#matrix-column-unassigned [data-card-id="${card.id}"] .task-title`)).toHaveText(card.title)
  }
})

test('на старой доске «Не разобрано» восстанавливается и принимает новую задачу из спринта', async ({ page }) => {
  const state = createSeed()
  state.matrixStages = []
  const task = state.items.find(item => item.lane === 'todo')!
  state.items = [task]
  state.comments = []
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBe(true)
  await page.goto('/#/sprint')
  await page.locator(`[data-card-id="${task.id}"] .task-title`).click()
  const properties = page.getByRole('main', { name: `Задача: ${task.title}` })
  await selectTaskSection(page, 'Свойства')
  await properties.getByRole('combobox', { name: 'Статус' }).click()
  await properties.getByRole('option', { name: 'Задачи', exact: true }).click()
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).items[0].lane).toBe('backlog')
  await page.goto('/#/backlog')
  const column = page.locator('#matrix-column-unassigned')
  await expect(column.getByRole('heading')).toHaveText('Не разобрано')
  await expect(column.locator('.task-title')).toHaveText(task.title)
  await createColumn(page, 'На проверке')
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).matrixStages.length).toBe(2)
  await page.reload()
  await expect(column.locator('.task-title')).toHaveText(task.title)
  await expect(page.locator('.matrix-shortcut')).toHaveCount(2)
})

test('сводка показывает троеточие при наведении и контур в месте переноса', async ({ page, browserName }) => {
  test.skip(isMobile(page))
  await openMatrix(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const overview = page.getByRole('complementary', { name: 'Сводка по колонкам' })
  const row = overview.locator('[data-stage="take-next"]')
  const target = overview.locator('[data-stage="unassigned"]')
  const more = row.locator('.matrix-stage-more')
  const dots = more.locator('svg')
  const shortcut = row.locator('.matrix-shortcut')
  await page.mouse.move(0, 0)
  const hover = await page.evaluate(() => matchMedia('(hover: hover)').matches)
  await expect(dots).toHaveCSS('opacity', hover ? '0' : '1')
  await shortcut.hover()
  await expect(dots).toHaveCSS('opacity', '1')
  const idle = await more.evaluate(el => getComputedStyle(el).color)
  await more.hover()
  await expect(more).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect.poll(() => more.evaluate(el => getComputedStyle(el).color)).not.toBe(idle)
  await more.focus()
  // With the default macOS WebKit settings, Option+Tab includes buttons.
  const tabKey = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab'
  await page.keyboard.press(tabKey)
  await page.keyboard.press(`Shift+${tabKey}`)
  await page.mouse.move(0, 0)
  await expect(more).toBeFocused()
  await expect(dots).toHaveCSS('opacity', '1')

  const start = (await shortcut.boundingBox())!
  const dest = (await target.boundingBox())!
  await page.mouse.move(start.x + 15, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(dest.x + 30, dest.y + 3, { steps: 6 })
  const outline = row.locator('.sprint-card-outline')
  await expect(page.locator('.matrix-stage-preview')).toBeVisible()
  await expect(outline).toBeVisible()
  await expect(outline.locator('rect')).toHaveAttribute('fill', 'none')
  await expect(row).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect.poll(async () => Math.abs((await outline.boundingBox())!.y - dest.y)).toBeLessThan(1)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(page.locator('.matrix-stage-preview')).toHaveCount(0)
  await expect(overview.locator('[data-stage]').first()).toHaveAttribute('data-stage', 'inbox')
})

test('на телефоне карточку можно перенести в другую колонку матрицы через край или через её вкладку', async ({ page, context }) => {
  test.skip(!isMobile(page))
  await page.clock.install()
  await openMatrix(page)
  const inbox = page.locator('#matrix-column-inbox')
  const source = inbox.locator('.sprint-card-slot').first()
  const id = (await source.getAttribute('data-card-id'))!
  const next = page.locator('.matrix-shortcut').nth(1)
  const nextLane = (await next.getAttribute('data-drop-lane'))!
  const destination = page.locator(`#matrix-column-${nextLane}`)
  const client = await context.newCDPSession(page)
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: true })

  async function pickUp(slot: Locator) {
    const title = slot.locator('.task-title')
    await title.click({ trial: true })
    const box = (await title.boundingBox())!
    const point = { x: box.x + 20, y: box.y + box.height / 2 }
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    await expect(slot).toHaveAttribute('data-drag-source', '')
    return point
  }

  const start = await pickUp(source)
  // Hold at the edge for just one page turn, even on a busy runner.
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 1000))
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: page.viewportSize()!.width - 4, y: start.y }] })
  await page.clock.runFor(500)
  await expect(next).toHaveAttribute('aria-pressed', 'true')
  await expect(inbox).toBeHidden()
  await expect(page.locator('.sprint-drag-preview')).toBeVisible()
  const body = (await destination.locator('.column-body').boundingBox())!
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x, y: body.y + 24 }] })
  await page.clock.resume()
  await expect(destination.locator('[data-insert]')).toHaveCount(1)
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  const placed = destination.locator(`[data-card-id="${id}"]`)
  await expect(placed).toBeVisible()
  async function savedLane() {
    const state = await page.request.get('/api/state').then(response => response.json())
    return state.items.find((item: { id: string }) => item.id === id)?.lane
  }
  await expect.poll(savedLane).toBe('backlog')

  const last = destination.locator('.sprint-card-slot').last()
  await expect(last).not.toHaveAttribute('data-card-id', id)
  await last.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await pickUp(placed)
  const end = (await last.boundingBox())!
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove',
    touchPoints: [{ x: end.x + end.width / 2, y: end.y + end.height * .8 }] })
  await expect(destination.locator('.sprint-drop-tail')).toHaveAttribute('data-insert', '')
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(last).toHaveAttribute('data-card-id', id)

  await page.locator('.backlog-workspace').evaluate(element => { element.scrollTop = 0 })
  await pickUp(placed)
  const shortcut = page.locator('.matrix-shortcut[data-drop-lane="inbox"]')
  const box = (await shortcut.boundingBox())!
  const finger = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [finger] })
  await expect(shortcut).toHaveAttribute('data-insert', '')
  const chip = page.locator('.card-drag-surface')
  await expect(chip).toHaveAttribute('data-compact', '')
  await expect(chip).toHaveCSS('height', '36px')
  const compact = (await chip.boundingBox())!
  expect(compact.y + compact.height).toBeLessThan(finger.y)
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: finger.x, y: box.y + box.height + 8 }] })
  await expect(chip).not.toHaveAttribute('data-compact')
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [finger] })
  await expect(chip).toHaveAttribute('data-compact', '')
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(placed).toHaveCount(0)
  await shortcut.click()
  await expect(inbox.locator(`[data-card-id="${id}"]`)).toBeVisible()
  await expect.poll(savedLane).toBe('inbox')
})

test('из матрицы задача уходит в спринт через меню и возвращается через десктопную зону спринта', async ({ page }) => {
  test.skip(isMobile(page))
  await openMatrix(page)
  const card = page.locator('#matrix-column-inbox .sprint-card-slot').first()
  const id = (await card.getAttribute('data-card-id'))!
  const week = (await page.request.get('/api/state').then(response => response.json())).sprints[0].id
  await card.getByRole('button', { name: 'Действия с задачей' }).click()
  await card.getByRole('button', { name: 'В спринт', exact: true }).click()
  await expect(card).not.toHaveAttribute('data-card-id', id)

  await page.goto('/#/sprint/' + week)
  const sprintCard = page.locator(`[data-lane="todo"] [data-card-id="${id}"]`)
  const title = sprintCard.locator('.task-title')
  await title.scrollIntoViewIfNeeded()
  const bounds = (await title.boundingBox())!
  const start = { x: bounds.x + 16, y: bounds.y + bounds.height / 2 }
  const layer = page.locator('.sprint-drop-layer')
  const zone = layer.locator('.sprint-drop-zone')
  const backdrop = layer.locator('.sprint-drop-backdrop')
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + 24, start.y)
  await expect(zone).toBeHidden()
  await page.mouse.move(start.x + 24, Math.max(start.y + 76, page.viewportSize()!.height - 200))
  await expect(zone).toBeVisible()
  await expect(zone).toHaveText('В бэклог')
  await expect(backdrop).toHaveCSS('opacity', '0')
  const target = (await zone.boundingBox())!
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2)
  await expect(backdrop).toHaveCSS('opacity', '1')
  await page.mouse.up()
  await expect(zone).toBeHidden()
  await expect(sprintCard).toHaveCount(0)
  await expect.poll(async () => {
    const board = await page.request.get('/api/state').then(response => response.json())
    const saved = board.items.find((item: { id: string }) => item.id === id)
    return [saved.lane, saved.sprintId]
  }).toEqual(['backlog', null])
})

test('в мобильных задачах меню матрицы и списка отправляют задачи в активный спринт', async ({ page }) => {
  test.skip(!isMobile(page))
  await openMatrix(page)
  const board: AppState = await page.request.get('/api/state').then(response => response.json())
  const liveWeek = board.sprints[0].id
  await page.goto('/#/backlog/' + shiftMonday(liveWeek, -1))

  const card = page.locator('#matrix-column-inbox .sprint-card-slot').first()
  const id = (await card.getAttribute('data-card-id'))!
  await card.getByRole('button', { name: 'Действия с задачей' }).click()
  await card.getByRole('button', { name: 'В спринт', exact: true }).click()
  await page.getByRole('button', { name: 'Список', exact: true }).click()
  const row = page.getByRole('row').filter({ has: page.getByRole('button', { name: 'Высокая', exact: true }) })
  await row.getByRole('button', { name: 'Действия с задачей' }).click()
  await row.getByRole('button', { name: 'В спринт', exact: true }).click()
  await expect.poll(async () => {
    const saved: AppState = await page.request.get('/api/state').then(response => response.json())
    return [id, 'Высокая'].map(taskId => {
      const task = saved.items.find(item => item.id === taskId)
      return [task?.lane, task?.sprintId]
    })
  }).toEqual([['todo', liveWeek], ['todo', liveWeek]])
})

test('из списка задача уходит в спринт через действие карточки или статус открытой задачи', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await openMatrix(page)
  await page.getByRole('button', { name: 'Список', exact: true }).click()
  const rows = page.locator('.backlog-table tbody tr')
  const row = rows.filter({ hasText: 'Высокая' })
  if (isMobile(page)) await row.getByRole('button', { name: 'Действия с задачей' }).click()
  const sprint = row.getByRole('button', { name: 'В спринт', exact: true })
  await expect(sprint).toBeVisible()
  if (!isMobile(page)) {
    await expect(sprint).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    await expect(sprint.locator('svg')).toHaveCount(0)
  }
  await sprint.click()
  await expect(row).toHaveCount(0)

  await rows.getByRole('button', { name: 'Средняя', exact: true }).click()
  await selectTaskSection(page, 'Свойства')
  await page.getByRole('combobox', { name: 'Статус' }).click()
  await page.getByRole('option', { name: 'Спринт', exact: true }).click()
  await expect.poll(async () => {
    const board = await page.request.get('/api/state').then(response => response.json())
    return board.items.filter((item: { id: string }) => ['Высокая', 'Средняя'].includes(item.id))
      .map((item: { lane: string }) => item.lane)
  }).toEqual(['todo', 'todo'])
})
