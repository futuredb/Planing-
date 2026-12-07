import type { Page } from '@playwright/test'

export async function showAssigneeFilters(page: Page) {
  if (page.viewportSize()!.width < 768) {
    const trigger = page.locator('.mobile-dock').getByRole('button', { name: 'Исполнители', exact: true })
    if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click()
  }
  return page.getByRole('group', { name: 'Фильтр по исполнителям' })
}
