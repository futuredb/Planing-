import { expect, test } from '@playwright/test'
import { createSeed } from '../src/seed'
import type { AppState } from '../src/types'
import { useQuickTaskCreation } from './open-settings'
import { selectTaskSection } from './task-sections'

test.skip(({ isMobile }) => isMobile, 'Компактная форма для широкого экрана')
test.beforeEach(async ({ page }) => { await useQuickTaskCreation(page) })

test('длинные названия в свойствах сокращаются, кнопки быстрого создания остаются доступны', async ({ page }) => {
  const state = createSeed()
  const name = 'Александр Константинопольский-Воскресенский'
  const columnTitle = 'Что исследовать дальше и проверить перед следующим планированием задач команды'
  state.members = state.members.map(member => member.id === 'm2' ? { ...member, name } : member)
  state.matrixStages = state.matrixStages?.map(column => column.id === 'research-next' ? { ...column, title: columnTitle } : column)
  expect((await page.request.post('/__test/reset', { data: state })).ok()).toBe(true)
  await page.goto('/#/backlog')
  await page.locator('#matrix-column-inbox .matrix-add-task').click()
  const dialog = page.getByRole('dialog', { name: 'Новая задача' })
  const column = dialog.getByRole('combobox', { name: 'Колонка' })
  const assignee = dialog.getByRole('button', { name: 'Исполнитель', exact: true })
  const priority = dialog.getByRole('button', { name: 'Приоритет не задан' })
  const repeat = dialog.getByRole('switch', { name: 'Создать ещё' })
  const submit = dialog.getByRole('button', { name: 'Добавить', exact: true })
  await page.evaluate(() => document.fonts.ready)

  await assignee.click()
  await dialog.getByRole('group', { name: 'Выбор исполнителя' }).getByRole('button', { name }).click()
  const assigneeWidth = (await assignee.boundingBox())!.width
  await column.click()
  await dialog.getByRole('option', { name: columnTitle, exact: true }).click()

  await expect(column).toHaveAttribute('title', columnTitle)
  await expect(priority).toHaveText('—')
  for (const label of [column.locator('.select-value'), assignee.getByText(name)]) {
    expect(await label.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)
    await expect(label).toHaveCSS('text-overflow', 'ellipsis')
  }
  expect((await assignee.boundingBox())!.width).toBeCloseTo(assigneeWidth, 0)
  const midY = async (control: typeof column) => {
    const box = (await control.boundingBox())!
    return box.y + box.height / 2
  }
  expect(await midY(column)).toBeCloseTo(await midY(priority), 0)
  expect(await midY(column)).toBeCloseTo(await midY(assignee), 0)
  expect(await midY(assignee)).toBeCloseTo(await midY(submit), 0)
  expect(await midY(repeat)).toBeCloseTo(await midY(submit), 0)
  await expect(submit).toBeInViewport({ ratio: 1 })
})

test('пустые блоки не создают задачу, а форматирование ссылки не отправляет черновик', async ({ page }) => {
  await page.request.post('/__test/reset', { data: createSeed() })
  await page.goto('/#/backlog')
  await page.locator('#matrix-column-inbox .matrix-add-task').click()
  const dialog = page.getByRole('dialog', { name: 'Новая задача' })
  const title = dialog.getByRole('textbox', { name: 'Название задачи' })
  const editor = dialog.getByRole('textbox', { name: 'Описание задачи' })
  const submit = dialog.getByRole('button', { name: 'Добавить', exact: true })
  await title.fill(' \u200b ')
  await editor.pressSequentially('/список')
  await editor.press('Enter')
  await expect(editor.locator('ul')).toBeVisible()
  await expect(submit).toBeDisabled()
  await editor.press('ControlOrMeta+a')
  await editor.press('Backspace')
  await editor.fill('Текст ссылки')
  await editor.getByText('Текст ссылки', { exact: true }).dblclick()
  await dialog.getByRole('button', { name: 'Ссылка', exact: true }).click()
  const address = dialog.getByRole('textbox', { name: 'Адрес ссылки' })
  await address.fill('https://example.test/task')
  await address.press('ControlOrMeta+Enter')
  await expect(dialog).toBeVisible()
  await expect(editor.getByRole('link', { name: 'Текст ссылки' })).toHaveAttribute('href', 'https://example.test/task')
  await submit.click()
  await expect(dialog).toBeHidden()
  await expect.poll(async () => {
    const board: AppState = await page.request.get('/api/state').then(response => response.json())
    return board.items.find(item => item.body.includes('https://example.test/task'))?.title
  }).toBe('Без названия')
})

test('слишком большие вложения оставляют черновик в форме', async ({ page }) => {
  await page.request.post('/__test/reset', { data: createSeed() })
  await page.addInitScript(() => {
    const read = FileReader.prototype.readAsDataURL
    FileReader.prototype.readAsDataURL = function(file) {
      if (file instanceof File && file.name.startsWith('large-')) {
        Object.defineProperty(this, 'result', { value: 'data:text/plain;base64,' + 'A'.repeat(17 * 1024 * 1024) })
        queueMicrotask(() => this.dispatchEvent(new ProgressEvent('load')))
        return
      }
      read.call(this, file)
    }
  })
  await page.goto('/#/backlog')
  await page.locator('#matrix-column-inbox .matrix-add-task').click()
  const dialog = page.getByRole('dialog', { name: 'Новая задача' })
  const title = dialog.getByRole('textbox', { name: 'Название задачи' })
  const submit = dialog.getByRole('button', { name: 'Добавить', exact: true })
  await title.fill('Черновик с большими файлами')
  await expect(dialog.getByRole('textbox', { name: 'Описание задачи' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const before = await Promise.all([dialog.boundingBox(), title.boundingBox(), submit.boundingBox()])
  const picker = dialog.getByLabel('Прикрепить файлы')
  await picker.evaluate(element => {
    const files = new DataTransfer()
    files.items.add(new File([new Uint8Array(24 * 1024 * 1024)], 'oversize.txt', { type: 'text/plain' }))
    const input = element as HTMLInputElement
    input.files = files.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  const notifications = dialog.getByRole('region', { name: 'Уведомления' })
  await expect(notifications.getByRole('alert')).toContainText('Файлы слишком большие')
  expect(await Promise.all([dialog.boundingBox(), title.boundingBox(), submit.boundingBox()])).toEqual(before)
  await notifications.getByRole('button', { name: 'Скрыть сообщение' }).click()
  await expect(dialog).toBeVisible()
  await expect(notifications.getByRole('alert')).toHaveCount(0)
  await picker.setInputFiles(['large-one.txt', 'large-two.txt'].map(name => ({
    name, mimeType: 'text/plain', buffer: Buffer.from('large fixture'),
  })))
  await expect(dialog.getByRole('button', { name: 'Убрать файл large-two.txt' })).toBeVisible()
  await submit.click()
  await expect(notifications.getByRole('alert')).toContainText('Задача не помещается')
  await expect(title).toHaveValue('Черновик с большими файлами')
  await dialog.getByRole('button', { name: 'Убрать файл large-one.txt' }).click()
  await dialog.getByRole('button', { name: 'Убрать файл large-two.txt' }).click()
  await submit.click()
  await expect(dialog).toBeHidden()
  await expect.poll(async () => {
    const board: AppState = await page.request.get('/api/state').then(response => response.json())
    return board.items.filter(item => item.title === 'Черновик с большими файлами').map(item => item.attachments.length)
  }).toEqual([0])
})

test('отказ загрузки редактора оставляет возможность сохранить обычное описание', async ({ page }) => {
  await page.request.post('/__test/reset', { data: createSeed() })
  await page.route(/\/assets\/TaskDescription-.*\.js$/, route => route.abort())
  await page.goto('/#/backlog')
  await page.locator('#matrix-column-inbox .matrix-add-task').click()
  const dialog = page.getByRole('dialog', { name: 'Новая задача' })
  await expect(dialog.getByText(/Форматирование недоступно/)).toBeVisible()
  await dialog.getByRole('textbox', { name: 'Название задачи' }).fill('Обычное описание')
  await dialog.getByRole('textbox', { name: 'Описание задачи' }).fill('Первая строка\nВторая строка')
  await dialog.getByRole('button', { name: 'Добавить', exact: true }).click()
  await expect.poll(async () => {
    const board: AppState = await page.request.get('/api/state').then(response => response.json())
    return board.items.find(item => item.title === 'Обычное описание')?.body
  }).toBe('Первая строка\nВторая строка')
})

test('плюс в «Не разобрано» создаёт задачу с одним файлом, когда входящие удалены', async ({ page }) => {
  const board = createSeed()
  board.inboxColumnMigrated = true
  board.matrixStages = board.matrixStages!.filter(stage => stage.id !== 'inbox').reverse()
  await page.request.post('/__test/reset', { data: board })
  await page.goto('/#/backlog')
  await page.getByRole('button', { name: 'Добавить задачу в «Не разобрано»' }).click()
  const dialog = page.getByRole('dialog', { name: 'Новая задача' })
  await expect(dialog.getByRole('combobox', { name: 'Колонка' })).toContainText('Не разобрано')
  await dialog.getByLabel('Прикрепить файлы').setInputFiles({
    name: 'Только файл.txt', mimeType: 'text/plain', buffer: Buffer.from('данные'),
  })
  await dialog.getByRole('button', { name: 'Добавить', exact: true }).click()
  await expect(page.locator('#matrix-column-unassigned').getByRole('button', { name: 'Только файл.txt', exact: true })).toBeVisible()
  await expect.poll(async () => {
    const stored: AppState = await page.request.get('/api/state').then(response => response.json())
    return stored.items.find(item => item.title === 'Только файл.txt')?.lane
  }).toBe('backlog')
})

test('компактная форма переносит черновик на отдельную страницу без создания карточки', async ({ page }) => {
  const board = createSeed()
  await page.request.post('/__test/reset', { data: board })
  await page.goto('/#/backlog')
  await page.locator('#matrix-column-inbox .matrix-add-task').click()
  const quick = page.getByRole('dialog', { name: 'Новая задача' })
  await expect(quick).toHaveCSS('--modal-width', '748px')
  const title = 'Онбординг с примером'
  await quick.getByRole('textbox', { name: 'Название задачи' }).fill(title)
  await quick.getByRole('combobox', { name: 'Колонка' }).click()
  await quick.getByRole('option', { name: 'Берём следующим' }).click()
  await quick.getByRole('button', { name: 'Исполнитель', exact: true }).click()
  await quick.getByRole('button', { name: 'Ваня', exact: true }).click()
  await quick.getByRole('button', { name: 'Приоритет' }).click()
  const criterion = board.criteria[0]
  const priority = quick.getByRole('slider', { name: criterion.name })
  await priority.press('End')
  await priority.press('Escape')
  await quick.getByLabel('Прикрепить файлы').setInputFiles({
    name: 'бриф.txt', mimeType: 'text/plain', buffer: Buffer.from('Описание'),
  })
  await expect(quick.getByRole('button', { name: 'Убрать файл бриф.txt' })).toBeVisible()
  const editor = quick.getByRole('textbox', { name: 'Описание задачи' })
  await editor.fill('Пример интерфейса')
  await editor.press('End')
  await editor.press('Enter')
  const chooser = page.waitForEvent('filechooser')
  await quick.getByRole('button', { name: 'Вставить изображение с устройства' }).click()
  await (await chooser).setFiles('public/avatars/m3.png')
  await expect(editor.getByRole('img', { name: 'm3.png' })).toBeVisible()

  const openPage = quick.getByRole('button', { name: 'Открыть на отдельной странице' })
  await openPage.click()
  const detailed = page.getByRole('main', { name: 'Новая задача' })
  await expect(page).toHaveURL(/\/new-task$/)
  await expect(quick).toHaveCount(0)
  await expect(page.locator('.backlog-page')).toHaveCount(0)
  await expect(detailed.getByRole('textbox', { name: 'Название задачи' })).toHaveValue(title)
  await expect(detailed.getByRole('combobox', { name: 'Колонка' })).toContainText('Берём следующим')
  await expect(detailed.getByRole('combobox', { name: 'Исполнитель', exact: true })).toContainText('Ваня')
  await expect(detailed.getByRole('img', { name: 'm3.png' })).toBeVisible()
  await expect(detailed.getByRole('button', { name: 'Удалить файл бриф.txt' })).toBeVisible()
  const sidebar = detailed.getByRole('complementary', { name: 'Свойства задачи' })
  const fields = await sidebar.locator('.task-property-fields .field-label').allTextContents()
  await expect(sidebar.getByRole('slider', { name: criterion.name })).toHaveValue(String(criterion.max))
  const linkedTask = board.items.find(item => item.lane !== 'archive')!
  await sidebar.getByRole('button', { name: 'Добавить связь' }).click()
  await sidebar.getByRole('option', { name: linkedTask.title, exact: true }).click()
  await expect(sidebar.getByRole('list', { name: 'Список связей' })).toContainText(linkedTask.title)
  await detailed.getByRole('button', { name: 'бриф.txt', exact: true }).click()
  const preview = page.getByRole('dialog', { name: 'бриф.txt' })
  await expect(preview.getByRole('link')).toHaveAttribute('download', 'бриф.txt')
  await preview.getByRole('button', { name: 'Закрыть превью' }).click()
  const readBoard = async (): Promise<AppState> => page.request.get('/api/state').then(response => response.json())
  expect((await readBoard()).items).toHaveLength(board.items.length)
  await detailed.getByRole('button', { name: 'Markdown' }).click()
  const markdown = detailed.getByRole('textbox', { name: 'Исходный Markdown' })
  const source = await markdown.inputValue()
  expect(source).toMatch(/^# Онбординг с примером\n\n/)
  const updatedTitle = 'Онбординг с обновлённым примером'
  const body = source.slice(source.indexOf('\n\n') + 2)
  await markdown.fill(`# ${updatedTitle}\n\n**Сверить макет**\n\n${body}`)
  await expect(detailed.getByRole('textbox', { name: 'Название задачи' })).toHaveValue(updatedTitle)
  await detailed.getByRole('button', { name: 'Назад', exact: true }).click()
  await expect(quick).toBeVisible()
  await expect(quick.getByRole('textbox', { name: 'Название задачи' })).toHaveValue(updatedTitle)
  await expect(editor.locator('strong')).toHaveText('Сверить макет')

  await openPage.click()
  await detailed.getByRole('button', { name: 'Добавить', exact: true }).click()
  const task = page.getByRole('main', { name: 'Задача: ' + updatedTitle })
  await expect(task.getByRole('textbox', { name: 'Название задачи' })).toHaveValue(updatedTitle)
  await selectTaskSection(page, 'Свойства')
  const savedSidebar = task.getByRole('complementary', { name: 'Свойства задачи' })
  await expect(savedSidebar.locator('.task-property-fields .field-label')).toHaveText(fields)
  await expect(savedSidebar.getByRole('button', { name: linkedTask.title, exact: true })).toBeVisible()
  await expect.poll(async () => {
    const { items } = await readBoard()
    const created = items.filter(item => item.title === updatedTitle)
    const peer = items.find(item => item.id === linkedTask.id)
    return created.map(item => [
      item.assigneeId, item.matrixBucket, item.scores[criterion.id], item.attachments.map(file => file.name),
      item.relatedIds, peer?.relatedIds.includes(item.id),
    ])
  }).toEqual([['m2', 'take-next', criterion.max, ['бриф.txt', 'm3.png'], [linkedTask.id], true]])
  await task.getByRole('button', { name: 'Назад', exact: true }).click()
  await expect(page).not.toHaveURL(/\/new-task$/)
  await expect(quick).toHaveCount(0)
})

test('быстрое создание сохраняет свойства и файлы, для следующей задачи оставляет колонку и исполнителя', async ({ page }) => {
  const board = createSeed()
  await page.request.post('/__test/reset', { data: board })
  await page.goto('/#/backlog')
  await page.locator('#matrix-column-inbox .matrix-add-task').click()
  const dialog = page.getByRole('dialog', { name: 'Новая задача' })
  const title = dialog.getByRole('textbox', { name: 'Название задачи' })
  const description = dialog.getByRole('textbox', { name: 'Описание задачи' })
  const submit = dialog.getByRole('button', { name: 'Добавить', exact: true })
  const stage = dialog.getByRole('combobox', { name: 'Колонка' })
  const assignee = dialog.getByRole('button', { name: 'Исполнитель', exact: true })
  await title.fill('Проверить выгрузку за неделю')
  await description.fill('Сверить строки')
  await expect(dialog.getByRole('button', { name: 'Открыть на отдельной странице' })).toBeVisible()
  await stage.click()
  await dialog.getByRole('option', { name: 'Берём следующим' }).click()
  await assignee.click()
  await assignee.press('Escape')
  await expect(dialog).toBeVisible()
  await expect(assignee).toBeFocused()
  await assignee.press('Space')
  const people = dialog.getByRole('group', { name: 'Выбор исполнителя' })
  await expect(people.getByRole('button', { name: 'хз кто' })).toHaveAttribute('aria-pressed', 'true')
  const face = await people.getByRole('button', { name: 'Ваня' }).locator('.face').boundingBox()
  expect(face?.width).toBe(22)
  expect(face?.height).toBe(22)
  await people.getByRole('button', { name: 'Ваня' }).click()
  const bounds = await dialog.boundingBox()
  const priorityTrigger = dialog.getByRole('button', { name: 'Приоритет' })
  await priorityTrigger.hover()
  const hoverFill = await priorityTrigger.evaluate(el => getComputedStyle(el).backgroundColor)
  await priorityTrigger.click()
  const priorityMenu = dialog.getByRole('group', { name: 'Критерии приоритета' })
  await expect(priorityMenu).toBeVisible()
  expect(await dialog.boundingBox()).toEqual(bounds)
  const criterion = board.criteria[0]
  const slider = priorityMenu.getByRole('slider', { name: criterion.name })
  await slider.hover()
  await expect(priorityTrigger).toHaveCSS('background-color', hoverFill)
  const scoreColumns = () => priorityMenu.locator('.score-control').evaluateAll(rows => rows.map(row =>
    ['.score-slider', 'output', '.score-reading > span'].map(selector => {
      const { x, width } = row.querySelector(selector)!.getBoundingClientRect()
      return { x, width }
    })))
  const initialColumns = await scoreColumns()
  for (const columns of initialColumns) expect(columns).toEqual(initialColumns[0])
  for (let step = 0; step < 3; step++) await slider.press('ArrowRight')
  const tenPointSlider = priorityMenu.getByRole('slider', { name: 'Вера' })
  await tenPointSlider.press('End')
  await expect(slider).toHaveValue('1.5')
  await expect(tenPointSlider).toHaveValue('10')
  expect(await scoreColumns()).toEqual(initialColumns)
  await tenPointSlider.press('Home')
  await slider.press('End')
  await slider.press('Escape')
  await expect(priorityMenu).toBeHidden()
  const files = dialog.getByLabel('Прикрепить файлы')
  await files.setInputFiles([
    { name: 'brief.txt', mimeType: 'text/plain', buffer: Buffer.from('brief') },
    { name: 'extra.txt', mimeType: 'text/plain', buffer: Buffer.from('extra') },
  ])
  await dialog.getByRole('button', { name: 'Убрать файл extra.txt' }).click()
  await dialog.getByRole('switch', { name: 'Создать ещё' }).click()
  await submit.click()
  await expect(title).toBeFocused()
  await expect(title).toHaveValue('')
  await expect(description).toBeEmpty()
  await expect(dialog.getByRole('list', { name: 'Вложения' })).toHaveCount(0)
  await expect(submit).toBeDisabled()
  await expect(stage).toContainText('Берём следующим')
  await expect(assignee).toContainText('Ваня')
  await expect.poll(async () => {
    const saved: AppState = await (await page.request.get('/api/state')).json()
    const task = saved.items.find(item => item.title === 'Проверить выгрузку за неделю')
    return task && [task.body, task.assigneeId, task.matrixBucket, task.scores, task.attachments.map(f => f.name)]
  }).toEqual(['Сверить строки', 'm2', 'take-next', { [criterion.id]: criterion.max }, ['brief.txt']])
  await expect(dialog.getByRole('region', { name: 'Уведомления' }).getByRole('status')).toHaveText('Добавлено: Проверить выгрузку за неделю')

  await dialog.getByRole('switch', { name: 'Создать ещё' }).click()
  await title.fill('Вторая выгрузка')
  await description.press('Control+Enter')
  await expect(dialog).toHaveCount(0)
  await expect.poll(async () => {
    const saved: AppState = await (await page.request.get('/api/state')).json()
    const task = saved.items.find(item => item.title === 'Вторая выгрузка')
    return task && [saved.items.length, task.assigneeId, task.matrixBucket, task.scores, task.attachments]
  }).toEqual([board.items.length + 2, 'm2', 'take-next', {}, []])
})

test('двойной клик редактирует текстовый блок, а пустая строка принимает изображение с устройства', async ({ page }) => {
  const board = createSeed()
  await page.request.post('/__test/reset', { data: board })
  await page.addInitScript(() => {
    const read = FileReader.prototype.readAsDataURL
    FileReader.prototype.readAsDataURL = function(file) {
      if (file instanceof File && file.name === 'm3.png') {
        window.addEventListener('read-task-image', () => read.call(this, file), { once: true })
      } else {
        read.call(this, file)
      }
    }
  })
  await page.goto('/#/backlog')
  await page.locator('#matrix-column-inbox .matrix-add-task').click()
  const dialog = page.getByRole('dialog', { name: 'Новая задача' })
  const editor = dialog.getByRole('textbox', { name: 'Описание задачи' })
  const title = 'Задача с иллюстрацией'
  await dialog.getByRole('textbox', { name: 'Название задачи' }).fill(title)
  await editor.fill('Первый абзац')
  await editor.press('End')
  await editor.press('Enter')
  await page.keyboard.insertText('Второй абзац')
  await editor.getByText('Первый абзац', { exact: true }).dblclick()
  const format = dialog.getByRole('group', { name: 'Форматирование текста' })
  await expect(format).toBeVisible()
  await expect.poll(() => format.evaluate(menu => {
    const selection = window.getSelection()
    if (!selection?.rangeCount || selection.isCollapsed) return null
    const text = selection.getRangeAt(0).getBoundingClientRect()
    const popup = menu.getBoundingClientRect()
    return {
      horizontal: Math.abs(popup.left - text.left),
      vertical: Math.max(text.top - popup.bottom, popup.top - text.bottom),
    }
  })).toEqual({ horizontal: expect.closeTo(0, -1), vertical: expect.closeTo(8, -1) })
  const bold = format.getByRole('button', { name: 'Жирный' })
  const italic = format.getByRole('button', { name: 'Курсив' })
  await bold.click()
  await italic.click()
  await expect(bold).toHaveAttribute('aria-pressed', 'true')
  await expect(italic).toHaveAttribute('aria-pressed', 'true')
  const combined = editor.locator(':is(strong em, em strong)')
  await expect(combined).toHaveText('Первый абзац')
  await expect(combined).toHaveCSS('font-style', 'italic')
  await expect(combined).toHaveCSS('font-synthesis-style', 'auto')

  await combined.evaluate(block => {
    const root = block.closest<HTMLElement>('[contenteditable]')
    root?.focus()
    window.getSelection()?.collapse(block.firstChild, block.textContent!.length)
  })
  await editor.press('Enter')
  const imageButton = dialog.getByRole('button', { name: 'Вставить изображение с устройства' })
  await expect(imageButton).toBeVisible()
  const invalidChooser = page.waitForEvent('filechooser')
  await imageButton.click()
  await (await invalidChooser).setFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not an image') })
  await expect(dialog.getByRole('alert')).toContainText('Не удалось вставить файл')
  await expect(editor.getByRole('img')).toHaveCount(0)
  const chooser = page.waitForEvent('filechooser')
  await imageButton.click()
  await (await chooser).setFiles('public/avatars/m3.png')
  const submit = dialog.getByRole('button', { name: 'Добавить', exact: true })
  await expect(submit).toBeDisabled()
  await page.evaluate(() => window.dispatchEvent(new Event('read-task-image')))
  await expect(editor.locator('p').nth(1).getByRole('img', { name: 'm3.png' })).toBeVisible()
  await expect(editor.locator('p').last()).toHaveText('Второй абзац')
  await submit.click()
  await expect(dialog).toBeHidden()

  const readTask = async () => {
    const saved: AppState = await (await page.request.get('/api/state')).json()
    return saved.items.find(item => item.title === title)
  }
  await expect.poll(async () => (await readTask())?.attachments.map(file => file.name)).toEqual(['m3.png'])
  const task = (await readTask())!
  expect(task.body).toBe(`***Первый абзац***\n\n![m3.png](${task.attachments[0].dataUrl})\n\nВторой абзац`)
  await page.goto(`/#/backlog/${board.sprints[0].id}/task/${task.id}`)
  const savedDescription = page.getByRole('region', { name: 'Описание', exact: true })
  await expect(savedDescription.getByRole('img', { name: 'm3.png' })).toBeVisible()
  await expect(savedDescription.locator(':is(strong em, em strong)')).toHaveText('Первый абзац')
})
