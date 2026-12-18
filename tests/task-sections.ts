import type { Page } from '@playwright/test'

export async function selectTaskSection(page: Page, name: 'Задача' | 'Свойства' | 'Комментарии') {
  if ((page.viewportSize()?.width ?? 768) < 768) {
    await page.getByRole('navigation', { name: 'Разделы задачи' }).getByRole('link', { name, exact: true }).click()
  }
}
