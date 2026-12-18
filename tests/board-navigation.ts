import type { Page } from '@playwright/test'

const sections = { Спринт: 'sprint', Задачи: 'backlog', Команда: 'team', Архив: 'archive' }

export async function openMobileMore(page: Page) {
  if (page.viewportSize()!.width >= 768) return
  const more = page.getByRole('navigation', { name: 'Мобильная навигация' }).getByRole('button', { name: 'Ещё', exact: true })
  if (await more.getAttribute('aria-expanded') !== 'true') await more.click()
  return more
}

export async function openBoardSection(page: Page, name: keyof typeof sections) {
  const shell = page.locator('.app-shell')
  await shell.waitFor()
  if (await shell.getAttribute('data-view') === sections[name]) return
  if (name === 'Архив') await openMobileMore(page)
  await page.getByRole('button', { name, exact: true }).click()
}
