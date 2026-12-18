import {test,expect,type Page} from '@playwright/test'
import {createSeed} from '../src/seed'
import { openCriterionSettings, openSettings } from './open-settings'
import { selectTaskSection } from './task-sections'

async function openBatchReview(page: Page) {
 if (page.viewportSize()!.width < 768) {
  await openSettings(page, 'Общие')
 } else {
  await page.getByRole('button', { name: 'Массовая переоценка', exact: true }).click()
 }
}

async function closeBatchReview(page: Page) {
 if (page.viewportSize()!.width < 768) {
  await page.getByRole('button', { name: 'Закрыть настройки' }).click()
 } else {
  await page.keyboard.press('Escape')
 }
}
async function setup(page:import('@playwright/test').Page,count:number,slow=false){
 const seed=createSeed(),base=seed.items[0]
 seed.items=Array.from({length:count},(_,i)=>({...base,id:`batch-${i}`,title:`Очередь теста ${i}${slow?' Долгий Codex':i===count-1?' Сбой Codex':''}`,body:i?'Синтетическое описание для проверки очереди.':'',lane:'backlog' as const,parentId:null,sprintId:null,relatedIds:[],attachments:[],stickers:[],scores:{},priorityScore:2,matrixBucket:'research-next' as const}))
 seed.comments=[]
 await page.request.post('/__test/reset',{data:seed})
 await page.request.post('/__test/research-mode',{data:{mode:'codex',web:true,concepts:true}})
 await page.goto('/');await page.getByRole('button',{name:'Задачи',exact:true}).click()
 return (await page.request.get('/api/state')).json()
}
test('весь бэклог: очередь, перезагрузка, сохранение порядка и отдельное подтверждение',async({page,isMobile},info)=>{
 test.setTimeout(90000)
 const before=await setup(page,39)
 await openBatchReview(page)
 const start=page.getByRole('button',{name:'Переоценить задачи',exact:true})
 await expect(start).toHaveAccessibleDescription(/Каждую оценку можно подтвердить отдельно/)
 expect((await (await page.request.get('/api/backlog/trendwatch')).json()).batch).toBeFalsy()
 await expect(start).toBeEnabled();await start.click()
 await expect(page.getByRole('button',{name:'Остановить',exact:true})).toBeVisible()
 await page.reload();await page.getByRole('button',{name:'Задачи',exact:true}).click()
 await openBatchReview(page)
 await expect(start).toBeDisabled()
 await expect.poll(async()=>((await(await page.request.get('/api/backlog/trendwatch')).json()).batch?.completed),{timeout:65000}).toBe(39)
 await expect(start).toBeEnabled()
 const result=await(await page.request.get('/api/backlog/trendwatch')).json()
 expect(result.batch.ready).toBe(38);expect(result.batch.failed).toBe(1)
 expect(await(await page.request.get('/api/state')).json()).toEqual(before)
 await closeBatchReview(page)
 if (isMobile) await page.getByRole('button', { name: 'Что исследовать дальше', exact: true }).click()
 await expect(page.getByLabel('Сортировка бэклога')).toHaveCount(0)
 const matrix=page.locator('.matrix-card')
 await expect(matrix).toHaveCount(39)
 const titles=await matrix.locator('.backlog-title').allTextContents()
 expect(titles).toEqual(before.items.map((i:{title:string})=>i.title))
 await page.screenshot({path:`output/playwright/backlog-ai-${info.project.name}.png`})
 await matrix.filter({has:page.getByRole('button',{name:'Очередь теста 10',exact:true})}).locator('.ai-score-button').click()
 const modal=page.getByRole('dialog',{name:'Рекомендация ИИ',exact:true})
 await expect(modal.getByRole('combobox')).toHaveCount(0)
 await expect(modal.getByLabel('Оценка приоритета')).toHaveValue('10')
 await modal.getByLabel('Оценка приоритета').fill('8')
 await modal.getByRole('button',{name:'Подтвердить',exact:true}).click()
 await expect(modal).toHaveCount(0)
 const after=await(await page.request.get('/api/state')).json()
 expect(after.items.filter((i:{priorityScore:number})=>i.priorityScore===8)).toHaveLength(1)
 expect(after.items.filter((i:{priorityScore:number})=>i.priorityScore===2)).toHaveLength(38)
 expect(after.items.every((i:{lane:string})=>i.lane==='backlog')).toBe(true)
 expect(after.items.every((i:{matrixBucket:string})=>i.matrixBucket==='research-next')).toBe(true)
 await page.getByRole('button',{name:'Список',exact:true}).click()
 await expect(page.locator('.backlog-table tbody tr')).toHaveCount(39)
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBe(0)
})
test('остановка очереди и защита API',async({page})=>{
 const before=await setup(page,5,true)
 expect((await page.request.post('/api/backlog/trendwatch',{headers:{Origin:'https://unrelated.example'},data:{requestId:crypto.randomUUID()}})).status()).toBe(403)
 await openBatchReview(page)
 await page.getByRole('button',{name:'Переоценить задачи',exact:true}).click()
 await page.getByRole('button',{name:'Остановить',exact:true}).click()
 await expect.poll(async()=>((await(await page.request.get('/api/backlog/trendwatch')).json()).batch?.active)).toBe(false)
 const result=await(await page.request.get('/api/backlog/trendwatch')).json()
 expect(result.batch.cancelled).toBe(5)
 expect(await(await page.request.get('/api/state')).json()).toEqual(before)
 await page.request.post('/__test/portal',{data:{session:'none'}})
 expect((await page.request.get('/api/backlog/trendwatch')).status()).toBe(401)
})

test('review lifecycle UI: unscored tasks stay unreviewed, red attention and lead decisions preserve scores',async({page,isMobile},info)=>{
 const seed=createSeed(),base=seed.items[0],now=Date.now()
 seed.items=[
  {...base,id:'due-task',title:'Задача на пересмотр',body:'Синтетическая проверка',lane:'backlog',sprintId:null,parentId:null,relatedIds:[],attachments:[],stickers:[],scores:{},priorityScore:5,matrixBucket:'research-next',priorityReview:{reviewedAt:now-38*86400000}},
  {...base,id:'zero-task',title:'Нулевой приоритет',body:'',lane:'backlog',sprintId:null,parentId:null,relatedIds:[],attachments:[],stickers:[],scores:{},priorityScore:0,matrixBucket:'take-next'},
  {...base,id:'unknown-task',title:'Без оценки',body:'',lane:'backlog',sprintId:null,parentId:null,relatedIds:[],attachments:[],stickers:[],scores:{},priorityScore:undefined,matrixBucket:'take-next'},
 ]
 seed.comments=[]
 await page.request.post('/__test/reset',{data:seed})
 await page.request.post('/__test/research-mode',{data:{mode:'codex',web:true,concepts:true}})
 await page.goto('/');await page.getByRole('button',{name:'Задачи',exact:true}).click()
 const researchColumn = page.getByRole('button', { name: 'Что исследовать дальше', exact: true })
 const unassignedColumn = page.getByRole('button', { name: 'Не разобрано', exact: true })
 if (isMobile) await researchColumn.click()
 const due=page.locator('.matrix-card').filter({has:page.getByRole('button',{name:'Задача на пересмотр',exact:true})})
 await expect(due).toHaveClass(/priority-review-needed/)
 await expect(due.locator('.priority-review-countdown')).toHaveText('6 дн.')
 await expect(due.locator('.priority-review-countdown')).toHaveAttribute('aria-label',/Нужен пересмотр.*До переноса/)
 const layout=await due.evaluate(e=>{
  const rect=(selector:string)=>e.querySelector(selector)!.getBoundingClientRect()
  const timer=rect('.priority-review-countdown'),title=rect('.backlog-title'),reaction=rect('.reaction-wrap'),score=rect('.backlog-score-pair'),meta=rect('.matrix-card-meta')
  const separate = (a:DOMRect,b:DOMRect) => a.right<=b.left || a.bottom<=b.top || b.bottom<=a.top
  const timerText = document.createRange()
  timerText.selectNodeContents(e.querySelector('.priority-review-countdown > span')!)
  const iconGap = timerText.getBoundingClientRect().left - rect('.priority-review-countdown > svg').right
  return {timerRight:timer.left>=title.right, footerBelowTitle:Math.min(meta.top,reaction.top,score.top)>=title.bottom,
    controlsFit:separate(meta,reaction)&&separate(reaction,score),iconNearText:iconGap>=0&&iconGap<=5}
 })
 expect(layout).toEqual({timerRight:true,footerBelowTitle:true,controlsFit:true,iconNearText:true})
 if (isMobile) await unassignedColumn.click()
 await expect(page.locator('.matrix-unassigned')).toContainText('Не разобрано')
 await expect(page.locator('.matrix-unassigned .matrix-card')).toHaveCount(2)
 if (isMobile) await researchColumn.click()
 await page.screenshot({path:`output/playwright/review-attention-${info.project.name}.png`,animations:'disabled'})
 await due.locator('.ai-score-button').click()
 const dialog=page.getByRole('dialog',{name:'Рекомендация ИИ',exact:true})
 await expect(dialog.getByRole('region', { name: 'Уведомления' }).getByRole('status')).toContainText('Нужен пересмотр')
 await dialog.getByRole('button',{name:'Сбросить счётчик',exact:true}).click()
 await expect(dialog.getByRole('button',{name:'Сбросить счётчик',exact:true})).toHaveCount(0)
 await expect(due).not.toHaveClass(/priority-review-needed/)
 await expect(due.locator('.priority-review-countdown')).toHaveText('30 дн.')
 await dialog.getByRole('button',{name:'В «Не разобрано»',exact:true}).click()
 if (isMobile) {
  await expect(due).toHaveCount(0)
  await unassignedColumn.click()
 }
 await expect(page.locator('.matrix-unassigned .matrix-card')).toHaveCount(3)
 const state=await(await page.request.get('/api/state')).json(),item=state.items.find((i:{id:string})=>i.id==='due-task')
 expect(item.priorityScore).toBe(5);expect(item.matrixBucket).toBeNull();expect(item.priorityReview.previousBucket).toBe('research-next')
 await page.screenshot({path:`output/playwright/review-lifecycle-${info.project.name}.png`})
})

test('equal AI scores preserve board order and value is separate from evidence strength',async({page,isMobile},info)=>{
 await setup(page,2)
 const state=await(await page.request.get('/api/state')).json()
 state.items[0].title='Явная проверка нового подхода';state.items[1].title='Альтернативная проверка'
 await page.request.post('/__test/reset',{data:state})
 await page.request.post('/__test/research-mode',{data:{mode:'codex',web:true,concepts:true}})
 await page.reload();await page.getByRole('button',{name:'Задачи',exact:true}).click()
 await openBatchReview(page)
 await page.getByRole('button',{name:'Переоценить задачи',exact:true}).click()
 await expect.poll(async()=>((await(await page.request.get('/api/backlog/trendwatch')).json()).batch?.completed)).toBe(2)
 if (isMobile) {
  await closeBatchReview(page)
  await page.getByRole('button', { name: 'Что исследовать дальше', exact: true }).click()
 }
 await expect(page.getByLabel('Сортировка бэклога')).toHaveCount(0)
 const cards=page.locator('.matrix-card')
 await expect(cards.first()).toContainText('Явная проверка')
 await expect(cards.last()).toContainText('Альтернативная проверка')
 await cards.first().locator('.ai-score-button').click()
 const dialog=page.getByRole('dialog',{name:'Рекомендация ИИ',exact:true})
 await expect(dialog.getByText('Основания: умеренные.',{exact:false})).toHaveCount(0)
 await dialog.getByText('Обоснование',{exact:true}).click()
 await expect(dialog.locator('.research-explanation').getByText(/польза MVP сопоставлена с предыдущим пилотом/)).toBeVisible()
 await expect(dialog.getByRole('heading',{name:'Очередность не установлена',exact:true})).toHaveCount(0)
 await expect(dialog.getByLabel('Оценка приоритета')).toHaveValue('7')
 await page.screenshot({path:`output/playwright/value-comparison-${info.project.name}.png`})
 const after=await(await page.request.get('/api/state')).json()
 expect(after.items.map((i:{priorityScore:number})=>i.priorityScore)).toEqual([2,2])
 expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)
})

test('сбой статуса ИИ показывается уведомлением, повторная проверка восстанавливает действие', async ({ page, isMobile }) => {
  let unavailable = true
  let starts = 0
  await page.route('**/api/backlog/trendwatch', async route => {
    if (route.request().method() === 'POST') {
      starts++
      await route.fulfill({ status: 503, contentType: 'text/html', body: '<!doctype html>Unavailable' })
    } else if (unavailable) {
      await route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html>Fallback' })
    } else {
      await route.continue()
    }
  })
  await setup(page, 2)
  if (isMobile) await page.getByRole('button', { name: 'Что исследовать дальше', exact: true }).click()
  const card = page.locator('.matrix-card').first()
  await card.getByRole('button', { name: /Открыть оценку задачи/ }).click()
  await expect(page.getByRole('group', { name: 'Критерии приоритета' }).getByRole('slider').first()).toBeVisible()
  await expect(card.locator('.backlog-priority')).toHaveText('2')
  await page.keyboard.press('Escape')
  await expect(page.getByText(/Unexpected token|is not valid JSON/)).toHaveCount(0)
  await openBatchReview(page)
  const start = page.getByRole('button', { name: 'Переоценить задачи' })
  await expect(start).toBeDisabled()
  const notifications = page.getByRole('region', { name: 'Уведомления' })
  await expect(notifications.getByRole('alert')).toHaveText('Не удалось проверить доступность ИИ.')
  unavailable = false
  await notifications.getByRole('button', { name: 'Повторить проверку' }).click()
  await expect(notifications.getByRole('alert')).toHaveCount(0)
  if (!(await start.isVisible())) await openBatchReview(page)
  await expect(start).toBeEnabled()
  expect(starts).toBe(0)
  await start.click()
  await expect(page.getByRole('alert')).toHaveText('Не удалось подтвердить запуск переоценки.')
  await page.getByRole('button', { name: 'Скрыть сообщение' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(starts).toBe(1)
})

test('задачу можно вернуть перетаскиванием в пустую группу «Не разобрано»', async ({ page, context }) => {
  await setup(page, 1)
  const card = page.locator('[data-card-id="batch-0"]')
  const target = page.locator('#matrix-column-unassigned')
  const targetShortcut = page.locator('[data-drop-lane="unassigned"]')
  await expect(page.locator('.backlog-matrix .board-column').first()).toHaveAttribute('data-lane', 'inbox')
  await targetShortcut.click()
  await expect(target.locator('.column-empty')).toBeInViewport()
  if (page.viewportSize()!.width < 768) {
    await page.locator('[data-drop-lane="research-next"]').click()
    const title = card.locator('.task-title')
    await title.click({ trial: true })
    const box = (await title.boundingBox())!
    const client = await context.newCDPSession(page)
    await client.send('Emulation.setTouchEmulationEnabled', { enabled: true })
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 20, y: box.y + box.height / 2 }] })
    await expect(card).toHaveAttribute('data-drag-source', '')
    await targetShortcut.scrollIntoViewIfNeeded()
    const shortcutBox = (await targetShortcut.boundingBox())!
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove',
      touchPoints: [{ x: shortcutBox.x + shortcutBox.width / 2, y: shortcutBox.y + shortcutBox.height / 2 }] })
    await expect(targetShortcut).toHaveAttribute('data-insert', '')
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await targetShortcut.click()
  } else {
    await card.scrollIntoViewIfNeeded()
    const box = (await card.boundingBox())!
    await page.mouse.move(box.x + 5, box.y + 5)
    await page.mouse.down()
    await page.mouse.move(box.x + 25, box.y + 10, { steps: 6 })
    await target.scrollIntoViewIfNeeded()
    const zone = (await target.boundingBox())!
    await page.mouse.move(zone.x + zone.width / 2, zone.y + 48)
    await expect(target.locator('.sprint-drop-tail')).toHaveAttribute('data-insert', '')
    await page.mouse.up()
  }
  await expect(target.locator('.matrix-card')).toHaveCount(1)
  await expect(page.locator('.research-next .matrix-card')).toHaveCount(0)
  await expect.poll(async () => {
    const state = await (await page.request.get('/api/state')).json()
    return state.items[0].matrixBucket
  }).toBe(null)
})

test('пустой бэклог показывает сводку и позволяет добавлять колонки в обеих темах', async ({ page }) => {
  await setup(page, 0)
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    const overview = page.getByRole('complementary', { name: 'Сводка по колонкам' })
    await expect(overview.locator('.matrix-shortcut-count')).toHaveText(Array(7).fill('0'))
    await expect(overview.getByRole('button', { name: 'Добавить колонку' })).toBeEnabled()
    await page.getByRole('button', { name: 'Список', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Пока нет задач' })).toBeVisible()
    await openBatchReview(page)
    await expect(page.getByRole('button', { name: 'Переоценить задачи' })).toBeDisabled()
    await closeBatchReview(page)
    await page.getByRole('button', { name: 'Матрица', exact: true }).click()
    const criteria = page.getByRole('button', { name: 'Критерии', exact: true })
    await expect(criteria).toHaveCount(0)
  }
})

test('меню реакций в списке целиком доступно и возвращает фокус', async ({ page }) => {
  await setup(page, 2)
  await page.getByRole('button', { name: 'Список', exact: true }).click()
  const row = page.locator('.backlog-table tbody tr:visible, .backlog-mobile > li:visible').first()
  const trigger = row.getByRole('button', { name: 'Добавить реакцию' })
  await trigger.click()
  const menu = row.getByRole('menu', { name: 'Выберите реакцию' })
  const firstReaction = menu.getByRole('menuitem').first()
  await expect(firstReaction).toBeVisible()
  await firstReaction.click()
  await expect(menu).toBeHidden()
  await expect(trigger).toBeFocused()
  await trigger.press('Enter')
  await menu.getByRole('menuitem').last().focus()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(trigger).toBeFocused()
})

test('ручная оценка доступна без ИИ, удалённые критерии не возвращаются после перезагрузки', async ({ page }) => {
  await page.route('**/api/backlog/trendwatch', route => route.fulfill({
    json: { available: false, configurationMessage: 'ИИ отключён в превью.', busy: false, batch: null, jobs: [] },
  }))
  await setup(page, 1)
  await openBatchReview(page)
  await expect(page.getByRole('button', { name: 'Переоценить задачи' })).toBeDisabled()
  await expect(page.getByText('ИИ отключён в превью.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Оценить вручную' })).toHaveCount(0)
  await closeBatchReview(page)
  const list = page.getByRole('button', { name: 'Список', exact: true })
  if (await list.isVisible()) await list.click()
  await page.getByRole('table').getByRole('button', { name: 'Очередь теста 0 Сбой Codex', exact: true }).click()
  await selectTaskSection(page, 'Свойства')
  const task = page.getByRole('main', { name: /Задача: Очередь теста 0/ })
  const score = task.getByRole('spinbutton', { name: 'Оценка приоритета' })
  await score.fill('4')
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).items[0].priorityScore).toBe(4)
  await task.getByRole('button', { name: 'Назад', exact: true }).click()
  const criteria = await openCriterionSettings(page)
  const remove = criteria.getByRole('button', { name: /Удалить критерий «/ })
  const confirmation = page.getByRole('alertdialog', { name: 'Удалить критерий?' })
  const count = await remove.count()
  expect(count).toBeGreaterThan(0)
  for (let index = 0; index < count; index++) {
    await remove.last().click()
    await confirmation.getByRole('button', { name: 'Удалить', exact: true }).click()
  }
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).criteria).toEqual([])
  await page.reload()
  await page.getByRole('button', { name: 'Список', exact: true }).click()
  if (page.viewportSize()!.width >= 768) await page.getByRole('button', { name: 'Подробно' }).click()
  await expect(page.getByRole('table').locator('thead .list-criterion-heading')).toHaveCount(0)
  await openCriterionSettings(page)
  await expect(remove).toHaveCount(0)
  await expect(criteria.getByRole('button', { name: 'Добавить критерий' })).toBeVisible()
})
