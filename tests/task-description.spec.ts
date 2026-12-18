import { expect, test, type Page } from '@playwright/test'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { createSeed } from '../src/seed'
import type { AppState } from '../src/types'

async function openTask(page: Page, body: string) {
  const board = createSeed()
  const task = board.items.find(item => item.lane === 'todo')!
  task.body = body
  expect((await page.request.post('/__test/reset', { data: board })).ok()).toBe(true)
  await page.goto(`/#/sprint/${task.sprintId}/task/${task.id}`)
  const description = page.getByRole('region', { name: 'Описание', exact: true })
  const editor = description.getByRole('textbox', { name: 'Описание задачи', exact: true })
  await expect(editor).toBeVisible()
  const saved = async () => {
    const state: AppState = await page.request.get('/api/state').then(response => response.json())
    return state.items.find(item => item.id === task.id)!
  }
  return { description, editor, saved }
}

test('просмотр старого Markdown со списком не меняет сохранённое описание', async ({ page }) => {
  const legacy = '## Старое описание\n\n- Пункт старого списка'
  const writes: string[] = []
  page.on('request', request => {
    if (request.method() === 'PUT' && new URL(request.url()).pathname === '/api/state') writes.push(request.url())
  })
  await page.clock.install()
  const { editor, saved } = await openTask(page, legacy)
  await expect(editor.getByRole('heading', { name: 'Старое описание' })).toBeVisible()
  await expect(editor.getByRole('listitem')).toHaveText('Пункт старого списка')
  await editor.focus()
  await page.clock.runFor(1000)
  expect(writes).toEqual([])
  expect((await saved()).body).toBe(legacy)
})

test('старое описание и форматирование из MCP открываются и сохраняются в одном редакторе', async ({ page, baseURL }) => {
  const legacy = 'Первая строка старой задачи\nВторая строка старой задачи'
  const { editor, saved } = await openTask(page, legacy)
  await expect(editor.locator('p')).toHaveText(/Первая строка старой задачи\s*Вторая строка старой задачи/)
  await expect(editor.locator('p br')).toHaveCount(1)
  const oldTask = await saved()
  expect(oldTask.body).toBe(legacy)

  const client = new Client({ name: 'funban-editor-test', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', baseURL), {
    requestInit: { headers: { Authorization: 'Bearer e2e-only-token' } },
  }))
  try {
    const updated = await client.callTool({ name: 'update_task', arguments: {
      requestId: 'legacy-editor-test', taskId: oldTask.id,
      description: legacy + '\n\n## Макет\n\n***Жирный курсив***\n\n![Экран](attachment:screen)\n\n- [ ] Сверить текст',
      inlineImages: [{
        key: 'screen', name: 'Экран.png', mime: 'image/png',
        base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAen63NgAAAAASUVORK5CYII=',
      }],
    } })
    expect(updated.isError).toBeFalsy()

    await page.reload()
    await expect(editor.getByRole('heading', { name: 'Макет' })).toBeVisible()
    await expect(editor.locator(':is(strong em, em strong)')).toHaveText('Жирный курсив')
    const image = editor.getByRole('img', { name: 'Экран' })
    await expect.poll(() => image.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    await expect(editor.locator('p').first().locator('br')).toHaveCount(1)
    await editor.getByRole('checkbox', { name: 'Сверить текст' }).check()
    await expect.poll(async () => (await saved()).body).toContain('- [x] Сверить текст')
    const read = await client.callTool({ name: 'search_tasks', arguments: { query: oldTask.id } })
    const result = JSON.parse((read.content as { type: 'text'; text: string }[])[0].text)
    expect(result[0].description).toBe((await saved()).body)
    expect(result[0].attachments[0].name).toBe('Экран.png')
  } finally {
    await client.close()
  }
})

test('оформленный Markdown, исходник и чек-лист сохраняются в описании', async ({ page }) => {
  const { description, editor, saved } = await openTask(page, [
    '## Запуск', '', 'Проверить **форму** и [макет](https://example.test/plan).', '',
    '- [ ] Проверить мобильную версию', '', '| Статус | Команда |', '| --- | --- |', '| Готово | Продукт |', '',
    '![Логотип Funban](/funban-logo.png)', '',
    '<img src="javascript:ignored" onerror="window.taskDescriptionInjected = true">',
  ].join('\n'))
  await expect(editor.getByRole('heading', { name: 'Запуск' })).toBeVisible()
  await expect(editor.locator('strong')).toHaveText('форму')
  await expect(editor.getByRole('link', { name: 'макет' })).toHaveAttribute('href', 'https://example.test/plan')
  await expect(editor.getByRole('cell', { name: 'Продукт' })).toBeVisible()
  await expect(editor.getByRole('img', { name: 'Логотип Funban' })).toBeVisible()
  await expect(editor.locator('img[src^="javascript:"]')).toHaveCount(0)
  const checkbox = editor.getByRole('checkbox')
  await checkbox.check()
  await expect.poll(async () => (await saved()).body).toContain('- [x] Проверить мобильную версию')
  await description.getByRole('button', { name: 'Markdown' }).click()
  const source = description.getByRole('textbox', { name: 'Исходный Markdown' })
  await expect(source).toHaveValue('# ' + (await saved()).title + '\n\n' + (await saved()).body)
  const updatedBody = '# Готово\n\nТекст в первой строке\nТекст во второй строке'
  await source.fill('# Итоги запуска\n\n' + updatedBody)
  const title = page.getByRole('textbox', { name: 'Название задачи' })
  await expect(title).toHaveValue('Итоги запуска')
  await description.getByRole('button', { name: 'Markdown' }).click()
  await expect(editor.getByRole('heading', { name: 'Готово' })).toBeVisible()
  await expect(editor.locator('p br')).toHaveCount(1)
  await expect.poll(saved).toMatchObject({ title: 'Итоги запуска', body: updatedBody })
  await page.reload()
  await expect(title).toHaveValue('Итоги запуска')
  await expect(editor.getByRole('heading', { name: 'Готово' })).toBeVisible()
})

test('разделитель из меню можно перетащить в конец описания', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  // Exercise the first mount after Suspense has shown its loading state.
  await page.route('**/TaskDescription-*.js', async route => {
    await page.getByText('Загружаем описание…', { exact: true }).waitFor()
    await route.continue()
  }, { times: 1 })
  const { description, editor, saved } = await openTask(page, 'Сначала\n\nПотом')
  await expect(description.getByRole('button', { name: /Переместить блок/ })).toHaveCount(2)
  await editor.locator('p').first().click()
  await editor.locator('p').first().evaluate(paragraph => {
    window.getSelection()!.collapse(paragraph.firstChild, paragraph.textContent!.length)
  })
  await description.getByRole('button', { name: 'Вставить блок' }).click()
  await page.getByRole('button', { name: 'Разделитель' }).click()
  await expect(editor.locator(':scope > :not(.ProseMirror-trailingBreak)').nth(1)).toHaveJSProperty('tagName', 'HR')

  const handle = description.getByRole('button', { name: 'Переместить блок 2' })
  const rule = editor.locator('hr')
  const target = editor.getByText('Потом', { exact: true })
  await expect(description.getByRole('button', { name: /Переместить блок/ })).toHaveCount(3)
  await rule.scrollIntoViewIfNeeded()
  const grip = (await handle.boundingBox())!
  const paragraph = (await target.boundingBox())!
  const originalRule = (await rule.boundingBox())!
  await expect(handle).toHaveCSS('opacity', '0')
  await rule.hover()
  await expect(handle).toHaveCSS('opacity', '1')
  await expect(handle).toHaveCSS('color', await editor.evaluate(node => getComputedStyle(node).color))
  await expect(description.getByRole('button', { name: 'Переместить блок 1' })).toHaveCSS('opacity', '0')
  const x = grip.x + grip.width / 2
  await page.mouse.move(x, grip.y + grip.height / 2)
  await page.mouse.down()
  await page.mouse.move(x, paragraph.y + paragraph.height - 2, { steps: 6 })
  const draggedRule = description.locator('.description-sort-row[data-description-lifted] hr')
  const shiftingParagraph = description.locator('.description-sort-layer p').filter({ hasText: 'Потом' })
  await expect(draggedRule).toBeVisible()
  await expect(handle).toHaveCSS('opacity', '1')
  await expect.poll(async () => (await draggedRule.boundingBox())!.y).toBeGreaterThan(originalRule.y)
  await expect.poll(async () => (await shiftingParagraph.boundingBox())!.y).toBeLessThan(paragraph.y - 5)
  await expect(editor.locator('hr + p')).toHaveText('Потом')
  await page.mouse.up()

  await expect(editor.locator('hr')).toHaveCount(1)
  await expect(editor.locator('p + hr')).toHaveCount(1)
  expect(await editor.locator('hr').evaluate(node => node.previousElementSibling?.textContent)).toBe('Потом')
  await expect.poll(async () => (await saved()).body).toMatch(/^Сначала\n\nПотом\n\n---/)
  await page.reload()
  await expect(editor.locator('p + hr')).toHaveCount(1)
})

test('корзина удаляет выделенный блок и поддерживает отмену', async ({ page }) => {
  const { editor, saved } = await openTask(page, 'Сначала\n\n---\n\nПотом')
  const remove = page.getByRole('button', { name: 'Удалить блок' })
  const divider = editor.getByRole('separator')
  await divider.dblclick()
  await expect(divider).toHaveClass(/ProseMirror-selectednode/)
  await expect(remove).toBeVisible()
  await expect.poll(async () => (await remove.boundingBox())!.y).toBeGreaterThan((await divider.boundingBox())!.y)
  await remove.click()
  await expect(divider).toHaveCount(0)
  await expect.poll(async () => (await saved()).body).toBe('Сначала\n\nПотом')
  await editor.press('ControlOrMeta+z')
  await expect(divider).toBeVisible()

  await editor.getByText('Потом', { exact: true }).dblclick()
  await expect(remove).toBeVisible()
  await remove.click()
  await expect(editor.getByText('Сначала', { exact: true })).toBeVisible()
  await expect(divider).toBeVisible()
  await expect(editor.getByText('Потом', { exact: true })).toHaveCount(0)
})

test('исходник растёт по содержимому и позволяет менять порядок блоков', async ({ page }) => {
  const blocks = ['## Заголовок', '---', 'Текст с _курсивом_\nна двух строках']
  const { description, editor, saved } = await openTask(page, blocks.join('\n\n'))
  await description.getByRole('button', { name: 'Markdown' }).click()
  const source = description.getByRole('textbox', { name: 'Исходный Markdown' })
  const layout = await source.evaluate(node => ({
    background: getComputedStyle(node).backgroundColor,
    resize: getComputedStyle(node).resize,
    matchesProse: ['font-family', 'font-size', 'line-height', 'color'].every(property =>
      getComputedStyle(node).getPropertyValue(property)
      === getComputedStyle(node.closest('.description-writing')!.querySelector('.ProseMirror')!).getPropertyValue(property)),
    scrollHeight: node.scrollHeight,
    height: node.clientHeight,
  }))
  expect(layout).toEqual({ background: 'rgba(0, 0, 0, 0)', resize: 'none', matchesProse: true, scrollHeight: layout.height, height: layout.height })
  const title = '# ' + (await saved()).title
  await expect(source).toHaveValue([title, ...blocks].join('\n\n'))

  const handles = description.getByRole('button', { name: /Переместить блок/ })
  const grip = (await handles.nth(1).boundingBox())!
  const first = (await handles.first().boundingBox())!
  const x = grip.x + grip.width / 2
  await page.mouse.move(x, grip.y + grip.height / 2)
  await page.mouse.down()
  await page.mouse.move(x, first.y + 2, { steps: 6 })
  await expect(description.locator('.description-sort-row[data-description-lifted]')).toHaveText('---')
  await expect(description.locator('.description-sort-layer [data-description-title]')).toHaveText(title)
  await page.mouse.up()
  await expect(source).toHaveValue([title, blocks[1], blocks[0], blocks[2]].join('\n\n'))
  await handles.nth(1).press('ArrowDown')
  const reordered = [blocks[1], blocks[2], blocks[0]].join('\n\n')
  await expect(source).toHaveValue(title + '\n\n' + reordered)
  await expect(handles.last()).toBeFocused()
  await expect.poll(async () => (await saved()).body).toBe(reordered)
  await description.getByRole('button', { name: 'Markdown' }).click()
  await expect(editor.locator('hr + p + h2')).toHaveText('Заголовок')
})

test('вставка Markdown из буфера принимает текст и файл в обоих режимах', async ({ page }) => {
  const { description, editor, saved } = await openTask(page, '')
  const originalTitle = (await saved()).title
  await editor.focus()
  await editor.evaluate(element => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', '## Из буфера\n\n- [ ] Проверить')
    clipboardData.setData('text/html', '<pre>## Из буфера\n\n- [ ] Проверить</pre>')
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  await expect(editor.getByRole('heading', { name: 'Из буфера' })).toBeVisible()
  await expect(editor.getByRole('checkbox', { name: 'Проверить' })).toBeVisible()

  await editor.press('ControlOrMeta+a')
  await editor.evaluate(element => {
    const clipboardData = new DataTransfer()
    clipboardData.items.add(new File(['# Из файла\r\n\r\n**Текст**'], 'план.MD', { type: 'application/octet-stream' }))
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  await expect(editor.getByRole('heading', { name: 'Из файла' })).toBeVisible()
  await expect(editor.getByRole('heading', { name: 'Из буфера' })).toHaveCount(0)
  await expect(editor.locator('strong')).toHaveText('Текст')

  await description.getByRole('button', { name: 'Markdown' }).click()
  const source = description.getByRole('textbox', { name: 'Исходный Markdown' })
  await source.press('ControlOrMeta+a')
  await source.evaluate(element => {
    const clipboardData = new DataTransfer()
    clipboardData.items.add(new File(['## Статус\n\n- [x] Готово'], 'статус.markdown', { type: 'text/markdown' }))
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  await expect(source).toHaveValue('## Статус\n\n- [x] Готово')
  await expect.poll(saved).toMatchObject({ title: originalTitle, body: '## Статус\n\n- [x] Готово' })
  expect((await saved()).attachments).toEqual([])
  await description.getByRole('button', { name: 'Markdown' }).click()
  await expect(editor.getByRole('checkbox', { name: 'Готово' })).toBeChecked()
})

test('команда через слеш и форматирование выделения работают в тексте', async ({ page }) => {
  const { editor, saved } = await openTask(page, '')
  await editor.pressSequentially('/h2')
  const popup = page.getByRole('group', { name: 'Блоки описания' })
  await expect(popup.getByRole('button', { name: 'Заголовок 2' })).toBeVisible()
  await editor.press('Enter')
  await page.keyboard.insertText('К запуску')
  const heading = editor.getByRole('heading', { name: 'К запуску' })
  await expect(heading).toBeVisible()
  await editor.press('Enter')
  await page.keyboard.insertText('План')
  for (const _ of 'План') await editor.press('Shift+ArrowLeft')
  const formatting = page.getByRole('group', { name: 'Форматирование текста' })
  await formatting.getByRole('button', { name: 'Жирный' }).click()
  await expect(editor.locator('strong')).toHaveText('План')
  await editor.press('ControlOrMeta+k')
  await page.getByLabel('Адрес ссылки').fill('https://example.test/plan')
  await page.getByRole('button', { name: 'Применить' }).click()
  await expect(editor.getByRole('link', { name: 'План' })).toHaveAttribute('href', 'https://example.test/plan')
  await expect.poll(async () => (await saved()).body).toContain('## К запуску')
  await editor.press('ArrowRight')
  await editor.press('Enter')
  await editor.pressSequentially('/')
  await expect(popup).toBeVisible()
  await editor.press('Escape')
  await expect(popup).toBeHidden()
  await expect(editor).toBeVisible()
})

test('картинка из буфера сохраняется в заданном месте вместе с вложением', async ({ page }) => {
  const { editor, saved } = await openTask(page, 'Сначала\n\nПотом')
  await editor.locator('p').first().click()
  await editor.locator('p').first().evaluate(paragraph => {
    const selection = window.getSelection()!
    selection.collapse(paragraph.firstChild, paragraph.textContent!.length)
  })
  await editor.evaluate(element => {
    const transfer = new DataTransfer()
    const base64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAen63NgAAAAASUVORK5CYII='
    transfer.items.add(new File([Uint8Array.from(atob(base64), char => char.charCodeAt(0))], 'Скрин [1].png', { type: 'image/png' }))
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
  })
  await expect(editor.locator('p').first().getByRole('img', { name: 'Скрин [1].png' })).toBeVisible()
  await expect.poll(async () => (await saved()).attachments.length).toBe(1)
  const item = await saved()
  const file = item.attachments[0]
  expect(item.body).toContain(`Сначала![Скрин \\[1\\].png](${file.dataUrl})\n\nПотом`)
  await page.reload()
  const image = editor.locator('p').first().getByRole('img', { name: 'Скрин [1].png' })
  await expect(image).toHaveAttribute('src', file.dataUrl)
  await expect.poll(() => image.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  await expect(editor.locator('p').last()).toHaveText('Потом')
})

test('меню вставляет файл в текст и сохраняет правки, сделанные во время чтения', async ({ page }) => {
  const { description, editor, saved } = await openTask(page, 'Слева и справа')
  await page.evaluate(() => {
    const read = FileReader.prototype.readAsDataURL
    FileReader.prototype.readAsDataURL = function (file) {
      window.addEventListener('finish-description-upload', () => read.call(this, file), { once: true })
    }
  })
  await editor.click()
  for (const _ of 'Слева и справа') await editor.press('ArrowLeft')
  for (const _ of 'Слева') await editor.press('ArrowRight')
  await description.getByRole('button', { name: 'Вставить блок' }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Картинка или файл' }).click()
  await (await chooser).setFiles({ name: 'файл.txt', mimeType: 'text/plain', buffer: Buffer.from('тест') })
  await expect(page.getByRole('region', { name: 'Уведомления' }).getByRole('status')).toHaveText('Вставляем файл…')
  await editor.click()
  for (const _ of 'Слева и справа') await editor.press('ArrowLeft')
  await page.keyboard.insertText('Текст. ')
  await page.evaluate(() => window.dispatchEvent(new Event('finish-description-upload')))
  const file = editor.getByRole('link', { name: 'файл.txt' })
  await expect(file).toBeVisible()
  const surroundingText = await file.evaluate(anchor => [
    anchor.previousSibling?.textContent?.trim(), anchor.nextSibling?.textContent?.trim(),
  ])
  expect(surroundingText).toEqual(['Текст. Слева', 'и справа'])
  await expect.poll(async () => (await saved()).attachments.length).toBe(1)
  await file.click()
  await expect(page.getByRole('dialog', { name: 'файл.txt' }).getByRole('link')).toHaveAttribute('download', 'файл.txt')
})
