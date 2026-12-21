import { expect, test, type Locator, type Page } from '@playwright/test'
import { showAssigneeFilters } from './assignee-filters'
import { openBoardSection, openMobileMore } from './board-navigation'
import { createSeed } from '../src/seed'
import { openCriterionSettings, openSettings, selectSettingsSection, settingsSection, useQuickTaskCreation } from './open-settings'
import { returnAfterMobileCreation, taskSubmit } from './task-composer'
import { selectTaskSection } from './task-sections'

const consoleErrors = new Map<Page, string[]>()

async function seed(page: Page) {
  const response = await page.request.post('/__test/reset', { data: createSeed() })
  expect(response.ok()).toBeTruthy()
}

async function expectNoPageOverflow(page: Page) {
  await expect.poll(() =>
    page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  ).toBe(0)
}

async function expectSavedGoal(page: Page, expected: string) {
  await expect.poll(async () => {
    const saved = await page.request.get('/api/state').then(response => response.json())
    return saved.sprints[0].goal
  }).toBe(expected)
}

async function goalAction(card: Locator, action: 'Редактировать' | 'Удалить') {
  await card.getByRole('button', { name: /Действия с целью/ }).click()
  await card.getByRole('button', { name: action, exact: true }).click()
}

async function openWeekGoals(page: Page) {
  const toggle = page.getByRole('button', { name: 'Цели недели', exact: true })
  if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') === 'false') await toggle.press('Enter')
}

async function setSprintGoal(page: Page, text: string) {
  await openWeekGoals(page)
  await goalAction(page.locator('.week-goal-card').first(), 'Редактировать')
  const dialog = page.getByRole('dialog', { name: 'Цель недели' })
  await dialog.getByLabel('Название').fill(text)
  await dialog.getByRole('button', { name: 'Сохранить' }).click()
}

test.beforeEach(async ({ page }) => {
  consoleErrors.set(page, [])
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('409 (Conflict)')) {
      consoleErrors.get(page)?.push(message.text())
    }
  })
  await seed(page)
  await page.goto('/#/sprint')
  await expect(page.locator('.week-goal-copy').first()).toHaveText('Закрыть онбординг новых клиентов без ручных правок')
})

test.afterEach(async ({ page }) => {
  expect(consoleErrors.get(page), 'В браузерной консоли не должно быть ошибок').toEqual([])
  consoleErrors.delete(page)
})

test('логотип в навигации остаётся ровным при движении блика, favicon загружается', async ({ page }) => {
  const logo = page.locator('.brand-mark')
  const art = logo.locator('svg[data-icon="funban"]')
  await expect(art).toHaveCSS('transform', 'none')
  if (await logo.isVisible()) {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await logo.hover({ position: { x: 8, y: 8 } })
    await expect(art.locator('fePointLight')).not.toHaveAttribute('x', '76')
    await expect(art).toHaveCSS('transform', 'none')
    await logo.click()
    expect(await logo.evaluate(el => el.getAnimations().length)).toBe(0)
  }
  const favicon = page.locator('link[rel="icon"]')
  await expect(favicon).toHaveAttribute('href', '/funban-logo.png')
  expect(await favicon.evaluate(async (link: HTMLLinkElement) => {
    const image = new Image()
    image.src = link.href
    await image.decode()
    return image.naturalWidth
  })).toBeGreaterThan(0)
})

test('кнопка MCP показывает и копирует команды подключения', async ({ page, context }) => {
  const more = await openMobileMore(page)
  const navigation = page.locator(more ? '.mobile-more' : '#sidebar-navigation')
  const mcp = navigation.getByRole('button', { name: 'MCP', exact: true })
  const settings = navigation.getByRole('button', { name: 'Настройки', exact: true })
  await expect(mcp).toBeVisible()
  await expect(settings).toBeVisible()

  const serverUrl = new URL('/mcp', page.url()).href
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const route = page.url()
  await mcp.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Подключение MCP' })
  const notifications = dialog.getByRole('region', { name: 'Уведомления' })
  async function expectCopy(button: Locator, text: string | null) {
    await expect(button).toHaveText('Копировать')
    await button.press('Enter')
    await expect(notifications.getByText('Скопировано.', { exact: true })).toBeVisible()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text)
  }

  const codex = dialog.getByRole('region', { name: 'Codex', exact: true })
  await expect(codex.locator('pre:visible')).toContainText('codex mcp add funban')
  await expect(dialog.getByRole('button', { name: 'Выпустить токен' })).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
  const clientPicker = dialog.getByRole('group', { name: 'Клиент MCP' })
  const desktopLayout = page.viewportSize()!.width >= 768
    ? await Promise.all([dialog, clientPicker, codex].map(locator => locator.boundingBox()))
    : null

  for (const [client, start] of [
    ['Codex', 'codex mcp add funban'],
    ['Gemini CLI', 'gemini mcp add --transport http --scope user'],
    ['Claude Code', 'claude mcp add'],
  ]) {
    const option = dialog.getByRole('radio', { name: client, exact: true })
    await option.press('Space')
    await expect(option).toBeChecked()
    const region = dialog.getByRole('region', { name: client, exact: true })
    const command = region.locator('pre:visible')
    await expect(command).toContainText(start)
    await expect(command).toContainText(serverUrl)
    if (client === 'Gemini CLI') await expect(command).toContainText("--header 'Authorization: Bearer $FUNBAN_MCP_TOKEN'")
    if (desktopLayout) {
      expect(await Promise.all([dialog, clientPicker, region].map(locator => locator.boundingBox()))).toEqual(desktopLayout)
    }
    await expectCopy(region.getByRole('button', { name: `Копировать команду ${client}` }),
      await command.textContent())
  }

  const claude = dialog.getByRole('region', { name: 'Claude Code', exact: true })
  const claudeCode = claude.locator('pre:visible')
  const claudeCommand = await claudeCode.textContent()
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
  })
  const geometry = [dialog, claude, claudeCode]
  const before = await Promise.all(geometry.map(locator => locator.boundingBox()))
  await claude.getByRole('button', { name: 'Копировать команду Claude Code', exact: true }).click()
  await expect(notifications.getByText('Скопируйте выделенный текст вручную.', { exact: true })).toBeVisible()
  expect(await Promise.all(geometry.map(locator => locator.boundingBox()))).toEqual(before)
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(claudeCommand)

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(more ?? mcp).toBeFocused()
  await expect(page).toHaveURL(route)
  await openSettings(page)
  await expect(page.getByRole('dialog', { name: 'Настройки', exact: true })).toBeVisible()
})

test('из подключения MCP можно перейти прямо к личным токенам', async ({ page }) => {
  const more = await openMobileMore(page)
  const navigation = page.locator(more ? '.mobile-more' : '#sidebar-navigation')
  await navigation.getByRole('button', { name: 'MCP', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Подключение MCP' })
  await dialog.getByRole('button', { name: 'Токены MCP', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('button', { name: 'Выпустить токен' })).toBeVisible()
})

test('личный MCP-токен выпускается, показывается один раз и отзывается из настроек', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openSettings(page, 'Токены MCP')
  const dialog = page.getByRole('dialog', { name: 'Настройки', exact: true })
  const tokens = settingsSection(page, 'Токены MCP')
  const issue = tokens.getByRole('button', { name: 'Выпустить токен' })
  await issue.click()
  const confirmation = page.getByRole('dialog', { name: 'Выпустить MCP-токен?', exact: true })
  const confirmIssue = confirmation.getByRole('button', { name: 'Выпустить токен', exact: true })
  const member = confirmation.getByRole('combobox', { name: 'От чьего имени', exact: true })
  const name = confirmation.getByRole('textbox', { name: 'Название токена' })
  const duration = confirmation.getByRole('textbox', { name: 'Срок действия в днях' })
  await expect(name).toBeFocused()
  await expect(duration).toHaveValue('90')
  await expect(duration).toHaveAttribute('inputmode', 'numeric')
  await expect(member).toContainText('хз кто')
  await expect(member.locator('.unknown-face')).toBeVisible()
  const [nameBox, memberBox, durationBox] = await Promise.all([name.boundingBox(), member.boundingBox(), duration.boundingBox()])
  expect(nameBox!.y + nameBox!.height).toBeLessThan(memberBox!.y)
  expect(memberBox!.y).toBe(durationBox!.y)
  await expect(confirmIssue).toBeDisabled()
  await name.fill('Черновик')
  await expect(confirmIssue).toBeEnabled()
  await member.click()
  const chooseIvan = () => confirmation.getByRole('option', { name: 'Ваня', exact: true }).click()
  await chooseIvan()
  await confirmation.getByRole('button', { name: 'Отмена', exact: true }).click()
  await expect(confirmation).toBeHidden()
  await expect(issue).toBeFocused()
  const before = await page.request.get('/api/mcp/tokens')
  expect((await before.json()).tokens).toEqual([])

  await issue.click()
  await expect(name).toHaveValue('')
  await expect(confirmIssue).toBeDisabled()
  await expect(member).toContainText('хз кто')
  await member.click()
  await chooseIvan()
  await expect(confirmIssue).toBeDisabled()
  await name.fill('Рабочий токен')
  for (const invalid of ['0', '91', '1.5', '2e1']) {
    await duration.fill(invalid)
    await expect(duration).toHaveAttribute('aria-invalid', 'true')
    await expect(confirmIssue).toBeDisabled()
  }
  await duration.fill('2')
  const issuedResponse = page.waitForResponse(response => response.url().endsWith('/api/mcp/tokens') && response.request().method() === 'POST')
  await confirmIssue.click()
  const record = await (await issuedResponse).json()
  expect(record.expiresAt - record.createdAt).toBe(2 * 24 * 60 * 60 * 1000)
  await expect(confirmation).toBeHidden()
  const secret = tokens.locator('pre[aria-label="Новый токен"]')
  await expect(secret).toBeVisible()
  await expect(secret).toBeFocused()
  const value = await secret.textContent()
  expect(value?.startsWith('fbm_')).toBe(true)
  await tokens.getByRole('button', { name: 'Копировать токен' }).click()
  await expect(dialog.getByRole('region', { name: 'Уведомления' }).getByText('Скопировано.', { exact: true })).toBeVisible()
  expect(await page.evaluate(async token => await navigator.clipboard.readText() === token, value)).toBe(true)
  await selectSettingsSection(page, 'Общие')
  await expect(secret).toHaveCount(0)
  await selectSettingsSection(page, 'Токены MCP')
  const row = tokens.getByRole('listitem').filter({ hasText: 'Рабочий токен' })
  await expect(row.getByText('Ваня', { exact: true })).toBeVisible()
  await expect(row.getByRole('timer')).toContainText('Осталось')
  const revoke = row.getByRole('button', { name: /Отозвать токен «Рабочий токен»/ })
  await expect(revoke).toBeVisible()

  await dialog.getByRole('button', { name: 'Закрыть настройки', exact: true }).click()
  await openSettings(page, 'Токены MCP')
  await expect(revoke).toBeVisible()
  await expect(secret).toHaveCount(0)
  await revoke.click()
  await tokens.getByRole('button', { name: 'Да, отозвать' }).click()
  await expect(revoke).toHaveCount(0)
  await expect(issue).toBeEnabled()

  await issue.click()
  await name.fill('Токен на день')
  await duration.fill('1')
  await confirmIssue.click()
  await expect(secret).toBeVisible()
  const short = tokens.getByRole('listitem').filter({ hasText: 'Токен на день' })
  await expect(short.getByText('хз кто', { exact: true })).toBeVisible()
  const timer = short.getByRole('timer')
  const expiresAt = Date.parse((await timer.getAttribute('datetime'))!)
  await page.clock.setFixedTime(new Date(expiresAt - 5_000))
  await expect(timer).toHaveText('Осталось 5 с')
  await page.clock.setFixedTime(new Date(expiresAt))
  await expect(short).toHaveCount(0)
  await expect(secret).toHaveCount(0)
  await expect(issue).toBeEnabled()
})

test('шапка сохраняет типографику и положение во всех разделах', async ({ page }) => {
  const board: ReturnType<typeof createSeed> = await (await page.request.get('/api/state')).json()
  const week = board.sprints[0].id
  const routes = {
    sprint: 'sprint', backlog: 'backlog', team: 'team', archive: 'archive',
    task: `backlog/${week}/task/${board.items[0].id}`, search: `sprint/${week}?q=задача`,
  }
  const main = page.locator('.app-workspace > main:visible')
  const brand = page.locator('.sidebar-head .brand')
  const header = page.locator('.context-bar')
  const sprintActions = header.getByRole('button', { name: 'Действия со спринтом' })
  const top = (await main.boundingBox())!.y
  const hasSidebar = await brand.isVisible()
  const firstRow = (await page.locator('.header-top').boundingBox())!
  const center = firstRow.y + firstRow.height / 2
  const typography = (el: Element) => {
    const { fontSize, lineHeight, fontWeight, letterSpacing } = getComputedStyle(el)
    return { fontSize, lineHeight, fontWeight, letterSpacing }
  }
  if (hasSidebar) expect((await page.locator('.week-goal-card').first().boundingBox())!.y).toBe(top)

  if (hasSidebar) {
    const logo = (await brand.boundingBox())!
    expect(center).toBeCloseTo(logo.y + logo.height / 2, 1)
    expect(top).toBe((await page.locator('.side-nav .nav-item').first().boundingBox())!.y)
  }
  await page.evaluate(id => {
    localStorage.setItem('funban-favorite-reactions:' + id, JSON.stringify(['heart', 'star', 'lightning', 'fire', 'cry']))
  }, board.currentMemberId)
  await page.reload()
  await expect(page.locator('.header-favorites button')).toHaveCount(5)
  const height = (await header.boundingBox())!.height
  const headerRadii = (element: Element) => {
    const { borderBottomLeftRadius, borderBottomRightRadius } = getComputedStyle(element)
    return [borderBottomLeftRadius, borderBottomRightRadius]
  }
  const sprintHeaderRadii = await header.evaluate(headerRadii)
  await page.goto('/#/team')
  const titleStyle = await header.getByRole('heading', { name: 'Команда' }).evaluate(typography)
  for (const [view, route] of Object.entries(routes)) {
    await page.goto('/#/' + route)
    await expect(page.locator('.app-shell')).toHaveAttribute('data-view', view)
    if (!hasSidebar && view === 'task') {
      await expect(header).toBeHidden()
      await expect(main.getByRole('navigation', { name: 'Разделы задачи' })).toBeVisible()
      const taskSearch = main.getByRole('button', { name: 'Поиск задач' })
      await expect(taskSearch).toBeVisible()
      const taskHeader = (await main.locator('.drawer-head').boundingBox())!
      const searchBox = (await taskSearch.boundingBox())!
      expect(searchBox.y - taskHeader.y).toBe(12)
      expect(taskHeader.y + taskHeader.height - searchBox.y - searchBox.height).toBe(12)
      continue
    }
    const sprintHeader = view === 'sprint' || view === 'search'
    const boardHeader = sprintHeader || view === 'backlog'
    await expect(header.getByRole('group', { name: 'Выбор недели' })).toHaveCount(sprintHeader ? 1 : 0)
    await expect(sprintActions).toHaveCount(0)
    await expect(header.getByRole('button', { name: /^(Список|Матрица)$/ })).toHaveCount(!hasSidebar && view === 'backlog' ? 1 : 0)
    await expect(header.getByRole('button', { name: 'Действия с задачами' })).toHaveCount(0)
    if (boardHeader) {
      await expect(header.getByRole('button', { name: 'Поиск задач', exact: true })).toHaveCount(0)
      await expect(header.getByRole('searchbox', { name: 'Поиск по задачам' })).toBeVisible()
      const reactionBox = (await header.getByRole('button', { name: 'Реакции', exact: true }).boundingBox())!
      const searchBox = (await header.locator('.board-header-search').boundingBox())!
      if (!hasSidebar) {
        const heading = (await header.getByRole('heading', { name: sprintHeader ? 'Спринт' : 'Задачи', exact: true }).boundingBox())!
        const favorites = (await header.getByRole('group', { name: 'Избранные реакции' }).boundingBox())!
        expect(heading.x + heading.width).toBeLessThan(favorites.x)
        expect(heading.y + heading.height / 2).toBeCloseTo(favorites.y + favorites.height / 2, 1)
        expect(reactionBox.y + reactionBox.height).toBeLessThanOrEqual(searchBox.y)
      } else {
        expect(reactionBox.x + reactionBox.width).toBeLessThanOrEqual(searchBox.x)
        expect(reactionBox.y + reactionBox.height / 2).toBeCloseTo(searchBox.y + searchBox.height / 2, 1)
      }
      if (hasSidebar && view === 'backlog') await expect(main.getByRole('group', { name: 'Вид задач' })).toBeVisible()
    }
    await expect(header.getByRole('button', { name: 'Добавить карточку' })).toHaveCount(0)
    if (view === 'archive') {
      await expect(header.getByRole('button', { name: 'Поиск задач', exact: true })).toHaveCount(hasSidebar ? 1 : 0)
    }
    await expect(header.getByRole('heading', { name: 'Цели недели' })).toHaveCount(0)
    const headerBox = (await header.boundingBox())!
    if (sprintHeader) {
      const heading = (await header.getByRole('heading', { name: 'Спринт', exact: true }).boundingBox())!
      const picker = (await header.getByRole('group', { name: 'Выбор недели' }).boundingBox())!
      expect(picker.x + picker.width / 2).toBeCloseTo(headerBox.x + headerBox.width / 2, 1)
      if (hasSidebar) {
        expect(heading.x + heading.width).toBeLessThan(picker.x)
        expect(heading.y + heading.height / 2).toBeCloseTo(picker.y + picker.height / 2, 1)
      } else {
        expect(heading.y + heading.height).toBeLessThan(picker.y)
      }
    }
    const headerHeight = headerBox.height
    const mobileBoard = !hasSidebar && boardHeader
    if (hasSidebar) {
      expect(headerHeight, view).toBe(height)
    } else {
      const firstControl = mobileBoard ? header.locator('.header-top') : header.locator('.context-actions')
      const lastControl = mobileBoard ? header.locator('.context-actions') : firstControl
      const [firstBox, lastBox] = await Promise.all([firstControl.boundingBox(), lastControl.boundingBox()])
      expect(firstBox!.y - headerBox.y, view).toBe(12)
      expect(headerBox.y + headerHeight - lastBox!.y - lastBox!.height, view).toBe(mobileBoard ? 8 : 12)
    }
    if (mobileBoard) expect(await header.evaluate(headerRadii)).toEqual(sprintHeaderRadii)
    if (view === 'search') await expect(main.getByRole('heading', { name: 'Результаты поиска' })).toBeVisible()
    const labels = header.locator('.header-top > :is(h1:not(.sr-only), .sprint-name), .task-crumbs > a, .task-crumbs [aria-current="page"]')
    const labelCount = view === 'task' || (hasSidebar && sprintHeader) ? 2 : 1
    await expect(labels).toHaveCount(labelCount)
    for (const label of await labels.all()) {
      expect(await label.evaluate(typography), view).toEqual(titleStyle)
    }
    const row = (await page.locator('.header-top').boundingBox())!
    expect(row.y + row.height / 2, view).toBeCloseTo(center, 1)
    const gap = !hasSidebar && view === 'backlog' ? 19 : 0
    expect((await main.boundingBox())!.y, view).toBe(!hasSidebar ? headerHeight + gap : top + headerHeight - height)
    if (!hasSidebar && view === 'backlog') {
      await expect(main).toHaveCSS('border-top-left-radius', sprintHeaderRadii[0])
      await expect(main).toHaveCSS('border-top-right-radius', sprintHeaderRadii[1])
    }
  }

  if (hasSidebar) return

  await page.setViewportSize({ width: 320, height: 480 })
  await page.goto('/#/sprint')
  const weekSelector = header.getByRole('group', { name: 'Выбор недели' })
  const search = weekSelector.getByRole('searchbox', { name: 'Поиск по задачам' })
  await expect(search).toBeVisible()
  await expect(main.getByRole('searchbox', { name: 'Поиск по задачам' })).toHaveCount(0)
  const reactions = header.locator('.mobile-reactions')
  const favorites = reactions.getByRole('group', { name: 'Избранные реакции' })
  await expect.poll(() => favorites.evaluate(group =>
    new Set(Array.from(group.querySelectorAll('button'), button => button.getBoundingClientRect().top)).size,
  )).toBe(1)
  await expect(favorites.getByRole('button')).toHaveCount(5)
  await expect.poll(() => favorites.evaluate(group => group.scrollWidth - group.clientWidth)).toBe(0)
  await expectNoPageOverflow(page)
  const goals = main.getByRole('heading', { name: 'Цели недели' })
  const name = main.locator('.week-goal-summary .sprint-name')
  const [weekBox, searchBox, reactionsBox, goalsBox, nameBox] = await Promise.all(
    [weekSelector, search, reactions, goals, name].map(el => el.boundingBox()),
  )
  expect(weekBox!.x + weekBox!.width / 2).toBeCloseTo(160, 1)
  expect(weekBox!.y).toBe(searchBox!.y)
  expect(reactionsBox!.y + reactionsBox!.height).toBeLessThanOrEqual(weekBox!.y)
  expect(goalsBox!.x).toBeCloseTo(nameBox!.x, 1)
  expect(goalsBox!.y).toBeLessThan(nameBox!.y)
  expect(weekBox!.y).toBeLessThan(goalsBox!.y)
  const headerBottom = (await header.boundingBox())!.height
  await main.evaluate(node => node.scrollTo({ top: 160, behavior: 'instant' }))
  await expect.poll(async () => {
    const box = (await goals.boundingBox())!
    return box.y + box.height
  }).toBeLessThan(headerBottom)
  for (const [control, box] of [[weekSelector, weekBox], [search, searchBox]] as const) {
    expect((await control.boundingBox())!.y).toBeCloseTo(box!.y, 1)
  }
  const nameAfterScroll = (await name.boundingBox())!
  expect(nameAfterScroll.y + nameAfterScroll.height).toBeLessThan(headerBottom)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await expectNoPageOverflow(page)

  const longBoard = createSeed()
  const sample = longBoard.items.find(item => item.lane === 'backlog')!
  longBoard.items.push(...Array.from({ length: 12 }, (_, index) => ({
    ...sample, id: `backlog-scroll-${index}`, title: `Задача для прокрутки ${index + 1}`,
  })))
  await page.goto('about:blank')
  expect((await page.request.post('/__test/reset', { data: longBoard })).ok()).toBe(true)
  await page.goto('/#/backlog')
  const viewToggle = header.getByRole('button', { name: /^(Список|Матрица)$/ })
  const taskSearch = header.getByRole('searchbox', { name: 'Поиск по задачам' })
  const searchField = header.locator('.board-header-search')
  await expect(taskSearch).toBeVisible()
  const matrixSearchBox = (await searchField.boundingBox())!
  await expect(viewToggle).toHaveAccessibleName('Список')
  await viewToggle.click()
  await expect(viewToggle).toHaveAccessibleName('Матрица')
  await expect(main.getByRole('table')).toBeVisible()
  await expect(page.getByRole('searchbox')).toHaveCount(1)
  expect(await searchField.boundingBox()).toEqual(matrixSearchBox)
  const [toggleBox, backlogReactionBox] = await Promise.all([viewToggle, reactions].map(el => el.boundingBox()))
  expect(toggleBox!.width).toBe(toggleBox!.height)
  expect(toggleBox!.x + toggleBox!.width).toBeLessThan(matrixSearchBox.x)
  expect(toggleBox!.y + toggleBox!.height / 2).toBeCloseTo(matrixSearchBox.y + matrixSearchBox.height / 2, 1)
  expect(backlogReactionBox!.y + backlogReactionBox!.height).toBeLessThanOrEqual(matrixSearchBox.y)
  await main.evaluate(node => node.scrollTo({ top: 160, behavior: 'instant' }))
  await expect.poll(() => main.evaluate(node => node.scrollTop)).toBeGreaterThan(0)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  expect((await viewToggle.boundingBox())!.y).toBeCloseTo(toggleBox!.y, 1)
  expect((await searchField.boundingBox())!.y).toBeCloseTo(matrixSearchBox.y, 1)
  await expect(header.getByRole('button', { name: 'Массовая переоценка' })).toHaveCount(0)
  await expect(main.getByRole('button', { name: 'Массовая переоценка' })).toHaveCount(0)
  await expect(header.getByRole('button', { name: 'Записать идею' })).toHaveCount(0)
  await expectNoPageOverflow(page)
})

test('старая ссылка на граф открывает спринт', async ({ page }) => {
  await page.goto('/#/graph')
  await expect(page.locator('.app-shell')).toHaveAttribute('data-view', 'sprint')
  await expect(page.getByRole('button', { name: 'Граф', exact: true, includeHidden: true })).toHaveCount(0)
  await expect(page.getByRole('banner').getByRole('heading', { name: 'Спринт', exact: true })).toBeVisible()
})

test('боковая панель меняет ширину и запоминает выбор', async ({ page }, testInfo) => {
  const sidebar = page.getByRole('complementary', { name: 'Основная навигация' })
  const toggle = page.getByRole('button', { name: /боковую панель/ })
  if (testInfo.project.name === 'mobile') {
    await expect(sidebar).toBeHidden()
    await expect(toggle).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: 'Мобильная навигация' })).toBeVisible()
    return
  }

  const wasExpanded = testInfo.project.name === 'desktop'
  const collapse = sidebar.getByRole('button', { name: 'Свернуть боковую панель' })
  const expand = page.locator('.context-bar .header-top > :first-child').and(
    page.getByRole('button', { name: 'Развернуть боковую панель' }),
  )
  await expect(wasExpanded ? collapse : expand).toBeVisible()
  await expect(toggle).toHaveAttribute('aria-expanded', String(wasExpanded))
  const workspace = page.locator('.app-workspace')
  await expect(workspace).toHaveCSS('margin', '6px')
  await expect(sidebar).toHaveCSS('border-radius', '0px')
  const panelBox = (await workspace.boundingBox())!
  const sidebarBox = (await sidebar.boundingBox())!
  expect(panelBox.x - sidebarBox.x - sidebarBox.width).toBeCloseTo(6, 1)
  expect(panelBox.y).toBeCloseTo(6, 1)
  expect(page.viewportSize()!.width - panelBox.x - panelBox.width).toBeCloseTo(6, 1)
  const brand = (await sidebar.locator('.brand-mark').boundingBox())!
  const brandCenter = brand.y + brand.height / 2
  for (const control of await page.locator('.context-bar :is(.icon-button, .week-range, .sprint-name, .tool-trigger):visible').all()) {
    const box = (await control.boundingBox())!
    expect(box.y + box.height / 2).toBeCloseTo(brandCenter, 0)
  }
  const firstItem = (await sidebar.locator('.nav-item').first().boundingBox())!
  const settings = (await sidebar.getByRole('button', { name: 'Настройки' }).boundingBox())!
  const inset = await sidebar.evaluate(el => parseFloat(getComputedStyle(el).paddingBottom))
  expect(settings.x).toBe(firstItem.x)
  expect(settings.width).toBe(firstItem.width)
  expect(sidebarBox.y + sidebarBox.height - settings.y - settings.height).toBeCloseTo(inset, 0)
  const goal = page.locator('.week-goal-card').first()
  const addGoal = page.locator('.week-goal-empty')
  expect((await goal.boundingBox())!.y).toBe(firstItem.y)
  expect((await addGoal.boundingBox())!.y).toBe(firstItem.y)
  const previousWidth = (await sidebar.boundingBox())!.width
  await toggle.press('Enter')
  await expect(toggle).toHaveAttribute('aria-expanded', String(!wasExpanded))
  await expect(wasExpanded ? expand : collapse).toBeFocused()
  const newWidth = (await sidebar.boundingBox())!.width
  expect((await goal.boundingBox())!.y).toBe((await sidebar.locator('.nav-item').first().boundingBox())!.y)
  expect(wasExpanded ? previousWidth - newWidth : newWidth - previousWidth).toBeGreaterThan(80)
  await page.reload()
  await expect(toggle).toHaveAttribute('aria-expanded', String(!wasExpanded))
  await sidebar.getByRole('button', { name: 'Задачи', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Задачи', exact: true })).toBeVisible()
  await expectNoPageOverflow(page)
})

test('при сворачивании сайдбара подписи сокращаются на месте, а кнопку можно нажать в движении', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.evaluate(() => document.fonts.ready)
  const shell = page.locator('.app-shell')
  const toggle = shell.locator('.sidebar-toggle')
  const labels = shell.locator('.side-nav .nav-item span')
  const anchors = shell.locator('.brand-mark, .side-nav .nav-item :is(svg, span)')
  const positions = () => anchors.evaluateAll(elements => elements.map(el => {
    const { x, y } = el.getBoundingClientRect()
    return [x, y]
  }))
  const initial = await positions()
  await page.addStyleTag({ content: '.app-shell[data-sidebar-motion] { transition-duration: 2s; }' })
  await toggle.click()
  const motion = await shell.evaluateHandle(el => {
    const transition = el.getAnimations().find(animation =>
      animation instanceof CSSTransition && animation.transitionProperty === '--sidebar-collapse')
    if (!transition) throw new Error('Переход сайдбара не начался')
    transition.pause()
    return transition
  })
  for (const time of [0, 400, 800, 2000]) {
    await motion.evaluate((transition, ms) => { transition.currentTime = ms }, time)
    expect(await positions()).toEqual(initial)
    const widths = await labels.evaluateAll(elements => elements.map(el => el.clientWidth))
    if (time === 400) {
      expect(await labels.evaluateAll(elements => elements.some(el => el.clientWidth > 13 && el.clientWidth < el.scrollWidth))).toBe(true)
      await expect(labels.first()).toHaveCSS('text-overflow', 'ellipsis')
      await expect(labels.first()).toHaveCSS('opacity', '1')
      await expect(labels.first()).toBeVisible()
    }
    if (time === 800) {
      expect(widths[0]).toBeGreaterThan(0)
      expect(widths[0]).toBeLessThan(13)
      await expect(labels.first()).toHaveCSS('visibility', 'hidden')
    }
    if (time === 2000) expect(widths.every(width => width === 0)).toBe(true)
  }
  await motion.evaluate(transition => { transition.currentTime = 400 })
  const mid = (await toggle.boundingBox())!
  await page.mouse.click(mid.x + mid.width / 2, mid.y + mid.height / 2)
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(shell.locator('.side-nav')).toHaveCSS('width', '176px')
  expect(await positions()).toEqual(initial)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await toggle.click()
  await expect(shell.locator('.side-nav')).toHaveCSS('width', '52px')
  expect(await shell.evaluate(el => el.getAnimations().length)).toBe(0)
})

test('барабаны дат прокручивают изменившиеся цифры и месяцы в направлении перехода', async ({ page }) => {
  test.skip(page.viewportSize()!.width < 768)
  await page.clock.setFixedTime(new Date(2026, 11, 24, 12))
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.reload()
  const period = page.getByRole('group', { name: 'Выбор недели' })
  const next = period.getByRole('button', { name: 'Следующая неделя' })
  const prev = period.getByRole('button', { name: 'Предыдущая неделя' })
  const range = period.locator('.week-range')
  const drums = range.locator('.week-reel-strip')
  const motion = () => drums.evaluateAll(elements => elements.map(el => {
    const animation = el.getAnimations()[0]
    if (!animation) return 0
    // Hold halfway through the roll to exercise an immediate change of direction.
    animation.pause()
    const effect = animation.effect as KeyframeEffect
    animation.currentTime = Number(effect.getTiming().duration) / 2
    const offsets = effect.getKeyframes().map(frame => parseFloat(String(frame.transform).slice('translateY('.length)))
    return Math.sign(offsets[1] - offsets[0])
  }))
  await expect(range).toHaveAccessibleName('21 дек – 27 дек')
  expect(await motion()).toEqual([0, 0, 0, 0, 0, 0])
  await next.click()
  await expect(range).toHaveAccessibleName(/28 дек – 03 янв/)
  expect(await motion()).toEqual([0, -1, 0, -1, -1, -1])
  await prev.click()
  expect(await motion()).toEqual([0, 1, 0, 1, 1, 1])
  await drums.evaluateAll(async elements => {
    const animations = elements.flatMap(el => el.getAnimations())
    for (const anim of animations) anim.play()
    await Promise.all(animations.map(anim => anim.finished))
  })
  expect(await drums.evaluateAll(elements => elements.map(el => {
    const y = new DOMMatrixReadOnly(getComputedStyle(el).transform).m42
    const row = Math.round(-y / el.getBoundingClientRect().height)
    return el.getAttribute('data-faces')!.split('\n')[row]
  }))).toEqual(['2', '1', 'дек', '2', '7', 'дек'])
  await next.press('Enter')
  await expect(range).toHaveAccessibleName(/28 дек – 03 янв/)
  expect(await motion()).toEqual([0, 0, 0, 0, 0, 0])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await prev.click()
  await expect(range).toHaveAccessibleName('21 дек – 27 дек')
  expect(await motion()).toEqual([0, 0, 0, 0, 0, 0])
  await expect(range.locator('.week-reel-value').first()).toBeVisible()
})

test('стрелки периода остаются на месте при переходе через Новый год', async ({ page }) => {
  test.skip(page.viewportSize()!.width < 768)
  await page.clock.setFixedTime(new Date(2026, 11, 24, 12))
  await page.reload()
  const period = page.getByRole('group', { name: 'Выбор недели' })
  const range = period.locator('.week-range')
  const heading = page.getByRole('banner').getByRole('heading', { name: 'Спринт', exact: true })
  const name = page.locator('.header-top > .sprint-name')
  const next = period.getByRole('button', { name: 'Следующая неделя' })
  const arrows = () => period.getByRole('button').evaluateAll(buttons => buttons.map(button => {
    const { x, y } = button.getBoundingClientRect()
    return [x, y]
  }))
  await expect(range).toHaveText('21 дек – 27 дек')
  await expect(heading).toHaveAttribute('aria-current', 'true')
  await expect(name).not.toHaveAttribute('data-live')
  await page.evaluate(() => document.fonts.ready)
  await expect(range).toHaveCSS('font-size', '13px')
  await expect(name).toHaveCSS('font-size', '13px')
  const initial = await arrows()
  for (const dates of ['28 дек – 03 янв', '04 янв – 10 янв', '11 янв – 17 янв']) {
    await next.click()
    await expect(range).toHaveText(dates)
    await expect(heading).not.toHaveAttribute('aria-current')
    const [leftGap, rightGap] = await range.evaluate(el => {
      const [start, dash, end] = Array.from(el.childNodes, node => {
        const text = document.createRange()
        text.selectNodeContents(node)
        return text.getBoundingClientRect()
      })
      return [dash.left - start.right, end.left - dash.right]
    })
    expect(leftGap).toBeCloseTo(4, 1)
    expect(rightGap).toBeCloseTo(4, 1)
    expect(await arrows()).toEqual(initial)
  }
  await period.getByRole('button', { name: /Вернуться к текущей неделе/ }).press('Enter')
  await expect(range).toHaveText('21 дек – 27 дек')
  await expect(heading).toHaveAttribute('aria-current', 'true')
  expect(await arrows()).toEqual(initial)
})

test('хедер над панелью раздела и кнопка реакций учитывают обе темы', async ({ page }) => {
  await page.goto('/#/backlog')
  const header = page.locator('.context-bar')
  const panel = page.locator('.app-main')
  const mobile = page.viewportSize()!.width < 768
  const reactions = page.getByRole('button', { name: 'Реакции', exact: true })
  await expect(header.getByRole('button', { name: 'Настройки', exact: true })).toHaveCount(0)
  const headerBox = (await header.boundingBox())!
  const panelBox = (await panel.boundingBox())!
  expect(panelBox.y - headerBox.y - headerBox.height).toBeCloseTo(mobile ? 19 : 0, 0)
  for (const [scheme, shell, content] of [
    ['dark', 'rgb(8, 8, 9)', 'rgb(15, 16, 17)'],
    ['light', 'rgb(246, 246, 246)', 'rgb(250, 250, 250)'],
  ] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    await expect(header).toHaveCSS('background-color', mobile ? content : shell)
    await expect(page.locator('.app-shell')).toHaveCSS('background-color', shell)
    await expect(panel).toHaveCSS('background-color', content)
    await page.mouse.move(0, 0)
    await expect(reactions).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    if (mobile) {
      await expect(reactions).toHaveCSS('background-image', 'none')
      await expect(page.getByRole('navigation', { name: 'Мобильная навигация' })).toHaveCSS('backdrop-filter', 'blur(14px)')
    }
    await reactions.click()
    await expect(reactions).toHaveCSS('background-color', scheme === 'dark' ? 'rgb(37, 38, 42)' : 'rgb(238, 238, 238)')
    await page.keyboard.press('Escape')
    await expect(reactions).toBeFocused()
  }
})

test('тема следует системе, а явный выбор переживает перезагрузку', async ({ page }) => {
  const customization = settingsSection(page, 'Кастомизация')
  const themes = customization.getByRole('radiogroup', { name: 'Тема оформления' })
  const system = themes.getByRole('radio', { name: 'Системная', exact: true })
  const light = themes.getByRole('radio', { name: 'Светлая', exact: true })
  const dark = themes.getByRole('radio', { name: 'Тёмная', exact: true })
  const root = page.locator('html')

  await page.emulateMedia({ colorScheme: 'light' })
  await expect(root).toHaveCSS('color-scheme', /\blight\b/)
  const lightBackground = await page.locator('body').evaluate(body => getComputedStyle(body).backgroundColor)
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(root).toHaveCSS('color-scheme', /\bdark\b/)
  await expect(page.locator('body')).not.toHaveCSS('background-color', lightBackground)

  await openSettings(page, 'Кастомизация')
  const viewport = page.viewportSize()!
  if (viewport.width >= 768) {
    const settingsWindow = (await page.getByRole('dialog', { name: 'Настройки', exact: true }).boundingBox())!
    expect(settingsWindow.x).toBeGreaterThan(0)
    expect(settingsWindow.y).toBeGreaterThan(0)
    expect(settingsWindow.x * 2 + settingsWindow.width).toBeCloseTo(viewport.width, 0)
    expect(settingsWindow.y * 2 + settingsWindow.height).toBeCloseTo(viewport.height, 0)
  }
  await expect(system).toBeChecked()
  await system.press('ArrowRight')
  await expect(light).toBeChecked()
  await page.reload()
  await expect(root).toHaveCSS('color-scheme', 'light')
  await expect(page.locator('body')).toHaveCSS('background-color', lightBackground)
  const trigger = await openSettings(page, 'Кастомизация')
  await expect(light).toBeChecked()
  await dark.check()
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(root).toHaveCSS('color-scheme', 'dark')
  await expect(dark).toBeChecked()
  await system.check()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(page.locator('body')).toHaveCSS('background-color', lightBackground)
})

test('шрифт применяется ко всей доске и сохраняется после перезагрузки', async ({ page }) => {
  const root = page.locator('html')
  const customization = settingsSection(page, 'Кастомизация')
  const fonts = customization.getByRole('radiogroup', { name: 'Шрифт интерфейса' })
  const inter = fonts.getByRole('radio', { name: /^Inter\b/ })
  const rounded = fonts.getByRole('radio', { name: /^Open Runde\b/ })
  const sprint = page.getByRole('banner').getByRole('heading', { name: 'Спринт', exact: true })

  await openSettings(page, 'Кастомизация')
  await expect(inter).toBeChecked()
  await inter.press('ArrowRight')
  await expect(rounded).toBeChecked()
  await expect(root).toHaveAttribute('data-font', 'open-runde')
  const loaded = await page.evaluate(async () => Promise.all([400, 500, 600, 700].map(async weight => {
    const [face] = await document.fonts.load(`${weight} 16px "Open Runde"`, 'Спринт Ёж №1')
    return face?.status
  })))
  expect(loaded).toEqual(['loaded', 'loaded', 'loaded', 'loaded'])

  await page.reload()
  await expect(sprint).toHaveCSS('font-family', /^"Open Runde"/)
  await openSettings(page, 'Кастомизация')
  await expect(rounded).toBeChecked()
  await inter.check()
  await page.keyboard.press('Escape')
  await expect(sprint).toHaveCSS('font-family', /^Inter,/)
  await page.reload()
  await expect(root).not.toHaveAttribute('data-font', 'open-runde')
})

test('избранные реакции сохраняются, обновляются в соседней вкладке и ограничены пятью', async ({ page, context }) => {
  const second = await context.newPage()
  await second.goto('/')
  const selected = ['сердце', 'звезда', 'деньги', 'вопрос', 'молния']
  for (const tab of [page, second]) {
    await openSettings(tab, 'Кастомизация')
  }
  const firstRegion = settingsSection(page, 'Кастомизация').getByRole('region', { name: 'Избранные реакции' })
  const secondRegion = settingsSection(second, 'Кастомизация').getByRole('region', { name: 'Избранные реакции' })
  await expect(firstRegion.getByText('0 из 5')).toBeVisible()
  for (const name of selected) await firstRegion.getByRole('button', { name, exact: true }).click()
  await expect(secondRegion.getByText('5 из 5')).toBeVisible()
  await expect(secondRegion.getByRole('button', { name: 'плачет' })).toBeDisabled()
  await secondRegion.getByRole('button', { name: 'сердце' }).click()
  await expect(firstRegion.getByRole('button', { name: 'плачет' })).toBeEnabled()
  await page.reload()
  await openSettings(page, 'Кастомизация')
  await expect(firstRegion.getByText('4 из 5')).toBeVisible()
  for (const name of selected.slice(1)) await firstRegion.getByRole('button', { name, exact: true }).click()
  await expect(secondRegion.getByText('0 из 5')).toBeVisible()
  await second.close()
})

test('первая карточка заполненного спринта видна целиком без прокрутки', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const state = createSeed()
  const sprint = state.sprints[0]
  sprint.goal = 'Проверить обновлённый онбординг на тестовом стенде и убрать ручной ввод реквизитов.'
  const weekItems = state.items.filter(item => item.sprintId === sprint.id)
  const first = weekItems.find(item => item.lane === 'todo')!
  first.number = 14
  first.body = 'Подтянуть название организации и адрес по ИНН. Если поиск не сработал, оставить ручной ввод. При повторном открытии формы сохранить введённые данные, чтобы менеджеру не пришлось заполнять её заново.'
  const otherLanes = ['todo', 'todo', 'doing', 'done'] as const
  const extraItems = state.items.filter(item => item.sprintId === null)
  state.items = [...weekItems, ...extraItems.map((item, index) => ({
    ...item, sprintId: sprint.id, lane: otherLanes[index],
  }))]
  await page.goto('about:blank')
  const reset = await page.request.post('/__test/reset', { data: state })
  expect(reset.ok()).toBeTruthy()
  await page.goto('/#/sprint')
  const goal = page.locator('.week-goal-copy')
  await expect(goal).toHaveText(sprint.goal)
  await expect(page.getByRole('dialog', { name: 'Цель недели' })).toBeHidden()
  await expect(page.getByRole('region', { name: 'Цели недели' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const goalBox = (await page.locator('.week-goal').boundingBox())!
  const panelBox = (await page.locator('.sprint-page .app-main').boundingBox())!
  const goalMargin = testInfo.project.name === 'mobile' ? 16 : 0
  expect(goalBox.x - panelBox.x).toBeCloseTo(goalMargin, 0)
  expect(panelBox.width - goalBox.width).toBeCloseTo(2 * goalMargin, 0)
  expect(panelBox.y - goalBox.y - goalBox.height).toBeCloseTo(testInfo.project.name === 'mobile' ? 19 : 0, 1)
  if (testInfo.project.name !== 'mobile') {
    const toolbarBox = (await page.locator('.sprint-page .summary-actions').boundingBox())!
    expect(toolbarBox.y - panelBox.y).toBe(11.5)
    expect(toolbarBox.x - panelBox.x).toBeCloseTo(toolbarBox.y - panelBox.y, 1)
    expect(panelBox.x + panelBox.width - toolbarBox.x - toolbarBox.width).toBeCloseTo(toolbarBox.y - panelBox.y, 1)
  }
  const card = page.locator('[data-lane="todo"] .task-card').first()
  await expect(card).toContainText(first.title)
  const preview = card.locator('.task-preview')
  await expect(preview).toHaveText(first.body)
  const lines = await preview.evaluate(el => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight))
  expect(lines).toBeCloseTo(2, 1)
  expect(await preview.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
  await expect(card.locator('.owner-chip')).toHaveAccessibleName('Сменить исполнителя: Даша')
  await expect(card.getByRole('button', { name: 'Действия с задачей' })).toBeVisible()
  const nav = page.locator('.mobile-dock')
  const initialCardBox = await card.boundingBox()
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    let visibleBottom = page.viewportSize()!.height
    if (testInfo.project.name === 'mobile') {
      await expect(nav).toBeInViewport()
      visibleBottom = (await nav.boundingBox())!.y
    }
    const box = await card.boundingBox()
    expect(box).toEqual(initialCardBox)
    expect(await page.locator('.week-goal').boundingBox()).toEqual(goalBox)
    const numberContrast = await card.evaluate(element => {
      const number = getComputedStyle(element.querySelector('.task-number')!)
      const paint = document.createElement('canvas').getContext('2d')!
      const luminance = () => {
        const [r, g, b] = Array.from(paint.getImageData(0, 0, 1, 1).data, byte => {
          const value = byte / 255
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      paint.fillStyle = getComputedStyle(element).backgroundColor
      paint.fillRect(0, 0, 1, 1)
      const background = luminance()
      paint.globalAlpha = Number(number.opacity)
      paint.fillStyle = number.color
      paint.fillRect(0, 0, 1, 1)
      const text = luminance()
      return (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05)
    })
    expect(numberContrast).toBeGreaterThanOrEqual(4.5)
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    expect(box!.y).toBeGreaterThanOrEqual(0)
    expect(box!.y + box!.height).toBeLessThanOrEqual(visibleBottom)
  }
})

test('на телефоне разделитель и колонки закрепляются, а карточки прокручиваются под ними', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile')
  const state = createSeed()
  const sample = state.items.find(item => item.lane === 'todo')!
  state.items.push(...Array.from({ length: 8 }, (_, index) => ({
    ...sample, id: `scroll-card-${index}`, number: undefined, title: `Карточка для прокрутки ${index + 1}`,
  })))
  await page.goto('about:blank')
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBeTruthy()
  await page.goto('/#/sprint')

  const viewport = page.locator('.sprint-page')
  const goals = viewport.locator('.week-goal')
  const grip = goals.getByRole('button', { name: 'Цели недели' })
  const edge = viewport.locator('.lane-tab-bar')
  const tabs = edge.locator('.lane-tabs')
  const cards = viewport.locator('[data-lane="todo"] .task-card')
  const header = (await page.getByRole('banner').first().boundingBox())!
  const start = (await goals.boundingBox())!
  await expect(tabs.locator('button[aria-pressed="true"]')).toHaveCSS('border-bottom-width', '0px')
  expect(await tabs.evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0)
  expect(start.y - header.y - header.height).toBe(19)
  expect((await edge.boundingBox())!.y - start.y - start.height).toBe(19)

  await viewport.evaluate(node => node.scrollTo({ top: 86, behavior: 'instant' }))
  const pinned = await edge.boundingBox()
  const pinnedTabs = await tabs.boundingBox()
  const pinnedGrip = await grip.boundingBox()
  const cardTop = (await cards.first().boundingBox())!.y
  expect(pinned!.y - header.y - header.height).toBe(19)
  await viewport.evaluate(node => node.scrollBy({ top: 160, behavior: 'instant' }))
  expect(await edge.boundingBox()).toEqual(pinned)
  expect(await tabs.boundingBox()).toEqual(pinnedTabs)
  expect(await grip.boundingBox()).toEqual(pinnedGrip)
  expect((await cards.first().boundingBox())!.y).toBeCloseTo(cardTop - 160, 1)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)

  await tabs.getByRole('button', { name: 'В работе 1' }).click()
  await expect(tabs.getByRole('button', { name: 'В работе 1' })).toHaveAttribute('aria-pressed', 'true')
  expect(await edge.boundingBox()).toEqual(pinned)
  const doing = (await viewport.locator('[data-lane="doing"] .task-card').boundingBox())!
  expect(doing.y).toBeCloseTo(pinned!.y + pinned!.height, 0)
  await grip.click()
  await expect(grip).toHaveAttribute('aria-expanded', 'true')
  expect(await viewport.evaluate(node => node.scrollTop)).toBe(0)
})

test('на телефоне цели раскрываются жестом и стикеры выстраиваются до появления карточек', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile')
  const state = createSeed()
  state.sprints[0].additionalGoalResults = ['Проверить заявки', 'Обсудить выводы']
  state.sprints[0].goalResultDone = [false, true, false]
  await page.goto('about:blank')
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBeTruthy()
  await page.goto('/#/sprint')

  const section = page.getByRole('region', { name: 'Цели недели' })
  const summary = section.locator('.week-goal-summary')
  const toggle = section.getByRole('button', { name: 'Цели недели' })
  const list = section.locator('.week-goal-list')
  const stickers = section.locator('.icon-sticker')
  const firstDescription = list.locator('.week-goal-copy').first()
  await expect(toggle).toHaveAccessibleDescription('1 из 3')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(section.getByRole('listitem')).toHaveCount(0)
  const compact = (await summary.boundingBox())!.height
  const travel = (await list.boundingBox())!.height - compact
  await expect(section).toHaveCSS('height', `${compact}px`)
  const fan = await stickers.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().x))
  expect(fan[0]).toBeLessThan(fan[1])
  expect(fan[1]).toBeLessThan(fan[2])

  const grip = async () => {
    const box = (await toggle.boundingBox())!
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const expectCenteredGrip = async () => {
    const goalBox = (await section.boundingBox())!
    const panelBox = (await page.locator('.sprint-page > .app-main').boundingBox())!
    const halfLine = await toggle.evaluate(node => parseFloat(getComputedStyle(node, '::after').height) / 2)
    const { y } = await grip()
    expect(y - halfLine - goalBox.y - goalBox.height).toBeCloseTo(8, 1)
    expect(panelBox.y - y - halfLine).toBeCloseTo(8, 1)
  }
  await expectCenteredGrip()
  let origin = await grip()
  const touch = await page.context().newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', offset = 0) =>
    touch.send('Input.dispatchTouchEvent', {
      type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x: origin.x, y: origin.y + offset }],
    })
  const expectTravel = (offset: number) => expect.poll(async () => Math.round((await grip()).y - origin.y)).toBe(offset)

  await section.getByRole('heading', { name: 'Цели недели' }).click({ force: true })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await send('touchStart')
  await send('touchMove', 22)
  await expectTravel(22)
  await send('touchEnd')
  await expect(section).toHaveCSS('height', `${compact}px`)
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')

  const aligned = Math.floor(travel * .65)
  await send('touchStart')
  await send('touchMove', aligned)
  await expectTravel(aligned)
  const column = await stickers.evaluateAll(nodes => nodes.map(node => {
    const { x, y } = node.getBoundingClientRect()
    return { x, y }
  }))
  expect(Math.abs(column[0].x - column[2].x)).toBeLessThan(1)
  expect(column[2].y - column[0].y).toBeGreaterThan(100)
  await expect(summary).toHaveCSS('opacity', '0')
  await expect(firstDescription).toHaveCSS('opacity', '0')
  await send('touchCancel')
  await expect(section).toHaveCSS('height', `${compact}px`)

  await send('touchStart')
  await send('touchMove', aligned)
  await send('touchEnd')
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(firstDescription).toHaveCSS('opacity', '1')
  await expectCenteredGrip()
  await expect(section.getByRole('listitem')).toHaveCount(3)
  await stickers.first().click()
  await expect(toggle).toHaveAccessibleDescription('2 из 3')

  origin = await grip()
  await send('touchStart')
  await send('touchMove', -58)
  await expectTravel(-58)
  await send('touchMove', -32)
  await expectTravel(-32)
  await send('touchMove', -aligned)
  await send('touchEnd')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(section).toHaveCSS('height', `${compact}px`)
  await expectNoPageOverflow(page)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(await section.evaluate(node => node.getAnimations().length)).toBe(0)
  await toggle.press('Enter')
  await expect(section).toHaveCSS('height', `${compact}px`)
  await touch.detach()
})

test('свободный слот идёт за целями и открывает создание цели', async ({ page }) => {
  await openWeekGoals(page)
  const section = page.getByRole('region', { name: 'Цели недели' })
  const slot = section.getByRole('button', { name: 'Добавить результат' })
  const goal = section.locator('.week-goal-card').first()
  const box = (await goal.boundingBox())!
  const addBox = (await slot.boundingBox())!
  const listBox = (await section.getByRole('list').boundingBox())!
  if (page.viewportSize()!.width < 768) {
    await expect(section.locator('.week-goal-summary')).toHaveCSS('opacity', '0')
    expect(box.y - listBox.y).toBeLessThan(8)
  }
  expect(box.x).toBeCloseTo(listBox.x)
  expect(addBox.width).toBeCloseTo(box.width, 1)
  expect(addBox.height).toBe(box.height)
  expect(addBox.x > box.x || addBox.y > box.y).toBe(true)
  const outline = slot.locator('.sprint-card-outline rect')
  await expect(outline).toHaveAttribute('stroke-dasharray', '8 7')
  await expect(outline).toHaveAttribute('stroke-width', '1.75')
  await expect(section.locator('.week-goal-slot .week-goal-light')).toHaveCount(0)
  await goal.locator('.week-goal-copy').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(goal.getByRole('textbox')).toHaveCount(0)
  await expect(goal.locator('.icon-sticker-art')).toHaveAttribute('data-icon', 'briefcase')
  await slot.click()
  const dialog = page.getByRole('dialog', { name: 'Новая цель недели' })
  const goalName = dialog.getByRole('textbox', { name: 'Название' })
  const icon = dialog.getByRole('radio', { name: 'Портфель' })
  await expect(icon).toBeChecked()
  const fieldGap = await dialog.getByRole('group', { name: 'Иконка' }).evaluate(palette => {
    const field = palette.closest('form')!.querySelector('textarea')!
    return field.getBoundingClientRect().top - palette.getBoundingClientRect().bottom
  })
  expect(fieldGap).toBeGreaterThanOrEqual(0)
  if (page.viewportSize()!.width >= 768) {
    const bounds = (await dialog.boundingBox())!
    expect(bounds.y + bounds.height / 2).toBeCloseTo(page.viewportSize()!.height / 2, 0)
  }
  if (await page.evaluate(() => matchMedia('(max-width: 767px), (pointer: coarse)').matches)) {
    await expect(icon).toBeFocused()
  } else {
    await expect(goalName).toBeFocused()
  }
  await goalName.fill('Отправить макет')
  await expect(dialog.getByRole('textbox')).toHaveCount(1)
  await dialog.getByRole('radio', { name: 'Флаг' }).check()
  await dialog.getByRole('button', { name: 'Создать' }).click()
  const created = section.locator('.week-goal-card').nth(1)
  await expect(created.locator('.week-goal-copy')).toHaveText('Отправить макет')
  expect((await created.boundingBox())!.x).toBe(addBox.x)
  await expect(created.locator('.icon-sticker-art')).toHaveAttribute('data-icon', 'flag')
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).sprints[0].goalResultDetails?.[1])
    .toEqual({ icon: 'flag' })
  await page.reload()
  await openWeekGoals(page)
  await goalAction(created, 'Редактировать')
  const details = page.getByRole('dialog', { name: 'Цель недели' })
  await expect(details.getByRole('textbox')).toHaveCount(1)
  await expect(details.getByRole('radio', { name: 'Флаг' })).toBeChecked()
  await details.getByLabel('Название').press('Escape')
  await expect(slot).toBeVisible()
})

test('мобильная шторка новой цели остаётся над клавиатурой', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Мобильное создание цели')
  await page.setViewportSize({ width: 320, height: 740 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openWeekGoals(page)
  const trigger = page.getByRole('button', { name: 'Добавить результат' })
  await trigger.click()
  const drawer = page.getByRole('dialog', { name: 'Новая цель недели' })
  const name = drawer.getByRole('textbox', { name: 'Название' })
  expect(await drawer.boundingBox()).toMatchObject({ x: 0, width: 320 })
  const drawerBottom = () => drawer.evaluate(node => node.getBoundingClientRect().bottom)
  await expect.poll(drawerBottom).toBe(740)

  await name.fill('Цель с телефона')
  // Emulate the keyboard shrinking and panning the visual viewport without resizing the layout viewport.
  await page.evaluate(() => {
    const viewport = window.visualViewport!
    Object.defineProperties(viewport, {
      height: { configurable: true, value: 260 },
      offsetTop: { configurable: true, value: 24 },
    })
    viewport.dispatchEvent(new Event('resize'))
  })
  await expect.poll(drawerBottom).toBe(284)
  await expect(name).toBeFocused()
  const submit = drawer.getByRole('button', { name: 'Создать' })
  const nameBox = (await name.boundingBox())!
  const submitBox = (await submit.boundingBox())!
  expect(nameBox.y + nameBox.height).toBeLessThan(submitBox.y)
  expect(submitBox.y + submitBox.height).toBeLessThanOrEqual(284)
  await expect(submit).toBeEnabled()

  await page.evaluate(() => {
    const viewport = window.visualViewport!
    Object.defineProperty(viewport, 'offsetTop', { configurable: true, value: 40 })
    viewport.dispatchEvent(new Event('scroll'))
  })
  await expect.poll(drawerBottom).toBe(300)
  await page.evaluate(() => {
    const viewport = window.visualViewport!
    Reflect.deleteProperty(viewport, 'height')
    Reflect.deleteProperty(viewport, 'offsetTop')
    viewport.dispatchEvent(new Event('resize'))
  })
  await expect.poll(drawerBottom).toBe(740)
  await expect(name).toHaveValue('Цель с телефона')
  await drawer.getByRole('button', { name: 'Отмена' }).click()
  await expect(drawer).toBeHidden()
  await expect(trigger).toBeFocused()
})

test('результаты цели сохраняют порядок при создании и удалении', async ({ page }) => {
  const section = page.getByRole('region', { name: 'Цели недели' })
  const cards = section.getByRole('listitem')
  const stacked = await page.evaluate(() => matchMedia('(max-width: 767px)').matches)
  const add = section.getByRole('button', { name: 'Добавить результат' })
  const texts = ['Проверить новый сценарий на пяти пробных заявках',
    'Собрать обратную связь команды', 'Согласовать правки к форме заявки']
  for (const [index, text] of texts.entries()) {
    if (index) {
      await add.click()
      const dialog = page.getByRole('dialog', { name: 'Новая цель недели' })
      await dialog.getByLabel('Название').fill(text)
      await dialog.getByRole('button', { name: 'Создать' }).click()
    } else await setSprintGoal(page, text)
    const card = cards.nth(index)
    await expect(card.locator('.week-goal-copy')).toHaveCSS('font-size', '14px')
  }
  await expect(add).toHaveCount(0)
  for (const [i, text] of texts.entries()) await expect(cards.nth(i).locator('.week-goal-copy')).toHaveText(text)
  const beams = section.locator('.week-goal-beam')
  const colors = await beams.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).backgroundImage))
  expect(new Set(colors).size).toBe(texts.length)
  expect(colors).not.toContain('none')
  for (const hue of await beams.evaluateAll(nodes => nodes.map(node => parseFloat(getComputedStyle(node).getPropertyValue('--goal-hue'))))) {
    expect(hue < 90 || hue >= 225).toBe(true)
  }
  const boxes = await cards.locator('.week-goal-card').evaluateAll(elements => elements.map(el => {
    const { x, y, width, height } = el.getBoundingClientRect()
    return { x, y, width, height }
  }))
  const lightEnds = await section.locator('.week-goal-light').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().bottom))
  const panel = (await page.locator('.sprint-page > .app-main').boundingBox())!
  const margin = stacked ? 16 : 0
  expect(boxes[0].x).toBeCloseTo(panel.x + margin, 1)
  expect(boxes[2].x + boxes[2].width).toBeCloseTo(panel.x + panel.width - margin, 1)
  for (const [index, box] of boxes.entries()) {
    expect(box.width).toBeCloseTo(stacked ? panel.width - 2 * margin : boxes[0].width, 1)
    if (stacked) expect(box.x).toBeCloseTo(panel.x + margin, 1)
    else if (index > 0) expect(box.x - boxes[index - 1].x - boxes[index - 1].width).toBeCloseTo(12, 1)
    expect(box.height).toBe(boxes[0].height)
    if (stacked) {
      if (index < boxes.length - 1) expect(lightEnds[index] - box.y - box.height).toBeCloseTo(6, 1)
      else expect(lightEnds[index]).toBeCloseTo(panel.y - 19, 1)
      if (index > 0) expect(box.y).toBeCloseTo(lightEnds[index - 1], 1)
    } else expect(box.y).toBe(boxes[0].y)
  }
  await expectNoPageOverflow(page)
  // A reload in the middle of the three writes can restore an older local draft.
  await expect.poll(async () => {
    const state = await page.request.get('/api/state').then(response => response.json())
    const week = state.sprints[0]
    return [week.goal, ...(week.additionalGoalResults ?? [])]
  }).toEqual(texts)
  await page.reload()
  await openWeekGoals(page)
  for (const [i, text] of texts.entries()) await expect(cards.nth(i).locator('.week-goal-copy')).toHaveText(text)
  expect(await beams.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).backgroundImage))).toEqual(colors)
  const second = cards.nth(1)
  await goalAction(second, 'Удалить')
  const confirm = page.getByRole('alertdialog')
  await confirm.getByRole('button', { name: 'Отмена' }).click()
  await expect(second.locator('.week-goal-copy')).toHaveText(texts[1])
  await goalAction(second, 'Удалить')
  await confirm.getByRole('button', { name: 'Удалить' }).click()
  await expect(cards).toHaveCount(2)
  await expect(second.locator('.week-goal-copy')).toHaveText(texts[2])
})

test('карточки и отметка выполнения относятся к выбранной неделе', async ({ page }) => {
  const section = page.getByRole('region', { name: 'Цели недели' })
  const result = section.locator('.icon-sticker')
  const light = () => section.locator('.week-goal-beam').evaluate(node => getComputedStyle(node).backgroundImage)
  const originalLight = await light()
  const editedGoal = 'Уточнить цель вместе с командой'
  await setSprintGoal(page, editedGoal)
  await expectSavedGoal(page, editedGoal)
  expect(await light()).toBe(originalLight)
  await expect(result).toHaveAttribute('aria-pressed', 'false')
  await result.press('Space')
  await expect(result).toHaveAttribute('aria-pressed', 'true')
  const completedLight = await light()
  expect(completedLight).not.toBe(originalLight)
  await expect(section.locator('.icon-sticker')).toHaveCSS('--foil-base', '#21a038')
  await expect.poll(async () => {
    const saved = await page.request.get('/api/state').then(response => response.json())
    return saved.sprints[0].goalClosed
  }).toBe(true)
  await page.getByRole('button', { name: 'Следующая неделя' }).click()
  await openWeekGoals(page)
  await expect(section.getByRole('listitem')).toHaveCount(0)
  await section.getByRole('button', { name: 'Добавить результат' }).click()
  const nextGoal = page.getByRole('dialog', { name: 'Новая цель недели' })
  await nextGoal.getByLabel('Название').fill('Подвести итоги следующей недели')
  await nextGoal.getByRole('button', { name: 'Создать' }).click()
  await expect(result).toHaveAttribute('aria-pressed', 'false')
  expect(await light()).not.toBe(originalLight)
  const mobile = page.viewportSize()!.width < 768
  await page.getByRole('button', { name: mobile ? 'Предыдущая неделя' : /Вернуться к текущей неделе/ }).click()
  await page.reload()
  await openWeekGoals(page)
  await expect(section.locator('.week-goal-copy')).toHaveText(editedGoal)
  await expect(result).toHaveAttribute('aria-pressed', 'true')
  expect(await light()).toBe(completedLight)
  await result.click()
  expect(await light()).toBe(originalLight)
})

// A round trip to the test process can outlast the 100 ms turn.
async function pauseStickerOnClick(rotor: Locator) {
  await rotor.evaluate(node => {
    document.addEventListener('click', () => node.getAnimations()[0]?.pause(), { once: true })
  })
}

test('стикер внутри карточки отмечает только свой результат и сохраняет отметку', async ({ page }) => {
  const state = createSeed()
  const sprint = state.sprints[0]
  sprint.additionalGoalResults = ['Проверить заявки', 'Обсудить выводы']
  await page.goto('about:blank')
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBeTruthy()
  await page.goto('/#/sprint')
  await openWeekGoals(page)
  const section = page.getByRole('region', { name: 'Цели недели' })
  const cards = section.locator('.week-goal-card')
  const stickers = cards.getByRole('button', { name: /Выполнение результата/ })
  await expect(stickers).toHaveCount(3)
  for (const card of await cards.all()) {
    const box = (await card.boundingBox())!
    const stickerBox = (await card.locator('.icon-sticker').boundingBox())!
    const titleBox = (await card.locator('.week-goal-copy').boundingBox())!
    expect(stickerBox.x - box.x).toBeCloseTo(16)
    expect(titleBox.x - stickerBox.x - stickerBox.width).toBeCloseTo(10)
    expect(stickerBox.y).toBeGreaterThan(box.y)
    expect(stickerBox.y + stickerBox.height).toBeLessThan(box.y + box.height)
  }
  const lamp = stickers.nth(1).locator('fePointLight')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const nearEdge = { position: { x: 10, y: 10 } }
  await stickers.nth(1).hover(nearEdge)
  await expect(lamp).not.toHaveAttribute('x', '76')
  await expect(stickers.nth(1).locator('.icon-sticker-art')).toHaveCSS('filter', 'none')
  const rotor = stickers.nth(1).locator('.icon-sticker-spin')
  const foilBox = (await rotor.boundingBox())!
  const ink = rotor.locator('linearGradient stop').nth(1)
  const originalFoil = await ink.evaluate(node => getComputedStyle(node).stopColor)
  await pauseStickerOnClick(rotor)
  await stickers.nth(1).click(nearEdge)
  const frames = await rotor.evaluate(async node => {
    const [turn] = node.getAnimations()
    turn.pause()
    await turn.ready
    const duration = Number(turn.effect!.getTiming().duration)
    const stop = node.querySelectorAll('linearGradient stop')[1]
    const seal = node.querySelector('.icon-sticker-check')!
    const frames = Array.from({ length: 101 }, (_, percent) => {
      turn.currentTime = duration * percent / 100
      const { width, height } = node.getBoundingClientRect()
      return { width, height, foil: getComputedStyle(stop).stopColor, check: getComputedStyle(seal).visibility }
    })
    turn.finish()
    return frames
  })
  const front = frames[0]
  const back = frames[frames.length - 1]
  const edgeWidth = foilBox.width / 4
  const edgeStarts = frames.map((frame, index) =>
    frame.width < edgeWidth && frames[index - 1]?.width >= edgeWidth ? index : -1
  ).filter(index => index >= 0)
  expect(edgeStarts).toHaveLength(1)
  expect(Math.min(...frames.map(frame => frame.width))).toBeGreaterThan(1)
  const reveal = frames.findIndex(frame => frame.check === 'visible')
  expect(reveal).toBeGreaterThanOrEqual(edgeStarts[0])
  expect(frames[reveal].width).toBeLessThan(edgeWidth)
  expect(frames.every(frame => frame.foil === back.foil)).toBe(true)
  expect(frames.slice(reveal).every(frame => frame.check === 'visible')).toBe(true)
  expect(back.foil).not.toBe(originalFoil)
  expect(back.check).toBe('visible')
  for (const face of [front, back]) {
    expect(face.width).toBeCloseTo(foilBox.width)
    expect(face.height).toBeCloseTo(foilBox.height)
  }
  await expect(stickers.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await expect(stickers.nth(1)).toHaveCSS('--foil-base', '#21a038')
  await expect(ink).toHaveCSS('stop-color', back.foil)
  const seal = section.locator('.icon-sticker-check:visible')
  await expect(seal).toHaveCount(1)
  const sealBox = (await seal.boundingBox())!
  expect(sealBox.y - foilBox.y).toBeCloseTo(5)
  expect(foilBox.x + foilBox.width - sealBox.x - sealBox.width).toBeCloseTo(3)
  await expect(stickers.nth(0)).toHaveAttribute('aria-pressed', 'false')
  await expect(stickers.nth(2)).toHaveAttribute('aria-pressed', 'false')
  await expect(section.getByRole('checkbox')).toHaveCount(0)
  await expect(section).not.toContainText('Выполнено 1 из 3')
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).sprints[0].goalResultDone)
    .toEqual([false, true, false])
  await page.reload()
  await openWeekGoals(page)
  await expect(stickers.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await goalAction(cards.first(), 'Удалить')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Удалить' }).click()
  await expect(stickers).toHaveCount(2)
  await expect(stickers.first()).toHaveAttribute('aria-pressed', 'true')
  await expect(stickers.first()).toHaveAccessibleName(/Проверить заявки/)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await stickers.first().press('Space')
  await expect(stickers.first()).toHaveAttribute('aria-pressed', 'false')
  await expect(stickers.first()).not.toHaveCSS('--foil-base', '#21a038')
  await stickers.first().click()
  expect(await stickers.first().locator('.icon-sticker-spin').evaluate(node => node.getAnimations().length)).toBe(0)
  await stickers.last().click()
  await expect(stickers.first()).toHaveAttribute('aria-pressed', 'true')
  await expect(stickers.last()).toHaveAttribute('aria-pressed', 'true')
  const lastSeal = (await stickers.last().locator('.icon-sticker-check').boundingBox())!
  await page.mouse.click(lastSeal.x + lastSeal.width / 2, lastSeal.y + lastSeal.height / 2)
  await expect(stickers.last()).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('каждое нажатие по вращающемуся стикеру меняет цвет и разворачивает текущий оборот', async ({ page }) => {
  await openWeekGoals(page)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const button = page.locator('.icon-sticker').first()
  const rotor = button.locator('.icon-sticker-spin')
  const ink = rotor.locator('linearGradient stop').nth(1)
  const initialColor = await ink.evaluate(stop => getComputedStyle(stop).stopColor)
  const box = (await button.boundingBox())!
  const click = () => page.mouse.click(box.x + 10, box.y + 10)
  await pauseStickerOnClick(rotor)
  await click()
  const turn = await rotor.evaluateHandle(n => n.getAnimations()[0])
  const duration = await turn.evaluate(a => Number(a.effect!.getTiming().duration))
  expect(duration).toBe(100)
  const completedColor = await ink.evaluate(stop => getComputedStyle(stop).stopColor)
  expect(completedColor).not.toBe(initialColor)

  for (const [index, progress] of [.96, .48, .4, .2].entries()) {
    const sample = await rotor.evaluateHandle(async (node, { turn, progress, duration }) => {
      turn.pause()
      await turn.ready
      turn.currentTime = duration * progress
      const before = turn.effect!.getComputedTiming().progress!
      const result = { same: false, rate: 0, jump: 1, hitButton: false }
      document.addEventListener('click', event => {
        result.hitButton = event.target === node.parentElement
        result.same = node.getAnimations()[0] === turn
        result.rate = turn.playbackRate
        result.jump = Math.abs(turn.effect!.getComputedTiming().progress! - before)
      }, { once: true })
      return result
    }, { turn, progress, duration })
    await click()
    const complete = index % 2 === 1
    const frame = await sample.jsonValue()
    expect(frame.hitButton && frame.same).toBe(true)
    expect(frame.rate).toBe(complete ? 1 : -1)
    expect(frame.jump).toBeLessThan(.002)
    await expect(button).toHaveAttribute('aria-pressed', String(complete))
    await expect(ink).toHaveCSS('stop-color', complete ? completedColor : initialColor)
    if (!complete) await expect(button.locator('.icon-sticker-check')).toBeHidden()
    if (index < 2) {
      const positions = await turn.evaluate(async (a, duration) => {
        a.pause()
        await a.ready
        return [.1, .25, .85, .98].map(elapsed => {
          const reverse = a.playbackRate < 0
          a.currentTime = duration * (reverse ? 1 - elapsed : elapsed)
          const position = a.effect!.getComputedTiming().progress!
          return reverse ? 1 - position : position
        })
      }, duration)
      expect(positions[0]).toBeCloseTo(.1, 3)
      expect(positions[1]).toBeCloseTo(.25, 3)
      expect(1 - positions[3]).toBeLessThan(.01)
      expect((1 - positions[3]) / .02).toBeLessThan((positions[3] - positions[2]) / .13)
    }
  }
  await turn.evaluate(a => a.finished.then(() => {}))
  await expect(button.locator('.icon-sticker-check')).toBeVisible()
})

test('прежняя цель с разделителями открывается карточками без изменения исходного текста', async ({ page }) => {
  const state = createSeed()
  const texts = ['Собрать примеры', 'Проверить заявки', 'Обсудить выводы']
  const legacy = texts.join(' \\ ')
  state.sprints[0].goal = legacy
  await page.goto('about:blank')
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBeTruthy()
  await page.goto('/#/sprint')
  await openWeekGoals(page)
  const cards = page.locator('.week-goal-result')
  for (const [i, text] of texts.entries()) await expect(cards.nth(i).locator('.week-goal-copy')).toHaveText(text)
  const second = cards.nth(1)
  await goalAction(second, 'Редактировать')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Название')).toHaveValue(texts[1])
  await dialog.getByRole('button', { name: 'Сохранить' }).click()
  await expectSavedGoal(page, legacy)
})

test('карточка показывает исполнителя, а страница задачи также показывает автора', async ({ page }) => {
  const card = page.locator('.task-card').filter({ hasText: 'Автозаполнение реквизитов' })
  await expect(card.locator('.owner-chip')).toHaveAccessibleName('Сменить исполнителя: Даша')
  await expect(card.getByLabel('Автор задачи: Лиля')).toBeHidden()

  await card
    .getByRole('button', { name: 'Автозаполнение реквизитов в онбординге', exact: true })
    .click()
  const dialog = page.getByRole('main', { name: /Задача:/ })
  await selectTaskSection(page, 'Свойства')
  await expect(dialog.getByLabel('Автор задачи: Лиля')).toBeVisible()
})

test('основные разделы не создают глобальный горизонтальный скролл', async ({ page }) => {
  await expectNoPageOverflow(page)

  for (const section of ['Задачи', 'Команда']) {
    await page.getByRole('button', { name: section, exact: true }).click()
    await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible()
    await expectNoPageOverflow(page)
  }
})

test('панель показывает короткий заголовок, редактор сохраняет полный текст', async ({ page }) => {
  await openWeekGoals(page)
  const goal = page.locator('.week-goal-copy')
  const field = page.locator('.week-goal')
  const initialHeight = (await field.boundingBox())!.height
  const lines = [
    'Подготовить онбординг новых клиентов без ручных правок и проверить весь путь от регистрации до первой заявки.',
    'Проверить спорные сценарии вместе с командой.',
    'Согласовать изменения формы.',
    'Обновить подсказки для новых клиентов.',
    'Подвести итоги в конце недели.',
  ]
  await setSprintGoal(page, lines.join('\n'))

  expect((await field.boundingBox())!.height).toBe(initialHeight)
  await expect(goal).toHaveText(lines.join('\n'))
  expect(await goal.evaluate(el => el.clientHeight)).toBeLessThanOrEqual(40)
  expect(await goal.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
  await goalAction(field.locator('.week-goal-card'), 'Редактировать')
  const input = page.getByRole('dialog').getByLabel('Название')
  await expect(input).toHaveValue(lines.join('\n'))
  await expect(goal).toHaveCSS('font-size', '14px')
  expect((await field.boundingBox())!.height).toBe(initialHeight)
  await input.press('Escape')
  const fieldBox = (await field.boundingBox())!
  const columns = (await page.locator('.sprint-page .kanban').boundingBox())!
  expect(fieldBox.y + fieldBox.height).toBeLessThan(columns.y)
  await expectNoPageOverflow(page)
})

test('диалоги, панели и меню открываются без анимации', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  async function expectInstant(surface: Locator) {
    await expect(surface).toBeVisible()
    await expect(surface).toHaveCSS('animation-name', 'none')
    await expect(surface).toHaveCSS('transition-duration', '0s')
    await expect(surface).toHaveCSS('transform', 'none')
    await expect(surface).toHaveCSS('opacity', '1')
  }

  await page.getByRole('button', { name: 'Закрыть спринт', exact: true }).click()
  const confirm = page.getByRole('alertdialog')
  await expectInstant(confirm)
  await confirm.getByRole('button', { name: 'Отмена' }).click()

  const card = page.locator('[data-lane="todo"] .task-card').first()
  await card.getByRole('button', { name: 'Добавить реакцию' }).click()
  await expectInstant(card.getByRole('menu'))
  await page.keyboard.press('Escape')
  await card.locator('.task-title').click()
  const drawer = page.getByRole('main', { name: /Задача:/ })
  await expectInstant(drawer)
  await expectInstant(drawer.locator('.drawer-section'))
  await selectTaskSection(page, 'Свойства')
  const status = drawer.getByRole('combobox', { name: 'Статус', exact: true })
  await status.click()
  await expectInstant(drawer.getByRole('listbox', { name: 'Статус' }))
  await status.press('Escape')
  await expect(drawer.getByRole('listbox')).toBeHidden()
  await drawer.getByRole('button', { name: 'Назад' }).click()

  await openBoardSection(page, 'Задачи')
  await page.getByRole('button', { name: 'Список', exact: true }).click()
  const criteria = await openCriterionSettings(page)
  await criteria.getByRole('form').first().getByLabel('Название').focus()
  await expectInstant(criteria.getByRole('form').first())
})

test('редактор цели открывается с клавиатуры, отменяет черновик и сохраняет переносы', async ({ page }) => {
  await openWeekGoals(page)
  const card = page.locator('.week-goal-result').first()
  const trigger = card.getByRole('button', { name: /Действия с целью/ })
  await card.locator('.icon-sticker').focus()
  await page.keyboard.press('Tab')
  await expect(trigger).toBeFocused()
  await trigger.press('Enter')
  await trigger.press('Tab')
  await page.keyboard.press('Enter')
  const goal = page.getByRole('dialog').getByLabel('Название')
  await expect(goal).toBeFocused()
  const previous = await goal.inputValue()
  await expect(goal).toHaveCSS('resize', 'none')
  await goal.fill('Строка\n'.repeat(30))
  const expandedHeight = await goal.evaluate(input => input.clientHeight)
  expect(await goal.evaluate(input => input.scrollHeight)).toBeGreaterThan(expandedHeight)
  await goal.fill('Этот черновик будет отменён')
  expect(await goal.evaluate(input => input.clientHeight)).toBeLessThan(expandedHeight)
  await goal.press('Escape')
  await expect(trigger).toBeFocused()
  await expectSavedGoal(page, previous)
  await goalAction(card, 'Редактировать')
  const firstLine = 'Обновить форму'
  const secondLine = 'Проверить вместе с командой'
  const expected = [firstLine, secondLine].join('\n')

  await goal.fill(firstLine)
  await goal.press('End')
  await goal.press('Enter')
  await page.keyboard.insertText(secondLine)
  await goal.press('Control+Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await expectSavedGoal(page, expected)
  await page.reload()
  await openWeekGoals(page)
  await goalAction(card, 'Редактировать')
  await expect(goal).toHaveValue(expected)
})

test('редактор цели сохраняет черновик при обновлении карточки другим участником', async ({ page }) => {
  await openWeekGoals(page)
  const section = page.getByRole('region', { name: 'Цели недели' })
  await goalAction(section.locator('.week-goal-card'), 'Редактировать')
  const draft = page.getByRole('dialog').getByLabel('Название')
  await draft.fill('Мой черновик')
  const other = await page.context().newPage()
  await other.goto('/#/sprint')
  const savedText = 'Уточнить сценарии с командой'
  await setSprintGoal(other, savedText)
  await other.locator('.week-goal .icon-sticker').first().click()
  await expect.poll(async () => {
    const saved = await other.request.get('/api/state').then(response => response.json())
    return saved.sprints[0].goalClosed
  }).toBe(true)
  await page.evaluate(() => window.dispatchEvent(new Event('funban-refresh')))
  await expect(page.locator('.week-goal .icon-sticker').first()).toHaveAttribute('aria-pressed', 'true')
  await draft.press('Control+Enter')
  await expect(page.getByRole('alert')).toContainText('Цель изменилась')
  await expect(draft).toHaveValue('Мой черновик')
  await draft.press('Escape')
  await expect(section.locator('.week-goal-copy')).toHaveText(savedText)
  await expectSavedGoal(page, savedText)
  await other.close()
})

test('доска фильтруется по одному или нескольким исполнителям', async ({ page }) => {
  const filters = await showAssigneeFilters(page)
  const dasha = page.getByRole('button', { name: 'Фильтр по исполнителю: Даша' })
  const svyat = page.getByRole('button', { name: 'Фильтр по исполнителю: Свят' })
  const all = page.getByRole('button', { name: 'Показать все задачи' })
  const noAssignee = filters.getByRole('button', { name: 'хз кто', exact: true })

  for (const member of createSeed().members) {
    const filter = filters.getByRole('button', { name: `Фильтр по исполнителю: ${member.name}` })
    await expect(filter.getByRole('img', { name: member.name })).toBeVisible()
  }
  await expect(noAssignee.locator('svg.face')).toBeVisible()
  await expect(noAssignee.locator('.week-role-icon')).toHaveCount(0)
  await expect(all).toHaveAttribute('aria-pressed', 'true')
  await noAssignee.click()
  await expect(noAssignee).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.task-card')).toHaveCount(0)
  await noAssignee.click()
  await expect(all).toHaveAttribute('aria-pressed', 'true')

  const mobile = page.viewportSize()!.width < 768
  const people = page.locator('.mobile-dock').getByRole('button', { name: 'Исполнители', exact: true })
  if (mobile) {
    await page.keyboard.press('Escape')
    await expect(people).toHaveAttribute('aria-expanded', 'false')
  }
  const tools = mobile ? page.locator('.lane-tab-bar') : page.locator('.sprint-tools')
  const closeSprint = tools.getByRole('button', { name: 'Закрыть спринт', exact: true })
  await closeSprint.click()
  const confirmation = page.getByRole('alertdialog', { name: 'Закрыть этот спринт?' })
  await expect(confirmation).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(confirmation).toBeHidden()
  await expect(closeSprint).toBeFocused()

  await showAssigneeFilters(page)
  await dasha.click()
  if (mobile) {
    await expect(people).toHaveAccessibleDescription('Даша')
    await expect(people.locator('.face')).toHaveCount(1)
  }
  await expect(filters.getByRole('status')).toHaveText('Выбрано фильтров: 1')
  await expect(dasha).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Автозаполнение реквизитов в онбординге', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Проверка шагов онбординга на стейдже', exact: true })).toBeHidden()
  await expect(page.locator('[data-lane="todo"] .column-head > span')).toHaveText('1')
  await expect(page.locator('[data-lane="doing"] .column-head > span')).toHaveText('0')

  await svyat.click()
  if (mobile) {
    await expect(people).toHaveAccessibleDescription('Даша, Свят')
    await expect(people.locator('.face')).toHaveCount(2)
    await filters.getByRole('button', { name: 'Фильтр по исполнителю: Лиля' }).click()
    await expect(people).toHaveText('+1')
    await filters.getByRole('button', { name: 'Фильтр по исполнителю: Лиля' }).click()
  }
  await expect(filters.getByRole('status')).toHaveText('Выбрано фильтров: 2')
  await expect(svyat).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Проверка шагов онбординга на стейдже', exact: true })).toBeVisible()
  await expect(page.locator('[data-lane="todo"] .column-head > span')).toHaveText('1')
  await expect(page.locator('[data-lane="doing"] .column-head > span')).toHaveText('1')

  await expect(page.getByRole('button', { name: 'Починить превью логотипа в шапке заявки', exact: true })).toBeHidden()
  await all.click()
  if (mobile) {
    await expect(people).toHaveAccessibleDescription('Все задачи')
    await page.keyboard.press('Escape')
    await expect(people).toBeFocused()
    await showAssigneeFilters(page)
  }
  await expect(all).toHaveAttribute('aria-pressed', 'true')
  await expect(dasha).toHaveAttribute('aria-pressed', 'false')
  await expect(svyat).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('button', { name: 'Починить превью логотипа в шапке заявки', exact: true })).toBeVisible()
  await expectNoPageOverflow(page)
})

test('кнопка действий карточки сохраняет подсветку, пока открыто её меню', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const card = page.locator('[data-lane="todo"] .task-card').first()
  const trigger = card.getByRole('button', { name: 'Действия с задачей' })
  const option = card.locator('.card-menu button').first()
  const { insets, titleOffset, actionInset } = await card.evaluate(element => {
    const box = element.getBoundingClientRect()
    const action = element.querySelector('.menu-wrap > button')!.getBoundingClientRect()
    const topRow = element.querySelector('.task-card-top')!.getBoundingClientRect()
    const bottomRow = element.querySelector('.task-card-bottom')!.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(element.querySelector('.task-title')!)
    const firstLine = range.getClientRects()[0]
    return {
      insets: [topRow.top - box.top, box.right - action.right, box.bottom - bottomRow.bottom, topRow.left - box.left],
      titleOffset: (action.top + action.bottom - firstLine.top - firstLine.bottom) / 2,
      actionInset: action.top - box.top,
    }
  })
  expect(actionInset).toBeGreaterThan(0)
  expect(Math.abs(titleOffset)).toBeLessThan(1)
  expect(Math.max(...insets) - Math.min(...insets)).toBeLessThan(1)
  const outside = page.getByRole('banner').getByRole('heading', { name: 'Спринт', exact: true })
  await outside.hover()
  const idle = await trigger.evaluate(el => getComputedStyle(el).backgroundColor)
  await trigger.hover()
  await expect(trigger).not.toHaveCSS('background-color', idle)
  const hover = await trigger.evaluate(el => getComputedStyle(el).backgroundColor)

  for (const close of ['toggle', 'outside', 'Escape'] as const) {
    await trigger.click()
    await option.hover()
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')
    await expect(trigger).toHaveCSS('background-color', hover)
    if (close === 'toggle') await trigger.click()
    if (close === 'outside') await outside.click()
    if (close === 'Escape') await page.keyboard.press('Escape')
    await expect(option).toBeHidden()
    await outside.hover()
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await expect(trigger).toHaveCSS('background-color', idle)
  }
})

test('задача двигается по спринту и реакция сохраняется', async ({ page }) => {
  const card = page.locator('.task-card').filter({ hasText: 'Автозаполнение реквизитов' })
  await card.getByLabel('Добавить реакцию').click()
  await page.getByRole('menuitem', { name: 'звезда' }).click()
  await expect(card.getByLabel(/звезда, реакций:/)).toBeVisible()

  await card.getByLabel('Действия с задачей').click()
  await page.getByRole('button', { name: 'В «В работе»' }).click()
  await expect(page.locator('[data-lane="doing"]')).toContainText('Автозаполнение реквизитов')

  await expect.poll(async () => {
    const saved = await page.request.get('/api/state').then((response) => response.json())
    const savedItem = saved.items.find(
      (item: { title: string }) => item.title === 'Автозаполнение реквизитов в онбординге',
    )
    return {
      lane: savedItem?.lane,
      hasStar: savedItem?.stickers.some((sticker: { sticker: string }) => sticker.sticker === 'star') ?? false,
    }
  }).toEqual({ lane: 'doing', hasStar: true })
  await page.reload()
  const movedCard = page.locator('[data-lane="doing"] .task-card').filter({ hasText: 'Автозаполнение реквизитов' })
  await expect(movedCard.getByLabel(/звезда, реакций:/)).toBeVisible()
})

test('перемещение карточки не откатывается при конкурентном обновлении', async ({ page }, testInfo) => {
  const remote = await page.request.get('/api/state').then((response) => response.json())
  remote.sprints = remote.sprints.map((sprint: { goal: string }, index: number) =>
    index === 0 ? { ...sprint, goal: `${sprint.goal} ` } : sprint,
  )
  const externalSave = await page.request.put('/api/state', { data: remote, headers: { 'X-Funban-Base-Updated-At': String(remote.updatedAt) } })
  expect(externalSave.ok()).toBeTruthy()

  const card = page.locator('.task-card').filter({ hasText: 'Автозаполнение реквизитов' })
  if (testInfo.project.name === 'mobile') {
    await card.getByLabel('Действия с задачей').click()
    await page.getByRole('button', { name: 'В «В работе»', exact: true }).click()
  } else {
    await card.dragTo(page.locator('[data-lane="doing"]'))
  }
  await expect(page.locator('[data-lane="doing"]')).toContainText('Автозаполнение реквизитов')

  await expect.poll(async () => {
    const saved = await page.request.get('/api/state').then((response) => response.json())
    return saved.items.find(
      (item: { title: string }) => item.title === 'Автозаполнение реквизитов в онбординге',
    )?.lane
  }).toBe('doing')
  const persisted = await page.request.get('/api/state').then((response) => response.json())
  expect(persisted.sprints[0].goal).toBe(remote.sprints[0].goal)
  await page.waitForTimeout(4_200)
  await expect(page.locator('[data-lane="doing"]')).toContainText('Автозаполнение реквизитов')
  const stable = await page.request.get('/api/state').then((response) => response.json())
  expect(
    stable.items.find(
      (item: { title: string }) => item.title === 'Автозаполнение реквизитов в онбординге',
    )?.lane,
  ).toBe('doing')
})

test('роли недели показаны в фильтре, перетаскивание исполнителя назначает его на задачу', async ({ page }) => {
  const board = createSeed()
  board.sprints[0].roles = { m1: 'maker', m2: 'scout', m3: 'geek', m4: 'dreamer', m5: 'strategist' }
  await page.request.post('/__test/reset', { data: board })
  await page.reload()
  const filters = await showAssigneeFilters(page)
  for (const role of ['Творец', 'Разведчик', 'Гик', 'Фантазер', 'Стратег']) {
    await expect(filters.getByRole('img', { name: role, exact: true })).toBeVisible()
  }
  await expect(page.getByRole('button', { name: 'Роли', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Перемешать роли…' })).toHaveCount(0)
  const source = filters.getByRole('button', { name: 'Фильтр по исполнителю: Лиля' })
  const card = page.locator('.task-card').filter({ hasText: 'Автозаполнение реквизитов' })
  await source.dragTo(card)
  await expect(card.locator('.owner-chip')).toHaveAccessibleName('Сменить исполнителя: Лиля')
  await expect(card.locator('.owner-chip')).toHaveText('')
  await expect(source).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(async () => {
    const saved = await page.request.get('/api/state').then(response => response.json())
    return saved.items.find((item: { title: string }) => item.title.includes('Автозаполнение')).assigneeId
  }).toBe('m1')

  await openBoardSection(page, 'Задачи')
  await expect(page.getByRole('banner').getByRole('button', { name: 'Исполнители' })).toHaveCount(0)
  await showAssigneeFilters(page)
  await expect(source).toHaveAttribute('draggable', 'true')
})

test('своя роль и её иконка сохраняются и следуют за ролью между неделями', async ({ page }) => {
  const manage = async (member: string) => {
    await openBoardSection(page, 'Команда')
    await page.getByRole('button', { name: `Настроить роль: ${member}` }).click()
    return page.getByRole('dialog', { name: 'Роль на неделю' })
  }
  await page.getByRole('button', { name: 'Следующая неделя' }).click()
  let editor = await manage('Даша')
  await editor.getByRole('combobox').click()
  await editor.getByRole('option', { name: 'Своя роль…' }).click()
  await editor.getByRole('textbox').fill('Редактор')
  await editor.getByRole('radio', { name: 'Компас' }).check()
  await editor.getByRole('button', { name: 'Сохранить' }).click()
  await expect.poll(async () => {
    const saved = await page.request.get('/api/state').then(response => response.json())
    return saved.roleSettings?.find((role: { name: string }) => role.name === 'Редактор')?.icon
  }).toBe('compass')
  await page.reload()
  await openBoardSection(page, 'Спринт')
  await page.getByRole('button', { name: 'Предыдущая неделя' }).click()
  await showAssigneeFilters(page)
  const filter = (name: string) => page.getByRole('button', { name: `Фильтр по исполнителю: ${name}` })
  await expect(filter('Даша')).toBeVisible()
  await expect(filter('Даша').locator('.week-role-icon')).toHaveCount(0)
  editor = await manage('Лиля')
  await editor.getByRole('combobox').click()
  await editor.getByRole('option', { name: 'Редактор', exact: true }).click()
  await editor.getByRole('radio', { name: 'Флаг', exact: true }).check()
  await editor.getByRole('button', { name: 'Сохранить' }).click()
  await openBoardSection(page, 'Спринт')
  await showAssigneeFilters(page)
  await expect(filter('Лиля')).toHaveAccessibleDescription('Редактор')
  await expect(filter('Лиля').locator('[data-role-icon="flag"]')).toBeVisible()
  await page.getByRole('button', { name: 'Следующая неделя' }).click()
  await showAssigneeFilters(page)
  await expect(filter('Даша')).toHaveAccessibleDescription('Редактор')
  await expect(filter('Даша').locator('[data-role-icon="flag"]')).toBeVisible()
  await expect(filter('Лиля').locator('.week-role-icon')).toHaveCount(0)
  await expectNoPageOverflow(page)
})

test('реакция из каталога добавляется на карточку перетаскиванием', async ({ page }) => {
  const trigger = page.getByRole('button', { name: 'Реакции', exact: true })
  const source = page
    .getByRole('group', { name: 'Все реакции' })
    .getByRole('button', { name: 'звезда', exact: true })
  const card = page.locator('.task-card').filter({ hasText: 'Автозаполнение реквизитов' })

  await expect(source).toBeHidden()
  await trigger.click()
  await expect(source).toHaveAttribute('draggable', 'true')
  await source.dragTo(card)
  await expect(card.getByLabel(/звезда, реакций:/)).toBeVisible()

  await page.waitForTimeout(400)
  await page.reload()
  const savedCard = page.locator('.task-card').filter({ hasText: 'Автозаполнение реквизитов' })
  await expect(savedCard.getByLabel(/звезда, реакций:/)).toBeVisible()
})

test('страница задачи позволяет изменить оценку и вернуться по Escape', async ({ page }) => {
  const title = 'Подсказки в форме, если банк не находится'
  await openBoardSection(page, 'Задачи')
  if (page.viewportSize()!.width < 768) await page.getByRole('button', { name: 'Список', exact: true }).click()
  await page.getByRole('button', { name: title, exact: true }).click()
  const dialog = page.getByRole('main', { name: `Задача: ${title}` })
  await selectTaskSection(page, 'Свойства')
  const score = dialog.getByRole('region', { name: 'Критерии оценки', exact: true })
  const criterion = score.getByRole('slider', { name: 'Охват', exact: true })
  await expect(criterion).toBeVisible()
  await criterion.fill('2')
  await expect(score.locator(`output[for="${await criterion.getAttribute('id')}"]`)).toHaveText('2')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()

  await page.getByRole('button', { name: new RegExp(`Открыть оценку задачи «${title}»`) }).click()
  const compact = page.getByRole('group', { name: 'Критерии приоритета' }).getByRole('slider', { name: 'Охват' })
  await expect(compact).toBeFocused()
  await expect(compact).toHaveValue('2')
})

test('связанные задачи доступны в правой колонке списком с клавиатуры', async ({ page }) => {
  const state = createSeed()
  const parent = state.items.find(item => item.lane === 'todo')!
  const linked = state.items.filter(item => item !== parent)
  linked[0].title = 'Смета'
  linked[1].title = 'Сверить длинное название связанной задачи с итоговым вариантом для команды'
  const part = linked[3]
  const peers = linked.filter(item => item !== linked[1] && item !== part)
  parent.relatedIds = peers.map(task => task.id)
  for (const peer of peers) peer.relatedIds = [parent.id]
  part.parentId = parent.id

  await page.goto('about:blank')
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBeTruthy()
  await page.goto('/#/sprint')
  await page.getByRole('button', { name: parent.title, exact: true }).click()
  const drawer = page.getByRole('main', { name: `Задача: ${parent.title}` })
  await selectTaskSection(page, 'Свойства')
  const properties = drawer.getByRole('complementary', { name: 'Свойства задачи' })
  const list = properties.getByRole('list', { name: 'Список связей' })
  const cards = list.getByRole('listitem')
  const add = properties.getByRole('button', { name: 'Добавить связь' })
  await add.press('Enter')
  const picker = drawer.getByRole('listbox', { name: 'Выбрать связанную задачу' })
  await picker.getByRole('option', { name: linked[1].title, exact: true }).click()
  await expect(picker).toBeHidden()
  await expect(add).toBeFocused()
  await expect(cards).toHaveCount(linked.length)
  const boxes = await cards.evaluateAll(items => items.map(item => item.getBoundingClientRect().toJSON()))
  for (let i = 1; i < boxes.length; i++) {
    expect(boxes[i].x).toBeCloseTo(boxes[0].x, 0)
    expect(boxes[i].y).toBeGreaterThanOrEqual(boxes[i - 1].bottom)
  }
  for (const card of await cards.all()) {
    await page.keyboard.press('ArrowDown')
    await expect(card.getByRole('button').first()).toBeFocused()
  }
  await expectNoPageOverflow(page)
  await list.getByRole('button', { name: part.title, exact: true }).press('Enter')
  const childDrawer = page.getByRole('main', { name: `Задача: ${part.title}` })
  await childDrawer.getByRole('button', { name: `Часть задачи «${parent.title}»` }).click()
  await selectTaskSection(page, 'Задача')
  await expect(drawer.getByRole('textbox', { name: 'Название задачи' })).toHaveValue(parent.title)
})

test('поле комментария сохраняет фокус при фоновом обновлении доски', async ({ page }) => {
  await page
    .getByRole('button', { name: 'Автозаполнение реквизитов в онбординге', exact: true })
    .click()
  const dialog = page.getByRole('main', { name: /Задача:/ })
  await selectTaskSection(page, 'Комментарии')
  const comment = dialog.getByPlaceholder('Написать комментарий…')

  await comment.fill('Первая часть')
  await expect(comment).toBeFocused()

  const remote = await page.request.get('/api/state').then((response) => response.json())
  remote.sprints = remote.sprints.map((sprint: { goal: string }) => ({
    ...sprint,
    goal: sprint.goal,
  }))
  const saved = await page.request.put('/api/state', { data: remote, headers: { 'X-Funban-Base-Updated-At': String(remote.updatedAt) } })
  expect(saved.ok()).toBeTruthy()

  await page.waitForTimeout(4_500)
  await expect(comment).toBeFocused()
  await expect(comment).toHaveValue('Первая часть')
  await comment.pressSequentially(' и вторая', { delay: 35 })
  await expect(comment).toHaveValue('Первая часть и вторая')

  await dialog.getByRole('button', { name: 'Отправить', exact: true }).click()
  await expect(dialog.getByText('Первая часть и вторая', { exact: true })).toBeVisible()
  await expect(comment).toBeFocused()
  await expect(comment).toHaveValue('')

  await page.waitForTimeout(400)
  const persisted = await page.request.get('/api/state').then((response) => response.json())
  expect(
    persisted.comments.some(
      (entry: { text: string }) => entry.text === 'Первая часть и вторая',
    ),
  ).toBeTruthy()
})

test('идея быстро добавляется во входящие', async ({ page }) => {
  await useQuickTaskCreation(page)
  await page.reload()
  await openBoardSection(page, 'Задачи')
  await page.getByRole('button', { name: 'Добавить задачу в «Входящие»' }).click()
  await page.getByLabel('Название задачи', { exact: true }).fill('Проверить новый сценарий')
  await expect(page.getByRole('combobox', { name: 'Кто добавляет на разбор' })).toHaveCount(0)
  if (page.viewportSize()!.width < 768) {
    await taskSubmit(page).click()
    await returnAfterMobileCreation(page)
  } else await page.getByLabel('Название задачи', { exact: true }).press('Enter')
  const ideaRow = page.locator('#matrix-column-inbox .matrix-card').filter({ hasText: 'Проверить новый сценарий' })
  await expect(ideaRow.getByRole('button', { name: 'Проверить новый сценарий', exact: true })).toBeVisible()
  await expect(ideaRow.getByLabel('Автор задачи: Лиля')).toHaveCount(0)
  await page.waitForTimeout(400)

  const saved = await page.request.get('/api/state').then((response) => response.json())
  const idea = saved.items.find(
    (item: { title: string }) => item.title === 'Проверить новый сценарий',
  )
  expect(idea.authorId).toBe('portal:preview-lily')
})

test('личность берётся из портала, ручного выбора на доске и в команде нет', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('weekboard-me', 'm2'))
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Кто вы в команде?' })).toHaveCount(0)
  await openBoardSection(page, 'Команда')
  await expect(page.getByRole('button', { name: /Это я|Это вы/ })).toHaveCount(0)
  await expect(page.locator('.team-list > li')).toHaveCount(5)
  const board = await page.request.get('/api/state').then(r => r.json())
  expect(board.currentMemberId).toBe('portal:preview-lily')
})

test('истёкшая сессия закрывает интерфейс и предлагает общий вход', async ({ page }) => {
  await page.request.post('/__test/portal', { data: { session: null } })
  await expect(page.getByRole('heading', { name: 'Войдите в портал' })).toBeVisible({ timeout: 10000 })
  await expect(page.getByRole('link', { name: 'Войти через портал' })).toHaveAttribute('href', /future-db\.ru\/login\?next=%2Fopen%2Ffunban/)
  consoleErrors.set(page, (consoleErrors.get(page) || []).filter(message => !message.includes('401 (Unauthorized)')))
})

test('задача от агента помечена на карточке и на странице задачи', async ({ page }) => {
  const state = await page.request.get('/api/state').then((response) => response.json())
  const item = state.items.find(
    (candidate: { title: string }) => candidate.title === 'Автозаполнение реквизитов в онбординге',
  )
  item.createdVia = 'agent'
  const saved = await page.request.put('/api/state', { data: state, headers: { 'X-Funban-Base-Updated-At': String(state.updatedAt) } })
  expect(saved.ok()).toBeTruthy()

  await page.reload()
  const card = page.locator('.task-card').filter({ hasText: item.title })
  const badge = card.getByRole('img', { name: 'Задача создана через AI-агента' })
  await expect(badge).toBeVisible()
  await expect(card.locator('.task-number + .agent-badge')).toHaveCount(1)
  await expect(badge.locator('svg')).toBeVisible()
  await expect(badge).toHaveText('')

  await card.getByRole('button', { name: item.title, exact: true }).click()
  const dialog = page.getByRole('main', { name: `Задача: ${item.title}` })
  await expect(dialog.getByRole('img', { name: 'Задача создана через AI-агента' })).toBeVisible()
  await expect(dialog.locator('.task-number + .agent-badge')).toHaveCount(1)

  const regularCard = page.locator('.task-card').filter({ hasText: 'Проверка шагов онбординга' })
  await expect(regularCard.getByLabel('Задача создана через AI-агента')).toHaveCount(0)
})

async function clickInsideRosterText(page: Page, field: Locator, offset: number) {
  await field.scrollIntoViewIfNeeded()
  const geometry = () => field.evaluate(element => {
    const member = element.closest('.roster-person')!
    return {
      field: element.getBoundingClientRect().toJSON(),
      photo: member.querySelector('.roster-portrait')!.getBoundingClientRect().toJSON(),
      role: member.querySelector('.roster-role')!.getBoundingClientRect().toJSON(),
      font: getComputedStyle(element).font,
      padding: getComputedStyle(element).padding,
    }
  })
  const before = await geometry()
  const point = await field.evaluate((element, index) => {
    const range = document.createRange()
    range.setStart(element.previousElementSibling!.firstChild!, index)
    range.collapse(true)
    const rect = range.getBoundingClientRect()
    return { x: rect.x, y: rect.y + rect.height / 2 }
  }, offset)
  await page.mouse.click(point.x, point.y)
  await expect(field).toBeFocused()
  expect(await field.evaluate(e => (e as HTMLTextAreaElement).selectionStart)).toBe(offset)
  expect(await geometry()).toEqual(before)
  await expect(field).toHaveCSS('outline-style', 'none')
  await expect(field).toHaveCSS('text-decoration-line', 'none')
}

test('имя и фото редактируются в карточке, отменяются и переживают перезагрузку', async ({ page }) => {
  await openBoardSection(page, 'Команда')
  const name = page.getByRole('textbox', { name: 'Изменить имя: Лиля', exact: true })
  await clickInsideRosterText(page, name, 2)
  await name.fill('Черновик')
  await name.press('Escape')
  await expect(name).toHaveValue('Лиля')
  await name.fill(' ')
  await name.press('Enter')
  await expect(name).toHaveValue('Лиля')
  await name.fill('Лилия')
  await name.press('Tab')
  await expect(page.getByRole('textbox', { name: 'Изменить имя: Лилия' })).toHaveValue('Лилия')

  const photo = page.getByRole('button', { name: 'Изменить фото: Лилия' })
  const select = page.waitForEvent('filechooser')
  await photo.click()
  await (await select).setFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('broken') })
  await expect(page.getByRole('region', { name: 'Уведомления' }).getByRole('alert')).toHaveText('Не удалось открыть изображение. Выберите другое фото.')
  const file = page.getByLabel('Файл фото: Лилия')
  await file.setInputFiles('public/avatars/m3.png')
  await expect(photo.locator('img')).toHaveAttribute('src', /^data:image\/png/)
  await page.getByRole('button', { name: 'Отменить выбор фото' }).click()
  await expect(photo.locator('img')).toHaveAttribute('src', /m1.png/)
  await expect(photo).toBeFocused()
  await file.setInputFiles('public/avatars/m2.png')
  await page.getByRole('button', { name: 'Сохранить фото' }).click()
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).members[0]).toMatchObject({
    id: 'm1', name: 'Лилия', avatar: expect.stringMatching(/^data:image\/png/),
  })
  await page.reload()
  await openBoardSection(page, 'Команда')
  await expect(page.getByRole('textbox', { name: 'Изменить имя: Лилия' })).toBeVisible()
  await expect(photo.locator('img')).toHaveAttribute('src', /^data:image\/png/)

  // A background update while the caret is in an untouched name must survive blur.
  const currentName = page.getByRole('textbox', { name: 'Изменить имя: Лилия' })
  await currentName.focus()
  const board = await (await page.request.get('/api/state')).json()
  board.members[0].name = 'Лиана'
  const updated = await page.request.put('/api/state', { data: board,
    headers: { 'X-Funban-Base-Updated-At': String(board.updatedAt) },
  })
  expect(updated.ok()).toBeTruthy()
  const remoteName = page.getByRole('textbox', { name: 'Изменить имя: Лиана' })
  await expect(remoteName).toHaveValue('Лиана', { timeout: 9000 })
  await expect(remoteName).toBeFocused()
  await remoteName.press('Tab')
  await expect(remoteName).toHaveValue('Лиана')
})

test('роль занимает одну строку, сохранённое описание не отображается в команде', async ({ page }) => {
  const state = createSeed()
  const role = {
    id: 'editor', name: 'Координатор междисциплинарных исследований', icon: 'flag',
    hint: 'Сверяет примеры.\nПроверяет подписи.',
  } as const
  state.roleSettings = [role]
  state.sprints[0].roles = { m1: 'editor', m2: 'geek' }
  state.sprints[1].roles = { m2: 'editor' }
  await page.request.post('/__test/reset', { data: state })
  await page.reload()
  await openBoardSection(page, 'Команда')
  const roster = page.getByRole('list', { name: 'Участники и роли на выбранную неделю' })
  const roleButton = roster.getByRole('button', { name: 'Настроить роль: Лиля' })
  await expect(roleButton).toHaveAccessibleDescription(role.name)
  await expect(roleButton.getByText(role.name)).toHaveCSS('white-space', 'nowrap')
  await expect(roleButton.getByText(role.name)).toHaveCSS('text-overflow', 'ellipsis')
  await expect(roster.getByRole('textbox', { name: /Изменить описание роли/ })).toHaveCount(0)
  await expect(roster).not.toContainText('Проверяет подписи.')
  await roleButton.click()
  await page.getByRole('radio', { name: 'Компас' }).check()
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).roleSettings[0]).toMatchObject({
    icon: 'compass', hint: role.hint,
  })
  await page.reload()
  await openBoardSection(page, 'Спринт')
  await page.getByRole('button', { name: 'Следующая неделя' }).click()
  await openBoardSection(page, 'Команда')
  await expect(roster.getByRole('button', { name: 'Настроить роль: Ваня' })).toHaveAccessibleDescription(role.name)
  await expect(roster).not.toContainText('Проверяет подписи.')
})

test('перемешивание ролей доступно в команде и сохраняется только после подтверждения', async ({ page }) => {
  const shuffle = page.getByRole('button', { name: 'Перемешать роли…', exact: true })
  await expect(shuffle).toHaveCount(0)
  await openBoardSection(page, 'Команда')
  await expect(page.getByText('Выбрать себя')).toHaveCount(0)
  await expect(page.getByText('Роль недели', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Следующая неделя' })).toHaveCount(0)

  await shuffle.click()
  const confirmation = page.getByRole('alertdialog', { name: 'Перемешать роли?' })
  await expect(confirmation).toBeVisible()
  const cancelLabel = page.viewportSize()!.width < 768 ? 'Отмена' : 'Оставить как есть'
  await confirmation.getByRole('button', { name: cancelLabel, exact: true }).click()
  await expect(confirmation).toBeHidden()

  const saved = await page.request.get('/api/state').then((response) => response.json()) as ReturnType<typeof createSeed>
  expect(saved.sprints.some((sprint: { roles?: Record<string, string> }) => sprint.roles)).toBeFalsy()

  await shuffle.click()
  await confirmation.getByRole('button', { name: 'Перемешать', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Изменить фото: Лиля' }).locator('img')).toBeVisible()
  const assignedRole = page.getByRole('button', { name: 'Настроить роль: Лиля' })
  await expect(assignedRole).toBeVisible()
  await expect(assignedRole).toHaveAccessibleDescription(/Творец|Фантазер|Гик|Стратег|Разведчик/)

  await expect.poll(async () => {
    const updated = await (await page.request.get('/api/state')).json() as ReturnType<typeof createSeed>
    return Object.keys(updated.sprints.find(sprint => sprint.id === saved.sprints[0].id)?.roles ?? {}).length
  }).toBe(saved.members.length)
})

test('карточка участника сохраняется в сетке с фото и новой ролью', async ({ page }) => {
  await openBoardSection(page, 'Команда')
  await page.getByRole('button', { name: 'Добавить карточку' }).click()
  const modal = page.getByRole('dialog', { name: 'Новая карточка' })
  await modal.getByLabel('Имя').fill('Нина')
  await modal.getByRole('combobox', { name: 'Роль' }).click()
  await page.getByRole('option', { name: 'Своя роль…' }).click()
  await modal.getByLabel('Название роли').fill('Редактор')
  await modal.getByLabel('Обязанности').fill('Проверяет подписи.')
  await modal.getByLabel('Фото').setInputFiles('public/avatars/m3.png')
  await modal.getByRole('button', { name: 'Добавить', exact: true }).click()
  const added = page.getByRole('button', { name: 'Изменить фото: Нина' })
  await expect(added).toBeFocused()
  await expect.poll(async () => {
    const saved = await (await page.request.get('/api/state')).json() as ReturnType<typeof createSeed>
    const member = saved.members.find(entry => entry.name === 'Нина')
    return {
      photo: member?.avatar.startsWith('data:image/png'),
      role: saved.roleSettings?.find(role => member && role.id === saved.sprints[0].roles?.[member.id])?.name,
    }
  }).toEqual({ photo: true, role: 'Редактор' })

  await page.reload()
  await expect(added).toBeVisible()
  await expect(page.getByRole('button', { name: 'Настроить роль: Нина' })).toHaveAccessibleDescription('Редактор')
})

test('карточки команды идут по две в ряд, положение роли и добавления зависит от ширины', async ({ page }) => {
  await openBoardSection(page, 'Команда')
  const cards = page.getByRole('list', { name: 'Участники и роли на выбранную неделю' }).getByRole('listitem')
  await expect(cards).toHaveCount(5)
  const [first, second, third, fourth, fifth] = await cards.locator('.roster-portrait').evaluateAll(elements =>
    elements.map(element => element.getBoundingClientRect().toJSON()))
  expect(second.y).toBe(first.y)
  expect(second.x).toBeGreaterThan(first.x)
  expect(third.x).toBe(first.x)
  expect(fourth.x).toBe(second.x)
  expect(third.y).toBeGreaterThan(second.y)
  expect(fifth.y).toBeGreaterThan(fourth.y)
  const add = page.getByRole('button', { name: 'Добавить карточку' })
  await expect(add).toBeVisible()
  const addBox = (await add.boundingBox())!
  const portrait = first
  const role = (await cards.first().getByRole('button', { name: 'Настроить роль: Лиля' }).boundingBox())!
  const mobileNav = page.getByRole('navigation', { name: 'Мобильная навигация' })
  if (await mobileNav.isVisible()) {
    expect(role.y).toBeGreaterThanOrEqual(portrait.y + portrait.height)
    expect(role.height).toBeGreaterThanOrEqual(44)
    await expect(add).toHaveText('')
    const navBox = (await mobileNav.boundingBox())!
    expect(addBox.y).toBe(navBox.y)
    expect(addBox.x).toBeGreaterThan(navBox.x + navBox.width)
    expect(addBox.width).toBe(navBox.height)
    expect(addBox.height).toBe(navBox.height)
  } else {
    expect(role.y).toBeGreaterThanOrEqual(portrait.y)
    expect(role.y + role.height).toBeLessThanOrEqual(portrait.y + portrait.height)
    await expect(add).toHaveText('Добавить')
    expect(addBox.y + addBox.height).toBeLessThan(first.y)
  }
  await expectNoPageOverflow(page)
})

test('поиск в шапке находит задачи по названию и описанию', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: 'Поиск по задачам' })
  await search.fill('менеджер копирует')
  await page.locator('.search-results').getByRole('button', { name: /Автозаполнение реквизитов в онбординге/ }).click()
  await expect(page.getByRole('main', { name: 'Задача: Автозаполнение реквизитов в онбординге' })).toBeVisible()
})

test('поиск сохраняет раскладку шапки и возвращает к прежнему фильтру доски', async ({ page }) => {
  await showAssigneeFilters(page)
  const assignee = page.getByRole('button', { name: 'Фильтр по исполнителю: Даша' })
  const mobile = page.viewportSize()!.width < 768
  const people = page.locator('.mobile-dock').getByRole('button', { name: 'Исполнители', exact: true })
  await assignee.click()
  const input = page.getByRole('searchbox', { name: 'Поиск по задачам' })
  const controls = [page.getByRole('group', { name: 'Выбор недели' }), page.getByRole('button', { name: 'Реакции', exact: true }), page.locator('.board-header-search')]
  await page.evaluate(() => document.fonts.ready)
  const positions = () => Promise.all(controls.map(control => control.boundingBox()))
  const before = await positions()
  await input.click()
  await expect(input).toBeFocused()
  expect(await positions()).toEqual(before)
  const header = (await page.locator('.context-bar').boundingBox())!
  const field = (await input.boundingBox())!
  expect(field.y).toBeGreaterThanOrEqual(header.y)
  expect(field.y + field.height).toBeLessThanOrEqual(header.y + header.height)
  await input.fill('   ')
  await expect(mobile ? people : assignee).toBeVisible()
  await input.fill('несуществующая задача')
  await expect(page.getByRole('main').getByRole('status')).toContainText('Ничего не найдено')
  expect(await positions()).toEqual(before)
  await expectNoPageOverflow(page)
  await input.fill('менеджер копирует')
  const first = page.locator('.search-results button').first()
  await input.press('ArrowDown')
  await expect(first).toBeFocused()
  await first.press('ArrowUp')
  await expect(input).toBeFocused()
  await input.press('Enter')
  await expect(page.getByRole('main', { name: /Задача:/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(first).toBeFocused()
  await expect(input).toHaveValue('менеджер копирует')
  await page.getByRole('button', { name: 'Очистить запрос' }).click()
  await expect(input).toBeFocused()
  if (mobile) await expect(people).toHaveAccessibleDescription('Даша')
  else await expect(assignee).toHaveAttribute('aria-pressed', 'true')
  await input.press('Escape')
  await expect(input).toBeVisible()
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('')
  await input.click()
  await showAssigneeFilters(page)
  await assignee.click()
  await expect(input).toBeVisible()
})

test('поиск показывает архив, находит по номеру и раскрывает следующие совпадения', async ({ page }) => {
  const state = createSeed()
  const archived = Array.from({ length: 32 }, (_, index) => ({
    ...state.items[0], id: `archived-${index}`, lane: 'archive' as const,
    title: `Отчёт за неделю ${index}`, archivedAt: Date.now(), number: 100 + index,
  }))
  state.items.push(...archived)
  await page.goto('about:blank')
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBeTruthy()
  const mobile = page.viewportSize()!.width < 768
  await page.goto(mobile ? '/#/archive' : '/')
  const dockSearch = page.locator('.mobile-dock').getByRole('button', { name: 'Поиск задач', exact: true })
  if (mobile) {
    await expect(page.getByRole('banner').getByRole('button', { name: 'Поиск задач', exact: true })).toHaveCount(0)
    await dockSearch.click()
    await expect(page.getByRole('searchbox')).toBeFocused()
    await expect(dockSearch).toHaveAttribute('aria-expanded', 'true')
  }
  const input = page.getByRole('searchbox')
  await input.fill('отчет за неделю')
  const results = page.locator('.search-results button')
  await expect(results).toHaveCount(30)
  await page.getByRole('button', { name: 'Показать ещё' }).click()
  await expect(results).toHaveCount(32)
  await expect(results.nth(30)).toBeFocused()
  await results.nth(30).press('Enter')
  await expect(page.getByRole('main', { name: /Задача:/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(results.nth(30)).toBeFocused()
  await input.fill('#114')
  await expect(results).toHaveCount(1)
  await expect(results).toContainText('Отчёт за неделю 14')
  await expect(results).toContainText('#114 · Архив')
  if (mobile) {
    await input.press('Escape')
    await expect(input).toBeHidden()
    await expect(dockSearch).toBeFocused()
    await expect(page.getByRole('heading', { name: 'Архив', exact: true })).toBeVisible()
  }
})

test('независимые изменения двух пользователей сохраняются при конфликте версий', async ({ page }) => {
  await page.getByRole('button', { name: 'Автозаполнение реквизитов в онбординге', exact: true }).click()
  const dialog = page.getByRole('main', { name: /Задача:/ })
  await page.route('**/api/state?since=*', (route) => route.fulfill({ status: 304 }))
  const remote = await page.request.get('/api/state').then((response) => response.json())
  const other = remote.items.find((item: { title: string }) => item.title === 'Проверка шагов онбординга на стейдже')
  other.body = 'Изменение второго пользователя'
  const external = await page.request.put('/api/state', {
    data: remote, headers: { 'X-Funban-Base-Updated-At': String(remote.updatedAt) },
  })
  expect(external.ok()).toBeTruthy()
  // Unblock the explicit reload used to resolve a conflict, while suppressing polling above.
  await page.route('**/api/state?since=-1', (route) => route.continue())
  await dialog.getByRole('textbox', { name: 'Описание задачи' }).fill('Моя независимая правка')
  await expect.poll(async () => {
    const saved = await page.request.get('/api/state').then((response) => response.json())
    return [
      saved.items.find((item: { title: string }) => item.title === 'Автозаполнение реквизитов в онбординге')?.body,
      saved.items.find((item: { title: string }) => item.title === 'Проверка шагов онбординга на стейдже')?.body,
    ]
  }).toEqual(['Моя независимая правка', 'Изменение второго пользователя'])
})

test('последний быстрый перенос побеждает задержанный первый запрос', async ({ page }) => {
  await page.request.post('/__test/control', { data: { delayNextMove: 1500 } })
  await page.getByRole('button', { name: 'Автозаполнение реквизитов в онбординге', exact: true }).click()
  const dialog = page.getByRole('main', { name: /Задача:/ })
  await selectTaskSection(page, 'Свойства')
  await dialog.getByRole('combobox', { name: 'Статус', exact: true }).click()
  await dialog.getByRole('option', { name: 'В работе', exact: true }).click()
  await dialog.getByRole('combobox', { name: 'Статус', exact: true }).click()
  await dialog.getByRole('option', { name: 'Готово', exact: true }).click()
  await expect.poll(async () => {
    const log = await page.request.get('/__test/control').then((response) => response.json())
    return log.events.filter((event: { method: string; route: string }) => event.method === 'POST' && event.route.endsWith('/move')).length
  }).toBe(2)
  const saved = await page.request.get('/api/state').then((response) => response.json())
  expect(saved.items.find((item: { title: string }) => item.title === 'Автозаполнение реквизитов в онбординге')?.lane).toBe('done')
  await expect(dialog.getByRole('combobox', { name: 'Статус', exact: true })).toContainText('Готово')
})

test('удаление родителя очищает всех потомков, комментарии и связи', async ({ page }) => {
  const board = createSeed()
  const template = board.items[0]
  const descendants = [
    ...Array.from({ length: 7 }, (_, index) => ({ ...structuredClone(template), id: `delete-child-${index}`, parentId: 'delete-root' })),
    { ...structuredClone(template), id: 'delete-grandchild', parentId: 'delete-child-0' },
  ]
  const root = { ...structuredClone(template), id: 'delete-root', title: 'Родитель для удаления' }
  board.items.push(root, ...descendants)
  board.items[0].relatedIds.push('delete-grandchild')
  board.comments.push({ id: 'delete-comment', itemId: 'delete-grandchild', authorId: 'm1', text: 'Комментарий внука', createdAt: Date.now() })
  // Reset restarts the backend. Unload the old page before stopping it so
  // in-flight images/polling do not create unrelated 502 console errors.
  await page.goto('about:blank')
  expect((await page.request.post('/__test/reset', { data: board })).ok()).toBeTruthy()
  const mobile = page.viewportSize()!.width < 768
  const search = page.getByRole('searchbox', { name: 'Поиск по задачам' })
  const inbox = page.getByRole('complementary', { name: 'Сводка по колонкам' })
    .getByRole('button', { name: 'Входящие', exact: true })
  await page.goto(mobile ? '/#/backlog' : '/')
  if (mobile) await inbox.click()
  await search.fill(root.title)
  const result = mobile ? page.getByRole('button', { name: root.title, exact: true })
    : page.getByRole('button', { name: /Родитель для удаления #\d+ · Входящие/ })
  await result.click()
  const dialog = page.getByRole('main', { name: `Задача: ${root.title}` })
  const remove = dialog.getByRole('button', { name: 'Удалить задачу', exact: true })
  const confirmation = page.getByRole('alertdialog', { name: 'Удалить задачу?' })
  await selectTaskSection(page, 'Комментарии')
  await dialog.getByRole('textbox', { name: 'Написать комментарий' }).click()
  await expect(dialog.getByRole('textbox', { name: 'Написать комментарий' })).toBeFocused()
  await selectTaskSection(page, 'Свойства')
  await remove.press('Enter')
  await expect(confirmation).toBeVisible()
  await confirmation.getByRole('button', { name: 'Отмена' }).click()
  await expect(remove).toBeFocused()
  await remove.press('Enter')
  await confirmation.getByRole('button', { name: 'Удалить', exact: true }).click()
  await expect.poll(async () => {
    const saved = await page.request.get('/api/state').then((response) => response.json())
    return {
      tasks: saved.items.filter((item: { id: string }) => item.id.startsWith('delete-')).length,
      comments: saved.comments.filter((comment: { id: string }) => comment.id === 'delete-comment').length,
      links: saved.items.flatMap((item: { relatedIds: string[] }) => item.relatedIds).filter((id: string) => id.startsWith('delete-')).length,
    }
  }).toEqual({ tasks: 0, comments: 0, links: 0 })
  await page.reload()
  if (mobile) await inbox.click()
  await search.fill(root.title)
  const empty = mobile ? page.locator('#matrix-column-inbox .column-empty') : page.getByText('Ничего не найдено. Попробуйте другие слова.')
  await expect(empty).toBeVisible()
})
