import { expect, test, type Locator, type Page } from '@playwright/test'
import { showAssigneeFilters } from './assignee-filters'
import { createSeed } from '../src/seed'
import type { AppState } from '../src/types'

test.use({ colorScheme: 'dark' })

async function openBoard(page: Page) {
  const state = createSeed()
  const original = state.items.find(item => item.lane === 'todo')!
  const working = state.items.find(item => item.lane === 'doing')!
  state.items.find(item => item.lane === 'done')!.lane = 'doing'
  for (const [id, assigneeId] of [['hidden', 'm1'], ['second', 'm4'], ['third', 'm4']]) {
    state.items.push({ ...original, id, number: undefined, assigneeId, title: id, stickers: [] })
  }
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBeTruthy()
  await page.goto('/#/sprint')
  await expect(page.locator('.board')).toBeVisible()
  return { original, working }
}

async function point(locator: Locator, fromTop = .5) {
  const rect = await locator.boundingBox()
  if (!rect) throw new Error('Карточка должна быть на экране')
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height * fromTop }
}

async function pickUp(page: Page, slot: Locator) {
  const { x, y } = await point(slot.locator('.task-title'))
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 10, y)
  await expect(slot).toHaveAttribute('data-drag-source', '')
}

async function savedBoard(page: Page): Promise<AppState> {
  return page.request.get('/api/state').then(response => response.json())
}

test('доска заполняет окно, а колонки спринта прокручиваются независимо', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile')
  const state = createSeed()
  const week = state.sprints[0].id
  for (const lane of ['todo', 'doing', 'done'] as const) {
    const sample = state.items.find(item => item.lane === lane && item.sprintId === week)!
    state.items.push(...Array.from({ length: 10 }, (_, index) => ({
      ...sample, id: `scroll-${lane}-${index}`, number: undefined, title: `Карточка ${index + 1}`,
    })))
  }
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBe(true)
  await page.goto('/#/sprint/' + week)
  await expect(page.locator('[data-card-id="scroll-done-9"]')).toBeAttached()

  const panel = page.locator('.sprint-page > .app-main')
  const initialPanel = (await panel.boundingBox())!
  const viewportHeight = page.viewportSize()!.height
  expect(initialPanel.y + initialPanel.height).toBeGreaterThan(viewportHeight - 12)
  expect(initialPanel.y + initialPanel.height).toBeLessThanOrEqual(viewportHeight)

  const panes = panel.locator('.column-body')
  const offsets = () => panes.evaluateAll(elements => elements.map(element => element.scrollTop))
  for (let index = 0; index < 3; index++) {
    const pane = panes.nth(index)
    await pane.hover()
    await page.mouse.wheel(0, 120)
    await expect.poll(offsets).toEqual(Array.from({ length: 3 }, (_, column) => column <= index ? 120 : 0))
  }
  expect(await panel.boundingBox()).toEqual(initialPanel)
  expect(await page.evaluate(() => document.scrollingElement!.scrollHeight)).toBe(viewportHeight)

  const todo = panes.first()
  const doing = panes.nth(1)
  await todo.evaluate(element => { element.scrollTop = 0 })
  await pickUp(page, todo.locator('.sprint-card-slot').first())
  const bounds = (await doing.boundingBox())!
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height - 8)
  await expect.poll(async () => (await offsets())[1]).toBeGreaterThan(120)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  expect((await offsets())[2]).toBe(120)

  await todo.locator('.task-title').first().focus()
  await page.keyboard.press('End')
  const last = todo.locator('.task-card').last()
  await expect(last).toBeInViewport({ ratio: 1 })
  await last.getByRole('button', { name: 'Действия с задачей' }).click()
  await last.locator('.card-menu button').last().hover()
  expect(await panel.boundingBox()).toEqual(initialPanel)
})

test('через меню карточки можно вернуть задачу из каждой колонки активного спринта в бэклог', async ({ page }, info) => {
  const state = createSeed()
  const week = state.sprints[0].id
  const tasks = state.items.filter(item => item.sprintId === week && !item.parentId)
  expect(new Set(tasks.map(task => task.lane))).toEqual(new Set(['todo', 'doing', 'done']))
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBe(true)
  await page.goto('/#/sprint/' + week)
  for (const task of tasks) {
    const card = page.locator(`[data-card-id="${task.id}"]`)
    await card.getByRole('button', { name: 'Действия с задачей' }).click()
    await card.getByRole('button', { name: 'В бэклог', exact: true }).click()
    await expect(card).toHaveCount(0)
    await expect.poll(async () => (await savedBoard(page)).items.find(item => item.id === task.id))
      .toMatchObject({ lane: 'backlog', sprintId: null, title: task.title })
  }
  await page.goto('/#/backlog/' + week)
  if (info.project.name === 'mobile') await page.locator('[data-drop-lane="unassigned"]').click()
  for (const task of tasks) await expect(page.locator(`.backlog-matrix [data-card-id="${task.id}"]`)).toHaveCount(1)
})

test('точка захвата, скелетон и зазор до отпускания, сохранение позиции в другой колонке', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'На телефоне колонки перелистываются отдельным жестом')
  const { original, working } = await openBoard(page)
  const source = page.locator(`[data-card-id="${original.id}"]`)
  const target = page.locator(`[data-card-id="${working.id}"]`)
  const to = await point(target, .2)
  const initial = (await source.boundingBox())!
  const targetTop = (await target.locator('article').boundingBox())!.y
  const from = await point(source.locator('.task-title'))
  await pickUp(page, source)
  await expect(source.locator('.sprint-card-outline')).toBeVisible()
  await expect(source.locator('.sprint-card-outline rect')).toHaveAttribute('stroke-dasharray', '8 7')
  const skeletonColor = await source.locator('article').evaluate(el => getComputedStyle(el, '::before').backgroundColor)
  await expect(source.locator('.sprint-card-outline rect')).toHaveCSS('stroke', skeletonColor)
  await expect(source.locator('article')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(source.locator('.task-title')).toBeHidden()
  expect((await source.boundingBox())!.height).toBeCloseTo(initial.height, 1)
  await page.mouse.move(to.x, to.y, { steps: 5 })
  const preview = page.locator('.sprint-drag-preview')
  await expect(preview.locator('.task-title')).toHaveText(original.title)
  expect((await preview.boundingBox())!.x).toBeCloseTo(to.x - from.x + initial.x, 0)
  await expect(target).toHaveAttribute('data-insert', '')
  await expect.poll(async () => (await target.locator('article').boundingBox())!.y - targetTop)
    .toBeGreaterThanOrEqual(initial.height)
  const insertion = await target.evaluate(el => {
    const style = getComputedStyle(el, '::before')
    return { height: parseFloat(style.height), radius: style.borderRadius }
  })
  expect(insertion.height).toBeCloseTo(initial.height, 1)
  expect(insertion.radius).toBe(await source.locator('article').evaluate(el => getComputedStyle(el).borderRadius))
  expect((await savedBoard(page)).items.find(item => item.id === original.id)?.lane).toBe('todo')
  await page.mouse.up()
  await expect(preview).toHaveCount(0)
  await expect(page.locator('[data-drag-source], [data-insert], .task-page')).toHaveCount(0)
  const first = page.locator('[data-lane="doing"] .sprint-card-slot').first()
  await expect(first).toHaveAttribute('data-card-id', original.id)
  await expect.poll(async () => (await savedBoard(page)).sprints[0].cardOrder?.doing?.[0]).toBe(original.id)
  await page.reload()
  await expect(first).toHaveAttribute('data-card-id', original.id)
})

test('сортировка под фильтром и команды меню сохраняют скрытую карточку', async ({ page }) => {
  const { original } = await openBoard(page)
  await showAssigneeFilters(page)
  await page.getByRole('button', { name: 'Фильтр по исполнителю: Даша' }).click()
  if (page.viewportSize()!.width < 768) await page.keyboard.press('Escape')
  const third = page.locator('[data-card-id="third"]')
  const first = page.locator(`[data-card-id="${original.id}"]`)
  const to = await point(first, .2)
  await pickUp(page, third)
  await page.mouse.move(to.x, to.y)
  await expect(first).toHaveAttribute('data-insert', '')
  await page.mouse.up()
  const actions = third.getByLabel('Действия с задачей')
  await actions.focus()
  await page.keyboard.press('Enter')
  await third.getByRole('button', { name: 'Ниже в колонке' }).focus()
  await page.keyboard.press('Enter')
  await expect(actions).toBeFocused()
  await expect.poll(async () => (await savedBoard(page)).sprints[0].cardOrder?.todo)
    .toEqual([original.id, 'hidden', 'third', 'second'])
  await (await showAssigneeFilters(page)).getByRole('button', { name: 'Показать все задачи' }).click()
  await expect(page.locator('[data-lane="todo"] .task-title')).toHaveText([original.title, 'hidden', 'third', 'second'])
})

test('отмена и отпускание вне доски, затем перенос в пустую колонку', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'На телефоне перенос в пустую колонку проверяем касанием')
  const { original } = await openBoard(page)
  const source = page.locator(`[data-card-id="${original.id}"]`)
  const empty = page.locator('[data-lane="done"]')
  const art = empty.locator('.column-empty-art')
  const hint = empty.locator('.column-empty-copy')
  const tail = empty.locator('.sprint-drop-tail')
  const to = await point(empty.locator('.column-empty'))
  const artPosition = await art.boundingBox()
  const hintPosition = await hint.boundingBox()
  await pickUp(page, source)
  await expect(page.locator('[data-lane="todo"] .column-empty')).toBeHidden()
  await page.mouse.move(to.x, to.y)
  await expect(tail).toHaveAttribute('data-insert', '')
  const highlightHeight = await tail.evaluate(async el => {
    await Promise.all(el.getAnimations().map(animation => animation.finished))
    return parseFloat(getComputedStyle(el, '::before').height)
  })
  expect(highlightHeight).toBeGreaterThan(0)
  expect(await art.boundingBox()).toEqual(artPosition)
  expect(await hint.boundingBox()).toEqual(hintPosition)
  await expect(hint).toBeVisible()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(hint).toBeVisible()
  await expect(page.locator('[data-insert], [data-drag-source], .sprint-drag-preview')).toHaveCount(0)
  await pickUp(page, source)
  await page.mouse.move(15, 15)
  await expect(page.locator('.sprint-drag-preview')).toBeVisible()
  await expect(page.locator('[data-insert]')).toHaveCount(0)
  await page.mouse.up()
  expect((await savedBoard(page)).sprints[0].cardOrder).toBeUndefined()
  await pickUp(page, source)
  await page.mouse.move(to.x, to.y)
  await page.mouse.up()
  await expect(empty.locator('.task-title')).toHaveText(original.title)
  await expect(hint).toBeHidden()
  await pickUp(page, empty.locator('.sprint-card-slot'))
  const doing = page.locator('[data-lane="doing"]')
  const destination = doing.locator('.sprint-card-slot').first()
  const away = await point(destination, .25)
  await page.mouse.move(away.x, away.y)
  await expect(destination).toHaveAttribute('data-insert', '')
  await expect(hint).toBeHidden()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(hint).toBeHidden()
  await pickUp(page, empty.locator('.sprint-card-slot'))
  await page.mouse.move(away.x, away.y)
  await page.mouse.up()
  await expect(doing.getByRole('button', { name: original.title, exact: true })).toBeVisible()
  await expect(art).toBeVisible()
  await expect(hint).toBeVisible()
})

test('долгое нажатие поднимает карточку и перелистывает колонки у края экрана', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'mobile', 'Проверка сенсорного ввода на узкой доске')
  const { original } = await openBoard(page)
  const slot = page.locator(`[data-card-id="${original.id}"]`)
  const empty = page.locator('[data-lane="done"]')
  const art = empty.locator('.column-empty-art')
  const idleArtTop = (await point(art, 0)).y
  const from = await point(slot.locator('.task-title'))
  const rect = (await page.locator('.board').boundingBox())!
  const client = await context.newCDPSession(page)
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: true })
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
  const ring = await page.locator('.card-hold-ring').boundingBox({ timeout: 1000 })
  expect(ring).not.toBeNull()
  expect(ring!.width).toBe(60)
  expect(ring!.x + ring!.width / 2).toBeCloseTo(from.x, 0)
  expect(ring!.y + ring!.height / 2).toBeCloseTo(from.y, 0)
  await expect(slot).not.toHaveAttribute('data-drag-source')
  await expect(slot).toHaveAttribute('data-drag-source', '')
  await expect(page.locator('.card-hold-ring')).toHaveCount(0)
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: rect.x + rect.width - 4, y: from.y }] })
  await expect(page.locator('.lane-tabs button').nth(1)).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => (await empty.boundingBox())!.x).toBeLessThan(30)
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x, y: from.y }] })
  const tail = empty.locator('.sprint-drop-tail')
  await expect(tail).toHaveAttribute('data-insert', '')
  await tail.evaluate(async el => { await Promise.all(el.getAnimations().map(animation => animation.finished)) })
  expect((await point(art, 0)).y).toBe(idleArtTop)
  await expect(empty.locator('.column-empty-copy')).toBeInViewport()
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(empty.locator('.task-title')).toHaveText(original.title)
  await expect(empty.locator('.column-empty')).toBeHidden()
  await expect.poll(async () => (await savedBoard(page)).sprints[0].cardOrder?.done).toEqual([original.id])
})

test('карточка сжимается над вкладкой спринта и переносится в выбранную колонку', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'mobile', 'Проверка сенсорного ввода на узкой доске')
  const { original, working } = await openBoard(page)
  const slot = page.locator(`[data-card-id="${original.id}"]`)
  const doing = page.locator('.lane-tabs').getByRole('button', { name: /^В работе/ })
  await page.locator('.sprint-page').evaluate(element => {
    const header = element.querySelector('.lane-tab-bar')!
    const stickyTop = parseFloat(getComputedStyle(header).insetBlockStart)
    element.scrollTop = header.getBoundingClientRect().top - element.getBoundingClientRect().top - stickyTop
  })
  await expect(slot.locator('.task-title')).toBeInViewport()
  const from = await point(slot.locator('.task-title'))
  const client = await context.newCDPSession(page)
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: true })
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
  await expect(slot).toHaveAttribute('data-drag-source', '')

  const preview = page.locator('.card-drag-surface')
  await expect(page.locator('.sprint-drop-layer')).toHaveCount(0)
  const target = await point(doing, .25)
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [target] })
  await expect(doing).toHaveAttribute('data-insert', '')
  await expect(doing).toHaveCSS('outline-style', 'dashed')
  await expect(preview).toHaveAttribute('data-compact', '')
  await expect(preview).toHaveCSS('height', '36px')
  await expect(preview.locator('.task-title')).toHaveCSS('opacity', '0')
  await expect(preview.locator('.task-number')).toHaveText(/^#\d+$/)
  const chip = (await preview.boundingBox())!
  const avatar = (await preview.locator('.assignee-trigger > .face').boundingBox())!
  const number = (await preview.locator('.task-number').boundingBox())!
  expect(avatar.x).toBeCloseTo(chip.x + 8, 0)
  expect(number.x).toBeCloseTo(avatar.x + avatar.width + 7, 0)
  expect(chip.y + chip.height).toBeLessThan(target.y)

  // The original title can scroll under the sticky tabs when edge scrolling starts.
  // Leave the tabs via the middle of the board, away from either scroll edge.
  const middle = { x: from.x, y: page.viewportSize()!.height / 2 }
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [middle] })
  await expect(preview).not.toHaveAttribute('data-compact')
  await expect(doing).not.toHaveAttribute('data-insert')
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [await point(doing)] })
  await expect(doing).toHaveAttribute('data-insert', '')
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(preview).toHaveCount(0)
  await expect(doing).not.toHaveAttribute('data-insert')
  await expect.poll(async () => {
    const saved = await savedBoard(page)
    const card = saved.items.find(item => item.id === original.id)
    return [card?.lane, card?.sprintId, saved.sprints[0].cardOrder?.doing?.at(-1)]
  }).toEqual(['doing', original.sprintId, original.id])
  await doing.click()
  await expect(page.locator(`[data-lane="doing"] [data-card-id="${working.id}"]`)).toBeInViewport()
  await expect(slot).toBeInViewport()
})

test('быстрый свайп по заголовку листает доску, а короткое касание открывает задачу', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'mobile', 'Проверка сенсорного ввода на узкой доске')
  const { original, working } = await openBoard(page)
  const title = page.locator(`[data-card-id="${original.id}"] .task-title`)
  const from = await point(title)
  const client = await context.newCDPSession(page)
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: true })
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
  for (const dx of [35, 90, 145]) {
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x - dx, y: from.y }] })
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(page.locator('.lane-tabs button').nth(1)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.card-hold-ring, .sprint-drag-preview, .task-page')).toHaveCount(0)
  expect((await savedBoard(page)).items.find(item => item.id === original.id)?.lane).toBe('todo')

  const tap = await point(page.locator(`[data-card-id="${working.id}"] .task-title`))
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [tap] })
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(page).toHaveURL(new RegExp(`/task/${working.id}$`))
})

test('последний перенос мышью сохраняется при незавершённой смене статуса через меню', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Проверка последовательности записи')
  const { original } = await openBoard(page)
  const slot = page.locator(`[data-card-id="${original.id}"]`)
  await page.request.post('/__test/control', { data: { delayNextMove: 1000 } })
  const pendingRequest = page.waitForRequest(request => request.url().endsWith('/move'))
  const completedRequest = page.waitForResponse(response => response.url().endsWith('/move') && response.ok())
  await slot.getByLabel('Действия с задачей').click()
  await page.getByRole('button', { name: 'В «В работе»' }).click()
  await pendingRequest
  await pickUp(page, slot)
  const empty = page.locator('[data-lane="done"]')
  const to = await point(empty.locator('.column-empty'))
  await page.mouse.move(to.x, to.y)
  await page.mouse.up()
  await expect(empty.locator('.task-title')).toHaveText(original.title)
  await expect.poll(async () => {
    const saved = await savedBoard(page)
    return [saved.items.find(item => item.id === original.id)?.lane, saved.sprints[0].cardOrder?.done]
  }).toEqual(['done', [original.id]])
  await completedRequest
  await page.reload()
  await expect(empty.locator('.task-title')).toHaveText(original.title)
})

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`после отпускания карточка и сосед занимают свои места (motion: ${motion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion })
    const { original } = await openBoard(page)
    const source = page.locator(`[data-card-id="${original.id}"]`)
    const neighbor = page.locator('[data-card-id="hidden"] article')
    const target = await point(neighbor, .8)
    await pickUp(page, source)
    await page.mouse.move(target.x + 42, target.y)
    await expect(page.locator('[data-card-id="second"]')).toHaveAttribute('data-insert', '')
    const held = (await page.locator('.sprint-drag-preview').boundingBox())!
    const neighborStart = (await neighbor.boundingBox())!

    // Freeze the release frame so geometry checks do not depend on runner speed.
    await page.evaluate(() => {
      window.addEventListener('pointerup', () => {
        for (const card of document.querySelectorAll('.sprint-card-slot article')) {
          for (const animation of card.getAnimations()) animation.pause()
        }
      }, { once: true })
    })
    await page.mouse.up()
    await expect(page.locator('[data-lane="todo"] .sprint-card-slot').nth(1)).toHaveAttribute('data-card-id', original.id)

    for (const [card, start] of [[source.locator('article'), held], [neighbor, neighborStart]] as const) {
      const samples = await card.evaluate(el => {
        const animation = el.getAnimations().find(a =>
          (a.effect as KeyframeEffect).getKeyframes().some(frame => 'translate' in frame))
        if (!animation) return null
        const duration = Number(animation.effect!.getComputedTiming().duration)
        const points = [0, duration / 2, duration].map(time => {
          animation.currentTime = time
          const { x, y } = el.getBoundingClientRect()
          return { x, y }
        })
        animation.finish()
        return points
      })
      if (motion === 'reduce') {
        expect(samples).toBeNull()
      } else {
        expect(samples).not.toBeNull()
        const [first, middle, last] = samples!
        expect(Math.hypot(first.x - start.x, first.y - start.y)).toBeLessThan(2)
        const distance = (at: typeof first) => Math.hypot(at.x - last.x, at.y - last.y)
        expect(distance(middle)).toBeGreaterThan(1)
        expect(distance(middle)).toBeLessThan(distance(first))
        const slot = (await card.locator('..').boundingBox())!
        expect(Math.hypot(last.x - slot.x, last.y - slot.y)).toBeLessThan(1)
      }
    }
  })
}
