import { expect, test } from '@playwright/test'
import { createSeed } from '../src/seed'
import type { AppState } from '../src/types'

test('чтение файла сохраняет параллельные изменения списка вложений', async ({ page }) => {
  const board = createSeed()
  const task = board.items.find(item => item.lane === 'todo')!
  task.attachments = [{ id: 'original', name: 'original.txt', mime: 'text/plain', dataUrl: 'data:text/plain;base64,QQ==' }]
  expect((await page.request.post('/__test/reset', { data: board })).ok()).toBeTruthy()

  await page.addInitScript(() => {
    const read = FileReader.prototype.readAsDataURL
    FileReader.prototype.readAsDataURL = function (file) {
      if (file instanceof File && file.name === 'delayed.txt') {
        window.addEventListener('finish-file-read', () => read.call(this, file), { once: true })
      } else {
        read.call(this, file)
      }
    }
  })
  await page.goto('/#/sprint')
  await page.getByRole('button', { name: task.title, exact: true }).click()
  const drawer = page.getByRole('main', { name: `Задача: ${task.title}` })
  const files = drawer.getByRole('region', { name: /Вложения/ })
  const input = files.locator('input[type=file]')
  const file = (name: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(name) })

  await input.setInputFiles(file('delayed.txt'))
  await files.getByRole('button', { name: 'Удалить файл original.txt' }).click()
  await input.setInputFiles(file('other.txt'))
  const other = files.getByRole('button', { name: 'other.txt', exact: true })
  await expect(other).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('finish-file-read')))
  await expect(files.getByRole('heading')).toHaveText('Вложения 2')
  await expect.poll(async () => {
    const saved: AppState = await page.request.get('/api/state').then(response => response.json())
    return saved.items.find(item => item.id === task.id)?.attachments.map(attachment => attachment.name)
  }).toEqual(['other.txt', 'delayed.txt'])

  await other.focus()
  await other.press('Enter')
  const preview = page.getByRole('dialog', { name: 'other.txt', exact: true })
  await expect(preview.getByRole('link')).toHaveAttribute('download', 'other.txt')
  await preview.getByRole('button', { name: 'Закрыть превью' }).press('Escape')
  await expect(other).toBeFocused()
})
