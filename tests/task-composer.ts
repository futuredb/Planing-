import { expect, type Page } from '@playwright/test'

export function taskSubmit(page: Page) {
  const form = page.getByRole('dialog', { name: 'Новая задача' })
  return form.getByRole('button', { name: page.viewportSize()!.width < 768 ? 'Создать' : 'Добавить', exact: true })
}

export async function returnAfterMobileCreation(page: Page) {
  if (page.viewportSize()!.width >= 768) return
  await expect(page).toHaveURL(/\/task\//)
  await page.getByRole('button', { name: 'Назад', exact: true }).click()
}
