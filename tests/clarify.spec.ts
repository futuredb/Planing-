import {test,expect} from '@playwright/test'
import {createSeed} from '../src/seed'
import {useQuickTaskCreation} from './open-settings'
import {returnAfterMobileCreation, taskSubmit} from './task-composer'

test.beforeEach(async ({page}) => { await useQuickTaskCreation(page) })

test('ввод и добавление не запускают уточнение или оценку даже с прежним AUTO=1',async({page})=>{
 await page.request.post('/__test/reset',{data:createSeed()})
 await page.request.post('/__test/research-mode',{data:{mode:'codex',automatic:true,web:true}})
 const requests:string[]=[]
 page.on('request',request=>{if(request.method()==='POST'&&/\/api\/(inbox\/clarify|items\/[^/]+\/trendwatch)$/.test(new URL(request.url()).pathname))requests.push(request.url())})
 await page.goto('/');await page.getByRole('button',{name:'Задачи',exact:true}).click()
 await page.getByRole('button', { name: 'Добавить задачу в «Входящие»' }).click()
 const title='Неоднозначные цифровые дизайны',body='Цель бизнеса — продавать больше дизайнов. Нужно выбрать предложение.'
 await page.getByLabel('Название задачи', { exact: true }).fill(title)
 await page.getByLabel('Описание задачи', { exact: true }).fill(body)
 await page.waitForTimeout(1000) // Past the old 400 ms debounce.
 await expect(page.getByLabel('Необязательное уточнение')).toHaveCount(0)
 await taskSubmit(page).click()
 await returnAfterMobileCreation(page)
 const row=page.locator('#matrix-column-inbox .matrix-card').filter({has:page.getByRole('button',{name:title,exact:true})})
 await expect(row.locator('.ai-score-button')).toHaveText('—')
 await expect.poll(async()=>{const state=await(await page.request.get('/api/state')).json();return state.items.some((i:{title:string})=>i.title===title)}).toBe(true)
 const state=await(await page.request.get('/api/state')).json(),item=state.items.find((i:{title:string})=>i.title===title)
 expect(item.body).toBe(body);expect(item.priorityScore).toBeUndefined()
 const status=await(await page.request.get(`/api/items/${item.id}/trendwatch`)).json()
 expect(status.automatic).toBe(false);expect(status.job).toBeNull()
 await page.reload();await page.getByRole('button',{name:'Задачи',exact:true}).click()
 await expect(row.locator('.ai-score-button')).toHaveText('—')
 expect(requests).toEqual([])
})

test('API уточнения проверяет сессию, Origin и входные данные',async({page})=>{
 await page.request.post('/__test/reset',{data:createSeed()})
 const url='/api/inbox/clarify'
 const probe=await(await page.request.get(`/__test/probe?path=${encodeURIComponent(url)}&method=POST`)).json()
 expect(probe.status).toBe(401)
 expect((await page.request.post(url,{headers:{Origin:'https://attacker.invalid'},data:{title:'Некоторая задача',body:''}})).status()).toBe(403)
 expect((await page.request.post(url,{data:{title:'a',body:''}})).status()).toBe(422)
 expect((await page.request.get(url)).status()).toBe(405)
})

test('вложение после создания можно повторно добавить на странице задачи', async ({page, isMobile}) => {
  await page.request.post('/__test/reset', {data: createSeed()})
  await page.addInitScript(() => {
    const read = FileReader.prototype.readAsDataURL
    FileReader.prototype.readAsDataURL = function(file) {
      if (file instanceof File && file.name === 'broken.txt') {
        queueMicrotask(() => this.dispatchEvent(new ProgressEvent('error')))
      } else {
        read.call(this, file)
      }
    }
  })
  await page.goto('/')
  await page.getByRole('button', {name:'Задачи', exact:true}).click()
  await page.getByRole('button', { name: 'Добавить задачу в «Входящие»' }).click()
  const form = page.getByRole('dialog', {name:'Новая задача'})
  await expect(taskSubmit(page)).toBeDisabled()
  await form.getByLabel('Название задачи', {exact:true}).fill('Черновик')
  await taskSubmit(page).click()
  await expect(form).toBeHidden()
  if (!isMobile) await page.getByRole('button', {name:'Черновик', exact:true}).click()
  const task = page.getByRole('main', {name:'Задача: Черновик'})
  const file = task.getByRole('button', {name:'Добавить файл', exact:true})
  await file.setInputFiles({name:'broken.txt', mimeType:'text/plain', buffer:Buffer.from('test')})
  const notifications = page.getByRole('region', { name: 'Уведомления' })
  await expect(notifications.getByRole('alert')).toContainText('Попробуйте добавить его ещё раз')
  await expect(task.getByRole('alert')).toHaveCount(0)
  await expect(task.getByLabel('Название задачи', { exact: true })).toHaveValue('Черновик')
  await file.setInputFiles({name:'brief.txt', mimeType:'text/plain', buffer:Buffer.from('test')})
  await expect(notifications.getByRole('alert')).toHaveCount(0)
  await expect(task.getByRole('button', {name:'brief.txt', exact:true})).toBeVisible()
  await expect.poll(async () => {
    const board = await (await page.request.get('/api/state')).json()
    return board.items.some((item:{attachments:{name:string}[]}) => item.attachments.some(a => a.name === 'brief.txt'))
  }).toBe(true)
  await expect(form).toBeHidden()
})

test('уведомление об ошибке сохранения позволяет повторить запись без дубля', async ({page}) => {
  await page.request.post('/__test/reset', {data:createSeed()})
  await page.request.post('/__test/control', {data:{rejectWrites:true}})
  await page.goto('/')
  await page.getByRole('button', {name:'Задачи', exact:true}).click()
  await page.getByRole('button', { name: 'Добавить задачу в «Входящие»' }).click()
  const title = 'Идея с повторной записью'
  await page.getByLabel('Название задачи', { exact: true }).fill(title)
  await taskSubmit(page).click()
  const notice = page.getByRole('region', { name: 'Уведомления' })
  await expect(notice.getByRole('alert')).toHaveText('Не удалось сохранить изменения доски.')
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0)
  await page.request.post('/__test/control', {data:{rejectWrites:false}})
  await notice.getByRole('button', {name:'Повторить'}).click()
  await expect(notice).toHaveCount(0)
  await expect.poll(async () => {
    const board = await (await page.request.get('/api/state')).json()
    return board.items.filter((item:{title:string}) => item.title === title).length
  }).toBe(1)
})

test('новая задача переживает перезагрузку во время сбоя сети и синхронизируется один раз', async ({ page }) => {
  await page.request.post('/__test/reset', { data: createSeed() })
  await page.request.post('/__test/control', { data: { failWrites: true } })
  await page.goto('/#/backlog')
  await page.locator('#matrix-column-inbox .matrix-add-task').click()
  const dialog = page.getByRole('dialog', { name: 'Новая задача' })
  const title = 'Задача во время сбоя сети'
  await dialog.getByRole('textbox', { name: 'Название задачи' }).fill(title)
  await dialog.getByLabel('Прикрепить файлы').setInputFiles({
    name: 'offline.txt', mimeType: 'text/plain', buffer: Buffer.from('draft file'),
  })
  const failedSave = page.waitForResponse(response => response.url().endsWith('/api/state')
    && response.request().method() === 'PUT' && response.status() === 503)
  await taskSubmit(page).click()
  await failedSave
  await returnAfterMobileCreation(page)

  const card = page.getByRole('button', { name: title, exact: true })
  await page.reload()
  await expect(card).toBeVisible()
  await page.request.post('/__test/control', { data: { failWrites: false } })
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(async () => {
    const board = await page.request.get('/api/state').then(response => response.json())
    return board.items.filter((item: { title: string }) => item.title === title)
      .map((item: { attachments: { name: string }[] }) => item.attachments.map(({ name }) => name))
  }).toEqual([['offline.txt']])
})

test('разбор идеи с контекстом и файлами сохраняет содержимое при переносе', async ({page, isMobile}) => {
  const seed = createSeed()
  seed.items = seed.items.filter(item => item.lane !== 'inbox')
  await page.request.post('/__test/reset', {data:seed})
  await page.goto('/')
  await page.getByRole('button', {name:'Задачи',exact:true}).click()
  const form = page.getByRole('dialog', {name:'Новая задача'})
  await page.getByRole('button', { name: 'Добавить задачу в «Входящие»' }).click()
  const submit = taskSubmit(page)
  const body = form.getByLabel('Описание задачи', { exact: true })
  await body.fill('Описание из обсуждения')
  await body.press('Enter')
  await body.press('Control+Enter')
  await returnAfterMobileCreation(page)
  const queue = page.locator('#matrix-column-inbox')
  await queue.getByRole('button', {name:'Действия с задачей'}).click()
  await queue.getByRole('button', {name:'В «Не разобрано»',exact:true}).click()
  if (page.viewportSize()!.width < 768) await page.getByRole('button', {name:'Входящие',exact:true}).click()
  await page.getByRole('button', { name: 'Добавить задачу в «Входящие»' }).click()
  await form.getByLabel('Название задачи', {exact:true}).fill('Файл для спринта')
  await submit.click()
  if (!isMobile) await queue.getByRole('button', {name:'Файл для спринта', exact:true}).click()
  const task = page.getByRole('main', {name:'Задача: Файл для спринта'})
  await task.evaluate(el => {
    const transfer = new DataTransfer()
    transfer.items.add(new File(['drop'], 'drop.txt', {type:'text/plain'}))
    el.dispatchEvent(new DragEvent('drop',{dataTransfer:transfer,bubbles:true,cancelable:true}))
  })
  await expect(task.getByRole('button', {name:'drop.txt', exact:true})).toBeVisible()
  await task.getByRole('button', {name:'Назад',exact:true}).click()
  await queue.getByRole('button', {name:'Действия с задачей'}).click()
  await queue.getByRole('button', {name:'В спринт',exact:true}).click()
  await expect(queue.locator('.column-empty')).toBeVisible()
  await expect.poll(async () => {
    const board = await (await page.request.get('/api/state')).json()
    return {
      description: board.items.find((i:{body:string}) => i.body.trimEnd() === 'Описание из обсуждения')?.lane,
      file: board.items.find((i:{attachments:{name:string}[]}) => i.attachments.length === 1 && i.attachments[0].name === 'drop.txt')?.lane,
    }
  }).toEqual({description:'backlog',file:'todo'})
})
