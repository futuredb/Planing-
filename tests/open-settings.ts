import type { Page } from '@playwright/test'
import { openMobileMore } from './board-navigation'

export async function useQuickTaskCreation(page: Page) {
  await page.addInitScript(() => {
    const key = 'funban-task-creation-mode'
    if (location.protocol.startsWith('http') && localStorage.getItem(key) === null) {
      localStorage.setItem(key, 'quick')
    }
  })
}

type SettingsSection = 'Общие' | 'Кастомизация' | 'Токены MCP'

export async function selectSettingsSection(page: Page, section: SettingsSection) {
  const dialog = page.getByRole('dialog', { name: 'Настройки', exact: true })
  if (page.viewportSize()!.width < 768) {
    const back = dialog.getByRole('button', { name: 'К разделам настроек' })
    if (await back.isVisible()) await back.click()
    await dialog.getByRole('navigation', { name: 'Разделы настроек' }).getByRole('button', { name: section, exact: true }).click()
  } else {
    await dialog.getByRole('tab', { name: section, exact: true }).click()
  }
}

export function settingsSection(page: Page, name: SettingsSection) {
  const role = page.viewportSize()!.width < 768 ? 'region' : 'tabpanel'
  return page.getByRole('dialog', { name: 'Настройки', exact: true }).getByRole(role, { name, exact: true })
}

export async function openSettings(page: Page, section?: SettingsSection) {
  const settings = page.getByRole('button', { name: 'Настройки', exact: true })
  const more = await openMobileMore(page)
  await settings.click()
  if (section) await selectSettingsSection(page, section)
  return more ?? settings
}

export async function openCriterionSettings(page: Page) {
  await openSettings(page, 'Общие')
  return settingsSection(page, 'Общие').getByRole('region', { name: 'Критерии оценки' })
}
