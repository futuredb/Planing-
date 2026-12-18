import { expect, test } from '@playwright/test'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { createSeed } from '../src/seed'

test('колонка, выполнение задачи и цели синхронизируются между MCP и доской', async ({ page, baseURL, isMobile }) => {
  const seed = createSeed()
  const taskId = seed.items[0].id
  const sprint = seed.sprints[0].id
  expect((await page.request.post('/__test/reset', { data: seed })).ok()).toBeTruthy()
  const client = new Client({ name: 'funban-board-e2e', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', baseURL), {
    requestInit: { headers: { Authorization: 'Bearer e2e-only-token' } },
  }))
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args })
    expect(result.isError).toBeFalsy()
    return JSON.parse((result.content as { text: string }[])[0].text)
  }
  try {
    const { column } = await call('create_column', { requestId: 'board-column', title: 'Тест релиза' })
    await call('update_task', { requestId: 'board-move', taskId, columnId: column.id, title: 'Пройти проверку' })
    await page.goto('/#/backlog/' + sprint)
    if (isMobile) await page.getByRole('button', { name: column.title, exact: true }).click()
    await expect(page.locator('#matrix-column-' + column.id + ' .task-card')).toContainText('Пройти проверку')
    await call('update_task', { requestId: 'board-done', taskId, sprint, lane: 'done', scores: { 'c-reach': 1.5 } })
    await call('set_week_goal', { requestId: 'board-goal', sprint, text: 'Новая цель', done: true })
    await page.goto('/#/sprint/' + sprint)
    await page.reload()
    await expect(page.locator('[data-lane="done"]')).toContainText('Пройти проверку')
    const toggle = page.getByRole('button', { name: 'Цели недели', exact: true })
    if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') === 'false') await toggle.press('Enter')
    const goal = page.locator('.week-goal-result').filter({ hasText: 'Новая цель' })
    await expect(goal).toHaveAttribute('data-complete', 'true')
    await goal.getByRole('button', { name: /Выполнение результата/ }).click()
    await expect.poll(async () => (await call('get_sprint', { sprint })).goals[1].done).toBe(false)
    expect((await call('get_task', { taskId })).task.score).toBe(5)
  } finally {
    await client.close()
  }
})
