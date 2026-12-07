import { expect, test } from '@playwright/test'
import { openBoardSection } from './board-navigation'
import { createSeed } from '../src/seed'
import { nextMonday, sprintName } from '../src/dates'
import { selectTaskSection } from './task-sections'

test('перенос в спринт доступен рядом с задачей, метаданные и удаление находятся в свойствах', async ({ page }) => {
  const board = createSeed()
  const item = board.items.find(task => task.lane === 'backlog')!
  item.authorId = board.members[0].id
  expect((await page.request.post('/__test/reset', { data: board })).ok()).toBe(true)
  await page.goto(`/#/backlog/${board.sprints[0].id}/task/${item.id}`)
  const task = page.getByRole('main', { name: `Задача: ${item.title}` })
  const header = page.getByRole('banner')
  const properties = task.getByRole('complementary', { name: 'Свойства задачи' })
  const mobile = page.viewportSize()!.width < 768
  await expect(header.getByRole('button', { name: 'Комментарии' })).toHaveCount(0)
  await selectTaskSection(page, 'Комментарии')
  await expect(task.getByRole('textbox', { name: 'Написать комментарий' })).toBeVisible()
  await selectTaskSection(page, 'Свойства')
  await expect(properties.getByLabel(`Автор задачи: ${board.members[0].name}`)).toBeVisible()
  await expect(properties.locator('time')).toHaveAttribute('datetime', new Date(item.createdAt).toISOString())
  await expect(properties.locator('.task-property-value .task-number')).toHaveText(/^#\d+$/)
  await expect(task.locator('.drawer-details .drawer-author, .drawer-details time')).toHaveCount(0)
  await expect(properties.getByRole('slider', { name: 'Напряг' })).toBeVisible()
  await expect(properties.getByRole('button', { name: 'Удалить задачу', exact: true })).toBeVisible()
  await selectTaskSection(page, 'Задача')
  const actions = (mobile ? task : header).getByRole('group', { name: 'Перенос задачи' })
  const current = actions.getByRole('button', { name: 'В этот спринт' })
  const next = actions.getByRole('button', { name: 'На следующий спринт' })
  await expect(actions.locator('svg')).toHaveCount(0)
  const searchTrigger = (mobile ? task : header).getByRole('button', { name: 'Поиск задач' })
  const search = (await (mobile ? searchTrigger : header.getByRole('search')).boundingBox())!
  const button = (await current.boundingBox())!
  const gap = mobile ? button.y - search.y - search.height : button.x - search.x - search.width
  expect(gap).toBeGreaterThanOrEqual(8)
  await searchTrigger.click()
  const field = header.getByRole('searchbox')
  await expect(field).toBeFocused()
  if (!mobile && await current.isVisible()) {
    await expect.poll(async () => {
      const box = (await header.getByRole('search').boundingBox())!
      return (await current.boundingBox())!.x - box.x - box.width
    }).toBeGreaterThanOrEqual(8)
  }
  await field.press('Escape')
  await expect(searchTrigger).toBeFocused()
  await expect(header.getByRole('button', { name: 'Реакции', exact: true })).toHaveCount(0)
  await expect(header.getByRole('group', { name: 'Избранные реакции' })).toHaveCount(0)
  await expect((mobile ? header : task).getByRole('button', { name: 'В этот спринт' })).toHaveCount(0)
  await expect(current).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  expect(await next.evaluate(button => getComputedStyle(button).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)')
  const savedSprint = async () => {
    const saved = await (await page.request.get('/api/state')).json()
    return saved.items.find((entry: { id: string }) => entry.id === item.id).sprintId
  }
  await current.click()
  await expect.poll(savedSprint).toBe(board.sprints[0].id)
  await next.click()
  await expect.poll(savedSprint).toBe(nextMonday(board.sprints[0].id))
  await task.getByRole('button', { name: 'Назад', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Реакции', exact: true })).toBeVisible()
  await expect(next).toHaveCount(0)
})

test('хлебные крошки сохраняют путь между задачами и возвращают в выбранный спринт', async ({ page }) => {
  const board = createSeed()
  const first = board.items.find(item => item.lane === 'todo')!
  const second = board.items.find(item => item.id !== first.id)!
  const third = board.items.find(item => item.id !== first.id && item.id !== second.id)!
  first.relatedIds = [second.id]
  second.relatedIds = [first.id, third.id]
  third.relatedIds = [second.id]
  const sprint = board.sprints[0]
  expect((await page.request.post('/__test/reset', { data: board })).ok()).toBeTruthy()
  await page.goto('/#/sprint')
  const mobile = page.viewportSize()!.width < 768
  const crumbs = page.getByRole('navigation', { name: 'Хлебные крошки' })
  const task = page.getByRole('main', { name: /Задача:/ })
  const relations = task.getByRole('list', { name: 'Список связей' })
  await page.getByRole('button', { name: first.title, exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('main')).toHaveCount(1)
  await expect(crumbs.locator('a, strong')).toHaveCount(mobile ? 0 : 2)
  await selectTaskSection(page, 'Свойства')
  await relations.getByRole('button', { name: second.title, exact: true }).click()
  await selectTaskSection(page, 'Свойства')
  await relations.getByRole('button', { name: third.title, exact: true }).click()
  const lastUrl = page.url()
  await page.reload()
  await expect(crumbs.locator('a, strong')).toHaveCount(mobile ? 0 : 4)
  if (!mobile) await expect(crumbs.locator('[aria-current="page"]')).toHaveText(third.title)
  await expect(task.getByLabel('Название задачи')).toHaveValue(third.title)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  await page.goBack()
  await expect(task).toHaveAccessibleName(`Задача: ${second.title}`)
  await page.goForward()
  await expect(page).toHaveURL(lastUrl)
  if (mobile) {
    await task.getByRole('button', { name: 'Назад' }).click()
    await expect(task).toHaveAccessibleName(`Задача: ${second.title}`)
    await task.getByRole('button', { name: 'Назад' }).click()
    await expect(task).toHaveAccessibleName(`Задача: ${first.title}`)
  } else {
    await crumbs.getByRole('link', { name: first.title }).click()
    await expect(crumbs.locator('a, strong')).toHaveCount(2)
  }
  await selectTaskSection(page, 'Свойства')
  await relations.getByRole('button', { name: second.title, exact: true }).click()
  await selectTaskSection(page, 'Свойства')
  await relations.getByRole('button', { name: first.title, exact: true }).click()
  await expect(crumbs.locator('a, strong')).toHaveCount(mobile ? 0 : 2)
  await task.getByLabel('Название задачи').fill('Новое название')
  if (mobile) {
    const back = task.getByRole('button', { name: 'Назад' })
    for (const title of [second.title, 'Новое название']) {
      await back.click()
      await expect(task).toHaveAccessibleName(`Задача: ${title}`)
    }
    await back.click()
  } else {
    await expect(crumbs.locator('[aria-current="page"]')).toHaveText('Новое название')
    await crumbs.getByRole('link', { name: sprintName(sprint.weekStart) }).click()
  }
  await expect(page.getByRole('banner').getByRole('heading', { name: 'Спринт', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Новое название', exact: true })).toBeVisible()
})

test('прямая ссылка из общего бэклога возвращает в бэклог и сохраняет выбранную неделю спринта', async ({ page }) => {
  const board = createSeed()
  const item = board.items.find(task => task.lane === 'backlog')!
  const next = board.sprints[1]
  expect((await page.request.post('/__test/reset', { data: board })).ok()).toBeTruthy()
  await page.goto('/#/sprint')
  await page.getByRole('button', { name: 'Следующая неделя' }).click()
  await openBoardSection(page, 'Задачи')
  if (page.viewportSize()!.width < 768) await page.getByRole('button', { name: 'Список', exact: true }).click()
  await page.getByRole('button', { name: item.title, exact: true }).click()
  const tab = await page.context().newPage()
  await tab.goto(page.url())
  const crumbs = tab.getByRole('navigation', { name: 'Хлебные крошки' })
  await expect(tab.getByRole('main').getByLabel('Название задачи')).toHaveValue(item.title)
  if (page.viewportSize()!.width < 768) await tab.getByRole('button', { name: 'Назад' }).click()
  else await crumbs.getByRole('link', { name: 'Задачи' }).click()
  await expect(tab.getByRole('banner').getByRole('heading', {name: 'Задачи'})).toBeVisible()
  await expect(tab.getByRole('group', {name: 'Выбор недели'})).toHaveCount(0)
  await openBoardSection(tab, 'Спринт')
  await expect(tab.getByRole('banner').getByRole('heading', { name: 'Спринт', exact: true })).toBeVisible()
  await expect(tab.locator('.sprint-name')).toHaveText(sprintName(next.weekStart))
  await tab.close()
})

test('поиск со страницы задачи сохраняет черновик комментария', async ({ page }) => {
  const board = createSeed()
  const item = board.items.find(task => task.lane === 'todo')!
  expect((await page.request.post('/__test/reset', { data: board })).ok()).toBeTruthy()
  await page.goto('/#/sprint')
  await page.getByRole('button', { name: item.title, exact: true }).click()
  await selectTaskSection(page, 'Комментарии')
  const comment = page.getByRole('textbox', { name: 'Написать комментарий' })
  await comment.fill('Вернусь к этому вопросу')
  await page.getByRole('button', { name: 'Поиск задач', exact: true }).click()
  const input = page.getByRole('searchbox')
  await input.fill(item.title)
  await expect(page.getByRole('main')).toHaveCount(1)
  await expect(page.getByRole('heading', { name: 'Результаты поиска' })).toBeVisible()
  await input.press('Escape')
  await expect(comment).toHaveValue('Вернусь к этому вопросу')
  await expect(page.getByRole('main')).toHaveCount(1)
})

test('на телефоне разделы задачи изолированы, а критерии доступны при ручной оценке', async ({ page }) => {
  test.skip(page.viewportSize()!.width >= 768)
  await page.setViewportSize({ width: 320, height: 680 })
  const board = createSeed()
  const item = board.items.find(task => task.lane === 'backlog')!
  item.priorityScore = 7
  board.comments.push({ id: 'mobile-comment', itemId: item.id, authorId: 'm2', text: 'Проверили на телефоне', createdAt: Date.now() })
  expect((await page.request.post('/__test/reset', { data: board })).ok()).toBe(true)
  await page.goto(`/#/backlog/${board.sprints[0].id}/task/${item.id}`)

  const task = page.getByRole('main')
  const sections = task.getByRole('navigation', { name: 'Разделы задачи' })
  const details = task.getByRole('textbox', { name: 'Название задачи' })
  const discussion = task.getByRole('region', { name: 'Комментарии', exact: true })
  const properties = task.getByRole('complementary', { name: 'Свойства задачи' })
  await expect(details).toBeVisible()
  await expect(discussion).toBeHidden()
  await expect(properties).toBeHidden()
  await expect(page.getByRole('navigation', { name: 'Хлебные крошки' })).toHaveCount(0)
  const actions = task.getByRole('group', { name: 'Перенос задачи' })
  const contentWidth = await task.locator('.drawer-details').evaluate(node => {
    const style = getComputedStyle(node)
    return node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  })
  expect((await actions.boundingBox())!.width).toBeCloseTo(contentWidth, 0)
  await expect(sections.getByRole('link', { name: 'Свойства' })).toHaveCSS('-webkit-tap-highlight-color', 'rgba(0, 0, 0, 0)')
  await expect(sections).toHaveCSS('grid-template-columns', /px .+px .+px/)
  await expect(sections.getByRole('link', { name: 'Задача', exact: true })).toHaveAttribute('aria-current', 'location')

  await selectTaskSection(page, 'Свойства')
  await expect(sections.getByRole('link', { name: 'Свойства' })).toHaveAttribute('aria-current', 'location')
  await expect(properties).toBeVisible()
  await expect(details).toBeHidden()
  await expect(discussion).toBeHidden()
  await expect(properties.getByRole('spinbutton', { name: 'Оценка приоритета' })).toHaveValue('7')
  await expect(properties.getByRole('button', { name: 'Критерии оценки', exact: true })).toHaveCount(0)
  const criterion = properties.getByRole('slider', { name: 'Охват' })
  await criterion.fill('2')
  await expect(criterion).toHaveValue('2')
  await expect.poll(async () => {
    const saved = await page.request.get('/api/state').then(response => response.json())
    return saved.items.find((candidate: { id: string }) => candidate.id === item.id).scores['c-reach']
  }).toBe(2)

  await selectTaskSection(page, 'Комментарии')
  await expect(sections.getByRole('link', { name: 'Комментарии' })).toHaveAttribute('aria-current', 'location')
  await expect(discussion.getByText('Проверили на телефоне')).toBeVisible()
  await expect(details).toBeHidden()
  await expect(properties).toBeHidden()
  const composer = discussion.getByRole('textbox', { name: 'Написать комментарий' })
  await expect(composer).toBeInViewport()
  await composer.fill('Черновик ответа')
  await selectTaskSection(page, 'Задача')
  await expect(discussion).toBeHidden()
  await selectTaskSection(page, 'Комментарии')
  await expect(composer).toHaveValue('Черновик ответа')
  await expect(page).toHaveURL(/section=comments$/)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('свойства задачи остаются доступны при прокрутке деталей и обсуждения', async ({ page }) => {
  const board = createSeed()
  const item = board.items.find(task => task.lane === 'todo')!
  item.body = 'Подробное описание задачи.\n'.repeat(100)
  board.comments = Array.from({ length: 60 }, (_, i) => ({
    id: 'comment-' + i, itemId: item.id, authorId: 'm2', text: 'Комментарий ' + i, createdAt: Date.now() + i,
  }))
  expect((await page.request.post('/__test/reset', { data: board })).ok()).toBeTruthy()
  await page.goto('/#/sprint')
  await page.getByRole('button', { name: item.title, exact: true }).click()
  const main = page.getByRole('main', { name: 'Задача: ' + item.title })
  const properties = main.getByRole('complementary', { name: 'Свойства задачи' })
  const owner = properties.getByRole('combobox', { name: 'Исполнитель' })
  const content = main.locator('.drawer-content')
  const wide = page.viewportSize()!.width >= 900
  await selectTaskSection(page, 'Свойства')
  const initial = (await owner.boundingBox())!
  if (wide) {
    const workspace = (await main.boundingBox())!
    const panel = (await properties.boundingBox())!
    const heading = properties.getByRole('heading', { name: 'Свойства', exact: true })
    const inset = (await heading.boundingBox())!.y - panel.y
    expect(panel.y).toBeCloseTo(workspace.y, 0)
    expect(panel.height).toBeCloseTo(workspace.height, 0)
    expect(inset).toBeGreaterThan(0)
    const divider = await main.locator('.task-sheet').evaluate(el => {
      const style = getComputedStyle(el, '::after')
      return [parseFloat(style.marginTop), parseFloat(style.marginBottom)]
    })
    expect(divider).toEqual([inset, inset])
    const scroll = properties.locator('.task-properties-scroll')
    const remove = properties.getByRole('button', { name: 'Удалить задачу' })
    await expect(remove).toBeInViewport({ ratio: 1 })
    const pinned = await remove.boundingBox()
    await expect(scroll).not.toHaveAttribute('data-fade-top')
    await expect(scroll).toHaveAttribute('data-fade-bottom', '')
    await scroll.evaluate((el, by) => { el.scrollTop = by }, inset)
    await expect(scroll).toHaveAttribute('data-fade-top', '')
    await expect(scroll).toHaveAttribute('data-fade-bottom', '')
    expect(await remove.boundingBox()).toEqual(pinned)
    expect((await heading.boundingBox())!.y).toBeCloseTo(workspace.y, 0)
    expect(await heading.evaluate(el => {
      const { x, y } = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(x + 3, y + 3))
    })).toBe(true)
    await scroll.evaluate(el => { el.scrollTop = el.scrollHeight })
    await expect(scroll).not.toHaveAttribute('data-fade-bottom')
    await expect(scroll).toHaveAttribute('data-fade-top', '')
    expect(await remove.boundingBox()).toEqual(pinned)
    const lastRange = (await properties.getByRole('slider').last().boundingBox())!
    expect(lastRange.y + lastRange.height).toBeLessThan(pinned!.y)
    const toggle = properties.getByRole('button', { name: 'Критерии оценки', exact: true })
    await toggle.click()
    await expect(scroll).not.toHaveAttribute('data-fade-bottom')
    expect(await remove.boundingBox()).toEqual(pinned)
    await toggle.click()
    await scroll.evaluate(el => { el.scrollTop = 0 })
    await expect(scroll).not.toHaveAttribute('data-fade-top')
    const description = (await main.getByRole('textbox', { name: 'Описание задачи' }).boundingBox())!
    expect(panel.x + panel.width).toBeCloseTo(workspace.x + workspace.width, 0)
    expect(description.x - workspace.x).toBeCloseTo(panel.x - description.x - description.width, 0)
    const left = (await content.boundingBox())!
    expect(initial.x).toBeGreaterThanOrEqual(left.x + left.width)
    await main.locator('.detail-file-button').scrollIntoViewIfNeeded()
    expect(await content.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
    expect(await owner.boundingBox()).toEqual(initial)
    await expect(main.locator('.detail-file-button')).toBeInViewport()
  } else {
    await owner.scrollIntoViewIfNeeded()
    await expect(owner).toBeInViewport()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width)
  }

  await selectTaskSection(page, 'Комментарии')
  const composer = main.getByRole('textbox', { name: 'Написать комментарий' })
  await composer.click()
  await expect(composer).toBeFocused()
  await expect(composer).toBeInViewport()
  const firstComment = main.getByText('Комментарий 0', { exact: true })
  await firstComment.scrollIntoViewIfNeeded()
  await expect(firstComment).toBeInViewport()
  if (wide) expect(await owner.boundingBox()).toEqual(initial)
  else if (page.viewportSize()!.width < 768) await selectTaskSection(page, 'Свойства')
  else await main.getByRole('button', { name: 'Свойства задачи' }).click()
  await owner.click()
  await properties.getByRole('option', { name: 'Ваня', exact: true }).click()
  await expect(owner).toHaveText('Ваня')
  await expect(properties.getByRole('region', { name: 'Связанные задачи' })).toBeVisible()
})
