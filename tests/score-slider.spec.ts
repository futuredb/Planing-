import { expect, test } from '@playwright/test'
import { createSeed } from '../src/seed'
import type { ResearchState } from '../src/trendwatch'
import type { AppState } from '../src/types'
import { openBoardSection } from './board-navigation'

test('дробная оценка ИИ сохраняется при возврате, а бейдж не меняет ширину', async ({ page }, info) => {
  const state = createSeed()
  const item = { ...state.items[0], id: 'rated', lane: 'inbox' as const, sprintId: null, parentId: null, priorityScore: 7.3 }
  state.items = [item]
  state.comments = []
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBe(true)
  if (info.project.name === 'tablet') {
    await page.addInitScript(() => localStorage.setItem('funban-font', 'open-runde'))
  }

  const job: NonNullable<ResearchState['job']> = {
    id: 'test-review', status: 'ready', stage: 'evaluating', createdAt: Date.now(),
    context: { audience: '', goal: '', geography: '', horizon: '' },
    snapshot: { title: item.title, body: item.body, scores: item.scores, criteria: state.criteria },
    stale: false, message: null, evidence: [], decision: null,
    recommendation: { score: 7.5, verdict: 'recommend', summary: 'Тестовая рекомендация', relatedTasks: [] },
  }
  const research: ResearchState = { available: true, mode: 'codex', configurationMessage: null, job }
  const initialResponse = Promise.withResolvers<void>()
  let responseGate = initialResponse.promise
  await page.route('**/api/items/rated/trendwatch', async route => {
    await responseGate
    await route.fulfill({ json: research })
  })

  await page.goto('/#/backlog')
  const pair = page.locator('.backlog-score-pair')
  const ai = pair.locator('.ai-score-button')
  const manual = pair.locator('.backlog-priority')
  await expect(ai).toHaveText('—')
  await expect(manual).toHaveText('7,3')
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  const width = (await pair.boundingBox())!.width
  const expectStableWidth = async () => {
    expect((await pair.boundingBox())!.width).toBe(width)
    const settledWidth = await pair.evaluate(async element => {
      await Promise.allSettled(element.getAnimations({ subtree: true }).map(animation => animation.finished))
      return element.getBoundingClientRect().width
    })
    expect(settledWidth).toBe(width)
  }
  initialResponse.resolve()
  await expect(ai).toHaveText('7,5')
  await expectStableWidth()

  const refreshResponse = Promise.withResolvers<void>()
  responseGate = refreshResponse.promise
  await page.getByRole('button', { name: 'Список', exact: true }).click()
  await expect(page.getByRole('table').locator('.ai-score-button')).toHaveText('7,5', { timeout: 2500 })
  await openBoardSection(page, 'Спринт')
  await openBoardSection(page, 'Задачи')
  await expect(ai).toHaveText('7,5', { timeout: 2500 })
  await expectStableWidth()
  await page.reload()
  await expect(ai).toHaveText('7,5', { timeout: 2500 })
  await expect(manual).toHaveText('7,3')

  research.job = { ...job, recommendation: { score: 6.235, verdict: 'recommend', summary: 'Обновлённая оценка', relatedTasks: [] } }
  refreshResponse.resolve()
  await expect(ai).toHaveText('6,235')
  await expectStableWidth()
  research.job = null
  await page.reload()
  await expect(ai).toHaveText('—')
  await expectStableWidth()
})

test('компактная оценка сохраняется с карточки и меняет сортировку после закрытия', async ({ page }) => {
  const state = createSeed()
  const base = { ...state.items[0], lane: 'inbox' as const, parentId: null, sprintId: null, scores: {} }
  state.items = [{ ...base, id: 'rated', priorityScore: 7.5 }, { ...base, id: 'other', priorityScore: 6 }]
  state.comments = []
  await page.request.post('/__test/reset', { data: state })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/#/backlog')
  const column = page.locator('#matrix-column-inbox')
  const cards = column.locator('.sprint-card-slot')
  const trigger = column.locator('[data-card-id="rated"] .backlog-priority')
  const picker = page.getByRole('group', { name: 'Критерии приоритета' })
  const pair = column.locator('[data-card-id="rated"] .backlog-score-pair')
  const ai = pair.getByRole('button', { name: /ИИ/ })
  const reach = picker.getByRole('slider', { name: 'Охват' })
  const rowLayout = () => picker.locator('.score-control').evaluateAll(rows => rows.map(row => {
    const label = row.querySelector('label')!
    const text = document.createRange()
    text.selectNodeContents(label)
    return { lines: text.getClientRects().length, label: label.clientWidth, rail: row.querySelector('.score-slider')!.clientWidth }
  }))
  await expect(trigger).toHaveText('7,5')
  await expect(ai).toHaveText('—')
  const pairBox = (await pair.boundingBox())!
  const leftBox = (await ai.boundingBox())!
  const rightBox = (await trigger.boundingBox())!
  expect(leftBox.x).toBe(pairBox.x)
  expect(rightBox.x).toBe(leftBox.x + leftBox.width)
  expect(leftBox.width + rightBox.width).toBe(pairBox.width)
  await expect(ai.locator('svg')).toBeVisible()
  await expect(trigger.locator('svg')).toHaveCount(0)
  const divider = await trigger.evaluate(el => {
    const style = getComputedStyle(el, '::before')
    return { width: style.width, color: style.backgroundColor }
  })
  expect(divider.width).toBe('1px')
  await expect(pair).toHaveCSS('outline-width', divider.width)
  await expect(pair).toHaveCSS('outline-color', divider.color)
  await expect(pair).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(pair).toHaveCSS('background-image', /^linear-gradient/)
  const background = () => trigger.evaluate(el => getComputedStyle(el).backgroundColor)
  const resting = await background()
  await trigger.hover()
  const highlighted = await background()
  expect(highlighted).not.toBe(resting)
  await expect(ai).toHaveCSS('background-color', resting)
  await ai.hover()
  await expect(ai).toHaveCSS('background-color', highlighted)
  await expect(trigger).toHaveCSS('background-color', resting)
  await trigger.click()
  await expect(reach).toBeFocused()
  await reach.hover()
  await expect(page.getByRole('dialog', { name: 'Рекомендация ИИ' })).toHaveCount(0)
  await expect(trigger).toHaveCSS('background-color', highlighted)
  await expect(column.locator('[data-card-id="other"] .backlog-priority')).toHaveCSS('background-color', resting)
  expect(await picker.getByRole('slider').count()).toBe(state.criteria.length)
  const withUnified = await rowLayout()
  for (const row of withUnified) expect(row.lines).toBe(1)
  await expect(picker.locator(':scope > *')).toHaveCount(state.criteria.length)
  await expect(picker.getByRole('spinbutton')).toHaveCount(0)
  const before = await reach.boundingBox()
  const panelBox = await picker.boundingBox()
  for (const [key, total] of [['End', '10'], ['Home', '—'], ['ArrowRight', '1,7'], ['ArrowRight', '3,3'], ['ArrowRight', '5'], ['ArrowLeft', '3,3']]) {
    await reach.press(key)
    await expect(trigger).toHaveText(total)
    expect(await picker.boundingBox()).toEqual(panelBox)
  }
  await expect(reach).toHaveValue('1')
  await expect(trigger).toHaveText('3,3')
  await expect(cards.first()).toHaveAttribute('data-card-id', 'rated')
  expect(await reach.boundingBox()).toEqual(before)
  await expect.poll(async () => {
    const saved: AppState = await (await page.request.get('/api/state')).json()
    const item = saved.items.find(item => item.id === 'rated')!
    return [item.priorityScore, item.scores]
  }).toEqual([undefined, { 'c-reach': 1 }])
  await reach.press('Escape')
  await expect(picker).toHaveCount(0)
  await page.mouse.move(0, 0)
  await expect(trigger).toHaveCSS('background-color', resting)
  await expect(cards.last()).toHaveAttribute('data-card-id', 'rated')
  await expect(trigger).toBeFocused()
  await ai.press('Enter')
  const recommendation = page.getByRole('dialog', { name: 'Рекомендация ИИ' })
  await expect(recommendation).toBeVisible()
  await expect(ai).toHaveAttribute('aria-expanded', 'true')
  await expect(ai).toHaveCSS('background-color', highlighted)
  await expect(trigger).toHaveCSS('background-color', resting)
  await expect(picker).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(recommendation).toHaveCount(0)
  await expect(ai).toBeFocused()
  await expect(page).toHaveURL(/#\/backlog(?:\/[^/]+)?$/)
  await page.reload()
  await expect(trigger).toHaveText('3,3')
  await trigger.press('Enter')
  await expect(reach).toHaveValue('1')
  expect(await rowLayout()).toEqual(withUnified)
  await reach.press('Home')
  await expect(trigger).toHaveText('—')
  await page.mouse.click(2, 2)
  await expect(picker).toHaveCount(0)
})

test('критерии открыты, шкала сохраняет ширину, ноль очищает оценку', async ({ page }) => {
  const state = createSeed()
  const item = state.items.find(entry => entry.lane === 'todo')!
  item.scores = { 'c-output': 0 }
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBe(true)
  await page.goto(`/#/sprint/${item.sprintId}/task/${item.id}?section=score`)
  const section = page.getByRole('region', { name: 'Критерии оценки', exact: true })
  const range = section.getByRole('slider', { name: 'Охват', exact: true })
  const row = section.locator('.score-control').filter({ has: page.getByRole('slider', { name: 'Охват', exact: true }) })
  const track = row.locator('.score-slider')
  const fill = () => track.evaluate(el => {
    const style = getComputedStyle(el, '::before')
    return { visible: style.content !== 'none', width: parseFloat(style.width), height: parseFloat(style.height) }
  })
  const reading = row.locator('.score-reading')
  const mobile = page.viewportSize()!.width < 768
  await expect(range).toBeFocused()
  await expect(section.getByRole('heading', { name: 'Критерии оценки' })).toBeVisible()
  const toggle = section.getByRole('button', { name: 'Критерии оценки', exact: true })
  if (mobile) await expect(toggle).toHaveCount(0)
  else await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(section.getByRole('tooltip')).toBeHidden()
  await expect(reading).toHaveText('0 / 3')
  await expect(section.getByRole('slider', { name: 'Выхлоп' })).toHaveValue('0')
  const total = page.locator('#drawer-priority-score')
  await expect(total).toContainText('Не оценено')

  await track.scrollIntoViewIfNeeded()
  const rail = (await track.boundingBox())!
  const label = (await reading.boundingBox())!
  expect(rail.width).toBeCloseTo((await row.boundingBox())!.width, 0)
  expect(label.y + label.height).toBeLessThan(rail.y)
  expect(label.x + label.width).toBeCloseTo(rail.x + rail.width, 0)
  const ticks = (await row.locator('.score-ticks').boundingBox())!
  const y = rail.y + rail.height / 2
  for (let step = 0; step <= 6; step++) {
    await page.mouse.click(ticks.x + ticks.width * step / 6, y)
    await expect(range).toHaveValue(String(step / 2))
    await expect(reading).toHaveText(`${(step / 2).toLocaleString('ru-RU')} / 3`)
    expect(await track.boundingBox()).toEqual(rail)
    const painted = await fill()
    expect(painted.visible).toBe(true)
    expect(painted.height).toBeCloseTo(rail.height, 0)
    const thumbCenter = ticks.x - rail.x + ticks.width * step / 6
    expect(painted.width).toBeCloseTo(thumbCenter + rail.height / 2, 0)
  }
  await page.mouse.move(ticks.x + ticks.width, y)
  await page.mouse.down()
  await page.mouse.move(ticks.x + ticks.width / 2, y, { steps: 8 })
  await page.mouse.up()
  await expect(range).toHaveValue('1.5')
  await expect(total).toHaveText('5/ 10')
  await range.press('ArrowRight')
  await expect(range).toHaveValue('2')
  const savedScore = async () => {
    const saved = await (await page.request.get('/api/state')).json()
    return saved.items.find((entry: {id: string}) => entry.id === item.id).scores['c-reach']
  }
  await expect.poll(savedScore).toBe(2)
  if (!mobile) {
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(range).toBeHidden()
    await toggle.press('Space')
  }
  await expect(range).toHaveValue('2')
  await range.press('Home')
  await expect(reading).toHaveText('0 / 3')
  await expect(total).toContainText('Не оценено')
  await expect.poll(savedScore).toBeUndefined()
  await page.reload()
  await expect(reading).toHaveText('0 / 3')
})

test('пояснение к оценке открывается у заголовка и закрывается отдельно от задачи', async ({ page }) => {
  const state = createSeed()
  const item = state.items.find(entry => entry.lane === 'todo')!
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBe(true)
  await page.goto(`/#/sprint/${item.sprintId}/task/${item.id}?section=score`)
  const section = page.getByRole('region', { name: 'Критерии оценки' })
  const help = section.getByRole('button', { name: 'Как рассчитывается оценка' })
  const tooltip = section.getByRole('tooltip')
  const firstRange = section.getByRole('slider').first()
  await expect(firstRange).toBeFocused()
  await help.hover()
  await expect(tooltip).toHaveText('Позитивные критерии усредняются, а напряг снижает итоговый балл.')
  await tooltip.hover()
  await expect(tooltip).toBeVisible()
  await section.getByRole('heading', { name: 'Критерии оценки' }).hover()
  await expect(tooltip).toBeHidden()
  await firstRange.press('Shift+Tab')
  await expect(help).toBeFocused()
  await expect(tooltip).toBeVisible()
  await help.press('Escape')
  await expect(tooltip).toBeHidden()
  await expect(help).toBeFocused()
  await help.press('Tab')
  await expect(firstRange).toBeFocused()
})
