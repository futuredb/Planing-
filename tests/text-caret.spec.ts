import { expect, test } from '@playwright/test'
import { createSeed } from '../src/seed'
import { useQuickTaskCreation } from './open-settings'

test('каретка сохраняет точку ввода, выделение и ввод через IME в заголовке', async ({ page }) => {
  await useQuickTaskCreation(page)
  const reset = await page.request.post('/__test/reset', { data: createSeed() })
  expect(reset.ok()).toBeTruthy()
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' })
  await page.goto('/')
  await page.getByRole('button', { name: 'Задачи', exact: true }).click()
  await page.getByRole('button', { name: 'Добавить задачу в «Входящие»' }).click()
  const title = page.getByRole('textbox', { name: 'Название задачи', exact: true })
  const before = await title.boundingBox()
  await title.fill('Проверка курсора')
  const precisePointer = await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine) and (forced-colors: none)').matches)
  const darkAccent = 'rgb(128, 215, 142)'
  if (precisePointer) {
    await expect(title).toHaveCSS('background-size', /^2px /)
    await expect(title).toHaveCSS('cursor', /8 10, text/)
  } else {
    await expect(title).toHaveCSS('caret-color', darkAccent)
  }
  expect(await title.boundingBox()).toEqual(before)
  await title.evaluate(element => (element as HTMLTextAreaElement).setSelectionRange(0, 8))
  await expect(title).toHaveCSS('background-image', 'none')
  await page.keyboard.type('Test')
  await expect(title).toHaveValue('Test курсора')
  await title.dispatchEvent('compositionstart')
  await expect(title).toHaveCSS('caret-color', darkAccent)
  await title.dispatchEvent('compositionend')
  if (precisePointer) await expect(title).toHaveCSS('background-size', /^2px /)
})
