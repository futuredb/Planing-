import { expect, test } from '@playwright/test'
import { createSeed } from '../src/seed'

test('длинное название занимает одну строку и прокручивается независимо от номера', async ({ page }) => {
  const state = createSeed()
  const task = state.items.find(item => item.lane === 'todo')!
  task.title = 'Подсказки в форме, если банк не находится. Проверить новую форму и показать ссылку на поддержку в интерфейсе'
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBeTruthy()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/#/sprint')

  const title = page.getByRole('button', { name: task.title, exact: true })
  const card = page.locator('.task-card').filter({ has: title })
  const text = title.locator('.task-title-text')
  const offset = () => text.evaluate(el => el.getBoundingClientRect().left - el.parentElement!.getBoundingClientRect().left)
  await expect(title).toBeVisible()
  const size = await text.evaluate(el => ({
    height: el.getBoundingClientRect().height, lineHeight: parseFloat(getComputedStyle(el).lineHeight),
    contentWidth: el.scrollWidth, visibleWidth: el.clientWidth,
  }))
  expect(size.height).toBeCloseTo(size.lineHeight, 0)
  expect(size.contentWidth).toBeGreaterThan(size.visibleWidth)
  const avatar = card.locator('.task-title-line .assignee-trigger')
  const number = card.locator('.task-card-bottom .task-number')
  const avatarBox = (await avatar.boundingBox())!
  const titleBox = (await title.boundingBox())!
  expect(avatarBox.x + avatarBox.width).toBeLessThanOrEqual(titleBox.x)
  expect(Math.abs(avatarBox.y + avatarBox.height / 2 - titleBox.y - titleBox.height / 2)).toBeLessThan(1)
  const description = (await card.locator('.task-preview').boundingBox())!
  const footer = (await card.locator('.task-card-bottom').boundingBox())!
  expect(description.y - (avatarBox.y + avatarBox.height)).toBeCloseTo(8, 1)
  expect(footer.y - (description.y + description.height)).toBeCloseTo(6, 1)
  const numberStart = (await number.boundingBox())!
  expect(numberStart.y).toBeGreaterThan(avatarBox.y + avatarBox.height)
  expect(numberStart.x).toBeCloseTo(avatarBox.x, 0)

  if (await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)) {
    await number.hover()
    await expect.poll(offset).toBeLessThan(-1)
    await text.evaluate(el => el.getAnimations().forEach(animation => animation.finish()))
    const remaining = await text.evaluate(el => el.getBoundingClientRect().right - el.parentElement!.getBoundingClientRect().right)
    expect(Math.abs(remaining)).toBeLessThan(1)
    expect(await number.boundingBox()).toEqual(numberStart)
    await card.locator('.task-preview').hover()
    expect(await offset()).toBe(0)
    await title.hover()
    await expect(title).toHaveCSS('text-decoration-line', 'none')
    await expect.poll(offset).toBeLessThan(-1)
    await card.getByRole('button', { name: 'Действия с задачей' }).hover()
    expect(await offset()).toBe(0)
    await card.hover({ position: { x: 20, y: 6 } })
    expect(await offset()).toBe(0)
  }

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await title.focus()
  expect(await offset()).toBe(0)
  await title.press('Enter')
  await expect(page.getByRole('main', { name: `Задача: ${task.title}` })).toBeVisible()
})

test('приоритет занимает место молнии и числа, длинный заголовок списка не расширяет таблицу', async ({ page }) => {
  const state = createSeed()
  const [rated, unrated] = state.items
  rated.title = 'Подсказки в форме, если банк не находится. '.repeat(8).trim()
  rated.priorityScore = 7.4
  unrated.scores = {}
  delete unrated.priorityScore
  for (const task of [rated, unrated]) {
    task.lane = 'backlog'
    task.parentId = task.sprintId = null
  }
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBeTruthy()
  await page.goto('/')
  await page.getByRole('button', { name: 'Задачи', exact: true }).click()
  if (page.viewportSize()!.width < 768) {
    await page.getByRole('complementary', { name: 'Сводка по колонкам' })
      .getByRole('button', { name: 'Не разобрано', exact: true }).click()
  }

  const score = page.getByRole('button', { name: `Открыть оценку задачи «${rated.title}», 7,4`, exact: true })
  async function expectScores() {
    await expect(score).toHaveText('7,4')
    await expect(score.locator('svg')).toHaveCount(0)
    await expect(score.locator('..').locator('.ai-score-button svg')).toBeVisible()
    const empty = page.getByRole('button', { name: `Открыть оценку задачи «${unrated.title}», без оценки`, exact: true })
    await expect(empty).toHaveText('—')
    await expect(empty).toHaveAttribute('title', 'Задать приоритет')
  }
  await expectScores()
  await page.getByRole('button', { name: 'Список', exact: true }).click()
  await expectScores()

  const title = page.getByRole('button', { name: rated.title, exact: true })
  const text = title.locator('.task-title-text')
  expect(await text.evaluate(el => el.scrollWidth > el.clientWidth && el.clientHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight)))).toBe(true)
  expect(await page.locator('.backlog-table-wrap').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  if (await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)) {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const number = title.locator('..').locator('.task-number')
    const position = await number.boundingBox()
    const offset = () => text.evaluate(el => el.getBoundingClientRect().left - el.parentElement!.getBoundingClientRect().left)
    await number.hover()
    await expect.poll(offset).toBeLessThan(-1)
    if (page.viewportSize()!.width >= 768) {
      await page.locator('.list-subject').filter({ has: title }).hover({ position: { x: 1, y: 1 } })
    } else {
      await score.hover()
    }
    expect(await offset()).toBe(0)
    await title.hover()
    await expect(title).toHaveCSS('text-decoration-line', 'none')
    await expect.poll(offset).toBeLessThan(-1)
    await text.evaluate(el => el.getAnimations().forEach(animation => animation.finish()))
    expect(await text.evaluate(el => Math.abs(el.getBoundingClientRect().right - el.parentElement!.getBoundingClientRect().right))).toBeLessThan(1)
    expect(await number.boundingBox()).toEqual(position)
    await score.hover()
    expect(await offset()).toBe(0)
  }
  await score.click()
  const picker = page.getByRole('group', { name: 'Критерии приоритета' })
  await expect(picker.getByRole('slider').first()).toBeFocused()
  await expect(score).toHaveText('7,4')
  await expect(picker.getByRole('spinbutton')).toHaveCount(0)
})
