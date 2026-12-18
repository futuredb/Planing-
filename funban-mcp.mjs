import { randomUUID } from 'node:crypto'
import { MarkdownManager } from '@tiptap/markdown'
import { isSprintWeek } from './state-repository.mjs'
import { backlogBucket, criteriaScore } from './priority-score.mjs'
import {
  boardColumns, orderedMatrixStages, DEFAULT_CRITERIA, isLegacyCriteria,
  changeGoalText, defaultGoalDetails, goalFlags, maxResults, readGoalTexts, toggleGoal,
} from './board-fields.mjs'
import { withActor } from './portal-auth.mjs'
import { attachmentUrl, decodeImageDataUrl } from './state-transport.mjs'
import { registerTelegramReactions } from './telegram-reactions.mjs'
import { parseTaskNumber } from './task-numbers.mjs'
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'
import * as z from 'zod/v4'

export const mcpVersion = '0.3.0'

const ACTIVE_LANES = ['inbox', 'backlog', 'todo', 'doing', 'done']
const ALL_LANES = [...ACTIVE_LANES, 'archive']
const SPRINT_LANES = new Set(['todo', 'doing', 'done'])
const SEARCH_STOP_WORDS = new Set([
  'а', 'без', 'в', 'для', 'до', 'задача', 'задачи', 'задачу', 'и', 'из', 'или', 'к', 'как',
  'на', 'над', 'не', 'новая', 'нового', 'новое', 'новой', 'новую', 'о', 'по', 'про', 'с',
  'со', 'то', 'у', 'что', 'это', 'the', 'a', 'an', 'and', 'for', 'from', 'in', 'of', 'on',
  'or', 'task', 'to', 'with',
])

const taskReference = z.union([z.string().trim().min(1), z.number().int().positive().max(Number.MAX_SAFE_INTEGER)]).describe('Номер задачи: #123, 123 или прежний полный id')
const taskTitle = z.string().trim().min(1).max(180)
  .refine(title => title.replace(/\p{Default_Ignorable_Code_Point}/gu, '').trim(), 'Введите название задачи')
const taskDescription = z.string().max(8000).describe(
  'Обычный текст или Markdown: заголовки, **жирный**, *курсив*, ***жирный курсив***, ссылки, списки, чек-листы, таблицы и изображения. Для загружаемой картинки используй ![Подпись](attachment:key) и передай файл в inlineImages. При правке сохраняй ссылки на прежние изображения.',
)
const imageMime = z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const maxInlineImageBytes = 2 * 1024 * 1024
const attachmentMarkdown = new MarkdownManager({ extensions: [] }).instance
const inlineImages = z.array(z.object({
  key: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).describe('Уникальный ключ из ссылки ![Подпись](attachment:key)'),
  name: z.string().trim().min(1).max(255),
  mime: imageMime,
  base64: z.base64().min(4).max(4 * Math.ceil(maxInlineImageBytes / 3)).describe('Содержимое файла в Base64 без префикса data:'),
})).max(10).optional().describe('Новые изображения PNG, JPEG, WebP или GIF. До 2 МиБ суммарно за запрос. Для каждого нужна ссылка в description.')

const INSTRUCTIONS = `Для работы с колонками вызови list_columns и передай columnId в update_task. Для выполнения задачи передай lane=done и нужный спринт. Для целей недели используй get_sprint и set_week_goal. Если пользователь указал #123, используй этот номер в taskId без поиска по названию. Номера доступны в поле number и reference результатов. search_tasks с query="#123" возвращает точную задачу, включая архив. Для переноса в архив вызови update_task с lane="archive", для возврата — с lane="backlog" или другим рабочим статусом. Перед первым созданием задачи в каждом чате выясни у пользователя имя исполнителя по умолчанию и сохрани его в контексте разговора. При создании задачи всегда передавай assigneeName: явное имя из запроса имеет приоритет, иначе используй имя по умолчанию. Общий токен не является личностью пользователя. Перед КАЖДЫМ create_task обязательно вызови search_tasks: ищи не только дубли, но и родительские инициативы, задачи про тот же продукт или проблему и возможные зависимости. Пользователь не обязан отдельно просить о связях. Сравни заголовки и описания найденных задач, передай осмысленно связанные точные id в relatedTaskIds и кратко объясни решение в relationDecision. Пустой relatedTaskIds допустим только когда после поиска действительно нет содержательно связанной задачи; отсутствие явной просьбы о связи не является причиной оставить его пустым. Без отдельного подтверждения не удаляй задачи, не закрывай спринт и не меняй роли.`

function normalize(value) {
  return String(value ?? '')
    .trim()
    .toLocaleLowerCase('ru-RU')
    .replaceAll('ё', 'е')
}

function searchTokens(value) {
  return normalize(value)
    .replace(/[^a-zа-я0-9]+/giu, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1 && !SEARCH_STOP_WORDS.has(token))
}

function tokenMatch(left, right) {
  if (left === right) return 1
  if (left.length < 4 || right.length < 4) return 0
  const shortest = Math.min(left.length, right.length)
  let prefix = 0
  while (prefix < shortest && left[prefix] === right[prefix]) prefix += 1
  return prefix >= 4 && prefix / shortest >= 0.65 ? 0.72 : 0
}

function bestTokenMatch(queryToken, tokens) {
  let best = 0
  for (const token of tokens) {
    const match = tokenMatch(queryToken, token)
    if (match === 1) return match
    best = Math.max(best, match)
  }
  return best
}

function searchRelevance(item, query) {
  const queryTokens = [...new Set(searchTokens(query))]
  if (!queryTokens.length) return { score: 0, matchedTerms: [] }

  const titleTokens = searchTokens(item.title)
  const bodyTokens = searchTokens(item.body)
  const matchedTerms = []
  let score = 0

  for (const queryToken of queryTokens) {
    const titleMatch = bestTokenMatch(queryToken, titleTokens)
    const bodyMatch = bestTokenMatch(queryToken, bodyTokens)
    if (!titleMatch && !bodyMatch) continue
    matchedTerms.push(queryToken)
    score += titleMatch * 4 + bodyMatch * 1.5
  }

  const normalizedQuery = normalize(query)
  const searchable = normalize(`${item.title} ${item.body}`)
  if (normalizedQuery.length > 3 && searchable.includes(normalizedQuery)) score += 8
  score += matchedTerms.length > 1 ? matchedTerms.length * 0.75 : 0

  return { score: Math.round(score * 100) / 100, matchedTerms }
}

function mondayInTimeZone(timeZone, offsetWeeks = 0) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  const utc = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day))
  const day = new Date(utc).getUTCDay()
  const monday = utc - ((day + 6) % 7) * 86_400_000 + offsetWeeks * 7 * 86_400_000
  return new Date(monday).toISOString().slice(0, 10)
}

function findMember(state, name) {
  if (name === null) return null
  const needle = normalize(name)
  if (!needle) throw new Error('Укажите имя исполнителя из команды или null для задачи без исполнителя')

  const byId = state.members.find(member => normalize(member.id) === needle)
  if (byId) return byId
  const exact = state.members.filter(member => normalize(member.name) === needle)
  if (exact.length === 1) return exact[0]

  const partial = state.members.filter((member) => normalize(member.name).includes(needle))
  if (partial.length === 1) return partial[0]
  const names = state.members.map((member) => member.name).join(', ')
  throw new Error(`Не удалось однозначно найти исполнителя «${name}». Участники: ${names}`)
}

function ensureSprint(state, id) {
  if (!state.sprints.some((sprint) => sprint.id === id)) {
    state.sprints.push({
      id,
      weekStart: id,
      goal: '',
      goalClosed: false,
      closed: false,
    })
  }
  return id
}

const requestIdSchema = z.string().trim().min(8).max(120).describe('Уникальный идентификатор операции. При повторе запроса передай тот же идентификатор.')
const sprintSchema = z.string().describe('current, next или дата понедельника YYYY-MM-DD')
const columnSchema = z.string().trim().min(1).describe('ID колонки раздела «Задачи» из list_columns.')
const scoreFields = {
  scores: z.record(z.string(), z.number()).optional().describe('Изменить оценки по ID критериев из get_context. 0 снимает оценку. Остальные оценки сохраняются.'),
  priorityScore: z.number().min(0).max(10).nullable().optional().describe('Единый приоритет 0–10. null возвращает расчёт по критериям. Не передавай вместе с scores.'),
}

function weekId(requested, timeZone) {
  if (requested === 'current') return mondayInTimeZone(timeZone)
  if (requested === 'next') return mondayInTimeZone(timeZone, 1)
  if (!isSprintWeek(requested)) throw new Error('Неделя должна быть current, next или датой понедельника YYYY-MM-DD')
  return requested
}

function criteriaFor(state) {
  return isLegacyCriteria(state.criteria) ? DEFAULT_CRITERIA : state.criteria
}

function applyScores(state, item, input) {
  if (input.scores !== undefined) {
    if (input.priorityScore !== undefined) throw new Error('Выберите единую оценку или оценки по критериям')
    if (!Object.keys(input.scores).length && input.taskId !== undefined) throw new Error('Передайте оценки по критериям, 0 снимает оценку')
    const criteria = new Map(criteriaFor(state).map(criterion => [criterion.id, criterion]))
    for (const [id, value] of Object.entries(input.scores)) {
      const criterion = criteria.get(id)
      if (!criterion) throw new Error(`Критерий оценки «${id}» не найден`)
      const ticks = value / criterion.step
      if (value < 0 || value > criterion.max || Math.abs(ticks - Math.round(ticks)) > 1e-8) {
        throw new Error(`Оценка «${criterion.name}» должна быть от 0 до ${criterion.max} с шагом ${criterion.step}`)
      }
      if (value === 0) delete item.scores[id]
      else item.scores[id] = value
    }
    delete item.priorityScore
  } else if (input.priorityScore === null) delete item.priorityScore
  else if (input.priorityScore !== undefined) item.priorityScore = input.priorityScore
}

function columnsOf(state) {
  return orderedMatrixStages(boardColumns(state))
}

function requireColumn(state, id) {
  const column = columnsOf(state).find(stage => stage.id === id)
  if (!column) throw new Error('Колонка не найдена. Обновите список через list_columns.')
  return column
}

function columnOf(state, item) {
  if (!['inbox', 'backlog'].includes(item.lane)) return null
  const id = item.lane === 'inbox' ? 'inbox' : backlogBucket(item, criteriaFor(state))
  return columnsOf(state).find(stage => stage.id === id)?.id ?? 'unassigned'
}

function placeTask(state, item, input, timeZone) {
  if (input.columnId === undefined && input.lane === undefined && input.sprint === undefined) return
  let lane = input.lane ?? item.lane
  if (input.columnId !== undefined) {
    const column = requireColumn(state, input.columnId)
    lane = column.id === 'inbox' ? 'inbox' : 'backlog'
    if (input.lane !== undefined && input.lane !== lane) throw new Error('Статус не соответствует выбранной колонке')
    item.matrixBucket = ['inbox', 'unassigned'].includes(column.id) ? null : column.id
    item.placedWithoutScore = item.matrixBucket !== null
  }
  if (input.sprint !== undefined && !SPRINT_LANES.has(lane)) throw new Error('Для недели укажите статус todo, doing или done')
  const sprintId = SPRINT_LANES.has(lane)
    ? (input.sprint === undefined && item.sprintId && SPRINT_LANES.has(item.lane)
        ? item.sprintId : ensureSprint(state, weekId(input.sprint ?? 'current', timeZone)))
    : null
  if (sprintId && state.sprints.some(sprint => sprint.id === sprintId && sprint.closed)) {
    throw new Error('Выберите открытый спринт')
  }
  item.lane = lane
  item.sprintId = sprintId
  item.archivedAt = lane === 'archive' ? (item.archivedAt ?? Date.now()) : null
  const columnId = columnOf(state, item)
  for (const [id, order] of Object.entries(state.matrixCardOrder ?? {})) {
    if (id !== columnId && order.includes(item.id)) state.matrixCardOrder[id] = order.filter(task => task !== item.id)
  }
  for (const sprint of state.sprints) {
    for (const [key, order] of Object.entries(sprint.cardOrder ?? {})) {
      if ((key !== lane || sprint.id !== sprintId) && order.includes(item.id)) sprint.cardOrder[key] = order.filter(task => task !== item.id)
    }
  }
}

function goalsOf(sprint) {
  const texts = readGoalTexts(sprint)
  const flags = goalFlags(sprint, texts)
  return texts.map((text, index) => ({
    position: index + 1, text, done: flags[index],
    icon: (sprint.goalResultDetails?.[index] ?? defaultGoalDetails).icon,
  }))
}

function sprintView(state, sprint, currentWeek) {
  const counts = { todo: 0, doing: 0, done: 0 }
  for (const item of state.items) {
    if (item.sprintId === sprint.id && SPRINT_LANES.has(item.lane)) counts[item.lane]++
  }
  return {
    id: sprint.id, weekStart: sprint.weekStart, closed: sprint.closed,
    goals: goalsOf(sprint), goalClosed: sprint.goalClosed, counts,
    roles: sprint.roles && Object.keys(sprint.roles).length ? sprint.roles : sprint.id === currentWeek ? state.roles : {},
  }
}

function sprintTasks(state, sprint, lanes) {
  const members = new Map(state.members.map(member => [member.id, member.name]))
  return lanes.flatMap(lane => {
    const order = new Map((sprint.cardOrder?.[lane] ?? []).map((id, index) => [id, index]))
    return state.items.filter(item => item.sprintId === sprint.id && item.lane === lane)
      .sort((a, b) => (order.get(a.id) ?? order.size) - (order.get(b.id) ?? order.size))
      .map(item => ({
        id: item.id, number: item.number, title: item.title, lane,
        assigneeName: members.get(item.assigneeId) ?? null,
      }))
  })
}

function validateTaskId(state, reference, label = 'Задача') {
  const number = parseTaskNumber(reference)
  const item = state.items.find((candidate) => number !== null ? candidate.number === number : candidate.id === reference)
  if (!item) throw new Error(`${label} «${reference}» не найдена`)
  return item
}

function validateRelations(state, taskId, references) {
  const ids = (references ?? []).map((reference) => validateTaskId(state, reference, 'Связанная задача').id)
  return [...new Set(ids)].filter((id) => id !== taskId)
}

function matchesImageHeader(mime, bytes) {
  switch (mime) {
    case 'image/png': return bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
    case 'image/jpeg': return bytes.subarray(0, 3).toString('hex') === 'ffd8ff'
    case 'image/webp': return bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP'
    case 'image/gif': return ['GIF87a', 'GIF89a'].includes(bytes.toString('latin1', 0, 6))
  }
}

function prepareTaskDescription(description, images = []) {
  if (!images.length && !description.includes('attachment:')) return { body: description, attachments: [] }
  const pending = new Map()
  let totalBytes = 0
  for (const { key, name, mime, base64 } of images) {
    if (pending.has(key)) throw new Error(`Ключ изображения «${key}» указан дважды`)
    totalBytes += Buffer.byteLength(base64, 'base64')
    if (totalBytes > maxInlineImageBytes) throw new Error('Суммарный размер изображений превышает 2 МиБ')
    if (!matchesImageHeader(mime, Buffer.from(base64, 'base64'))) {
      throw new Error(`Файл «${name}» не соответствует типу ${mime}`)
    }
    pending.set(key, { id: randomUUID(), name, mime, dataUrl: `data:${mime};base64,${base64}` })
  }
  // Give each occurrence its own URL so examples inside code stay untouched.
  const prefix = `attachment:${randomUUID()}:`
  const pattern = /attachment:([A-Za-z0-9_-]+)/g
  const keys = []
  const marked = description.replace(pattern, (_, key) => prefix + (keys.push(key) - 1))
  const used = new Set()
  const replacements = new Map()
  attachmentMarkdown.walkTokens(attachmentMarkdown.lexer(marked), token => {
    if (token.type !== 'image' || !token.href.startsWith('attachment:')) return
    const key = token.href.startsWith(prefix) ? keys[token.href.slice(prefix.length)] : undefined
    if (!key) throw new Error('Некорректная ссылка на изображение в description')
    const attachment = pending.get(key)
    if (!attachment) throw new Error(`Не передан файл для изображения «${key}»`)
    used.add(key)
    replacements.set(token.href, attachmentUrl(attachment.id))
  })
  if (used.size !== pending.size) throw new Error('Для каждого изображения нужна ссылка ![Подпись](attachment:key) в description')
  let index = 0
  const body = description.replace(pattern, match => replacements.get(prefix + index++) ?? match)
  if (!taskDescription.safeParse(body).success) throw new Error('Описание со ссылками на изображения превышает 8000 символов')
  return { body, attachments: [...pending.values()] }
}

function attachmentView({ id, name, mime }) {
  return { id, name, mime, url: attachmentUrl(id) }
}

function taskView(state, item, publicUrl) {
  const assignee = state.members.find((member) => member.id === item.assigneeId)
  return {
    id: item.id,
    number: item.number,
    reference: `#${item.number}`,
    archivedAt: item.archivedAt,
    title: item.title,
    description: item.body,
    attachments: (item.attachments ?? []).map(attachmentView),
    lane: item.lane,
    sprintId: item.sprintId,
    assignee: assignee ? { id: assignee.id, name: assignee.name } : null,
    parentId: item.parentId,
    relatedTaskIds: item.relatedIds ?? [],
    columnId: columnOf(state, item),
    scores: item.scores ?? {},
    priorityScore: item.priorityScore ?? null,
    score: item.priorityScore ?? criteriaScore(item.scores, criteriaFor(state)),
    createdVia: item.createdVia ?? null,
    url: publicUrl,
  }
}

function toolResult(value, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    isError,
  }
}

function safeTool(handler) {
  return async (args) => {
    try {
      return toolResult(await handler(args))
    } catch (error) {
      return toolResult({ error: error instanceof Error ? error.message : String(error) }, true)
    }
  }
}

export function createFunbanMcpHandler({ repository, reactions, publicUrl, timeZone = 'Europe/Moscow' }) {
  return createMcpHandler(
    ({ authInfo }) => {
      const actor = authInfo?.extra?.actor ?? null
      const mcpMemberId = authInfo?.extra?.memberId
      const server = new McpServer(
        { name: 'funban', version: mcpVersion },
        { instructions: INSTRUCTIONS },
      )
      registerTelegramReactions(server, reactions, safeTool)

      const readBoard = async () => {
        const state = await repository.read()
        if (!state) throw new Error('Доска Funban ещё не создана')
        return state
      }

      server.registerTool('list_columns', {
        title: 'Колонки задач',
        description: 'Колонки раздела «Задачи» в порядке доски. Используй id в columnId при создании и переносе задач.',
        annotations: { readOnlyHint: true },
      }, safeTool(async () => ({ columns: columnsOf(await readBoard()) })))

      server.registerTool('create_column', {
        title: 'Создать колонку задач',
        description: 'Добавить колонку в конец раздела «Задачи». Статусы спринта остаются прежними.',
        inputSchema: z.object({
          requestId: requestIdSchema,
          title: taskTitle.refine(title => title.length <= 80, 'Максимум 80 символов'),
          icon: z.enum(['inbox', 'todo', 'done', 'search', 'settings', 'context', 'doing', 'calendar', 'team',
            'fork', 'flag', 'target', 'lightbulb', 'flask', 'tag']).default('flag'),
          color: z.enum(['neutral', 'blue', 'green', 'purple', 'amber', 'rose']).default('neutral'),
        }),
        annotations: { destructiveHint: false, idempotentHint: true },
      }, safeTool(async ({ requestId, title, icon, color }) =>
        repository.mutate({ action: 'create_column', requestId, actor, mcpMemberId }, state => {
          const columns = columnsOf(state)
          if (columns.some(column => normalize(column.title) === normalize(title))) {
            throw new Error('Такая колонка уже есть. Получите её ID через list_columns.')
          }
          const column = { id: `stage-${randomUUID()}`, title, icon, color }
          Object.assign(state, boardColumns(state))
          state.matrixStages = [...state.matrixStages, column]
          return { state, result: { column } }
        }),
      ))

      server.registerTool('list_sprints', {
        title: 'Спринты Funban',
        description: 'Сохранённые недели, цели, роли и число задач по статусам, включая закрытые недели.',
        annotations: { readOnlyHint: true },
      }, safeTool(async () => {
        const state = await readBoard()
        const currentWeek = mondayInTimeZone(timeZone)
        return {
          currentWeek, nextWeek: mondayInTimeZone(timeZone, 1),
          sprints: [...state.sprints].sort((a, b) => b.id.localeCompare(a.id)).map(sprint => sprintView(state, sprint, currentWeek)),
        }
      }))

      server.registerTool('get_sprint', {
        title: 'Спринт и цели недели',
        description: 'Получить цели и все задачи спринта по порядку доски, включая выполненные. Несохранённая неделя возвращается пустой.',
        inputSchema: z.object({ sprint: sprintSchema.default('current') }),
        annotations: { readOnlyHint: true },
      }, safeTool(async ({ sprint }) => {
        const state = await readBoard()
        const id = weekId(sprint, timeZone)
        const entry = state.sprints.find(item => item.id === id)
        const week = entry ?? { id, weekStart: id, closed: false, goal: '', goalClosed: false }
        return { ...sprintView(state, week, mondayInTimeZone(timeZone)), exists: Boolean(entry), tasks: sprintTasks(state, week, ['todo', 'doing', 'done']) }
      }))

      server.registerTool('set_week_goal', {
        title: 'Поставить или отметить цель недели',
        description: 'Без position добавляет цель. С position меняет её текст, значок или отметку. done=true выполняет, false снимает отметку. Сначала вызови get_sprint.',
        inputSchema: z.object({
          requestId: requestIdSchema,
          sprint: sprintSchema.default('current'),
          position: z.number().int().min(1).max(maxResults).optional().describe('Номер существующей цели из get_sprint'),
          expectedText: z.string().optional().describe('Текущий текст для защиты от одновременной правки'),
          text: z.string().trim().min(1).max(2000).optional(),
          icon: z.enum(['briefcase', 'palette', 'lightbulb', 'glasses', 'target', 'binoculars', 'compass', 'flask', 'flag', 'tag']).optional(),
          done: z.boolean().optional(),
        }),
        annotations: { destructiveHint: false, idempotentHint: true },
      }, safeTool(async ({ requestId, sprint, position, text, expectedText, icon, done }) =>
        repository.mutate({ action: 'set_week_goal', requestId, actor, mcpMemberId }, state => {
          const id = ensureSprint(state, weekId(sprint, timeZone))
          const week = state.sprints.find(entry => entry.id === id)
          if (week.closed) throw new Error('Спринт закрыт')
          const texts = readGoalTexts(week)
          const index = position === undefined ? texts.length : position - 1
          if (position !== undefined && index >= texts.length) throw new Error('Цель не найдена. Для добавления не передавайте position.')
          if (index >= maxResults) throw new Error('В неделе уже три цели')
          if (expectedText !== undefined && expectedText !== texts[index]) throw new Error('Цель изменилась. Обновите данные через get_sprint.')
          if (position === undefined && !text) throw new Error('Для новой цели нужен текст')
          if (text === undefined && done === undefined && !icon) throw new Error('Не передано ни одного изменения')
          if (text !== undefined || icon) {
            Object.assign(week, changeGoalText(week, index, text ?? texts[index], icon ? { icon } : undefined))
          }
          if (done !== undefined && goalFlags(week)[index] !== done) Object.assign(week, toggleGoal(week, index))
          return { state, result: { sprintId: id, goals: goalsOf(week), goalClosed: week.goalClosed } }
        }),
      ))

      server.registerTool('get_task', {
        title: 'Задача по номеру',
        description: 'Прочитать задачу по #номеру или ID, включая её статус, колонку, оценки, описание и ссылки на вложения.',
        inputSchema: z.object({ taskId: taskReference }),
        annotations: { readOnlyHint: true },
      }, safeTool(async ({ taskId }) => {
        const state = await readBoard()
        return { task: taskView(state, validateTaskId(state, taskId), publicUrl) }
      }))

      server.registerTool('list_tasks', {
        title: 'Список задач',
        description: 'Страницы задач, включая архив. Можно выбрать статус, колонку раздела «Задачи» или неделю спринта. Полная карточка через get_task.',
        inputSchema: z.object({
          lane: z.enum(ALL_LANES).optional(), columnId: columnSchema.optional(), sprint: sprintSchema.optional(),
          limit: z.number().int().min(1).max(100).default(50), offset: z.number().int().min(0).default(0),
        }),
        annotations: { readOnlyHint: true },
      }, safeTool(async ({ lane, columnId, sprint, limit, offset }) => {
        const state = await readBoard()
        if (columnId) requireColumn(state, columnId)
        const week = sprint === undefined ? null : weekId(sprint, timeZone)
        const items = state.items.filter(item => (!lane || item.lane === lane) &&
          (!week || (item.sprintId === week && SPRINT_LANES.has(item.lane))) &&
          (!columnId || columnOf(state, item) === columnId))
        const tasks = items.slice(offset, offset + limit).map(item => {
          const { id, reference, number, title, lane, sprintId, columnId, assignee, score } = taskView(state, item, publicUrl)
          return { id, reference, number, title, lane, sprintId, columnId, assignee, score }
        })
        return { tasks, total: items.length, nextOffset: offset + limit < items.length ? offset + limit : null }
      }))

      server.registerTool(
        'get_context',
        {
          title: 'Контекст Funban',
          description: 'Получить участников, недели, критерии оценки и правила постановки задач.',
          annotations: { readOnlyHint: true },
        },
        safeTool(async () => {
          const state = await readBoard()
          return {
            currentWeek: mondayInTimeZone(timeZone),
            nextWeek: mondayInTimeZone(timeZone, 1),
            members: state.members.map(({ id, name }) => ({ id, name })),
            columns: columnsOf(state),
            criteria: criteriaFor(state).map(({ id, name, hint, max, step, invert, weight }) => ({
              id,
              name,
              hint,
              max,
              step,
              invert,
              weight,
            })),
            lanes: {
              inbox: 'Новая идея без разбора',
              backlog: 'Задача для дальнейшей приоритизации',
              todo: 'Запланировано в спринт',
              doing: 'В работе',
              done: 'Готово',
              archive: 'Архив; задачи можно искать и возвращать в работу',
            },
            taskReferenceRule: 'Используй короткий номер #123 в taskId, parentId и relatedTaskIds. Полный id также поддерживается. Для архива: update_task(lane: archive); для возврата: lane: backlog.',
            defaultAssigneeRule:
              'Возьми имя по умолчанию из текущего чата. Явно указанный в задаче участник имеет приоритет.',
            relationRule:
              'Перед каждой новой задачей ищи дубли, родительские инициативы и смысловые зависимости. Связи добавляй по найденным id, даже если пользователь не попросил об этом явно.',
          }
        }),
      )

      server.registerTool(
        'list_sprint_tasks',
        {
          title: 'Открытые задачи текущего спринта',
          description: 'Полный список задач в работе и запланированных на текущую неделю в порядке доски.',
          annotations: { readOnlyHint: true },
        },
        safeTool(async () => {
          const state = await readBoard()
          const sprintId = mondayInTimeZone(timeZone)
          const sprint = state.sprints.find((entry) => entry.id === sprintId)
          if (!sprint || sprint.closed) return { sprintId, tasks: [] }
          const tasks = sprintTasks(state, sprint, ['doing', 'todo'])
          return { sprintId, tasks }
        }),
      )

      server.registerTool(
        'search_tasks',
        {
          title: 'Поиск задач Funban',
          description:
            'Обязательный шаг перед create_task: найти дубли, родительские инициативы и смысловые зависимости. Поиск ранжирует совпадения по ключевым словам и возвращает точные id с причиной совпадения; если результатов мало, повтори с другим ключевым понятием.',
          inputSchema: z.object({
            query: z.string().max(300).default('').describe('Точный номер #123 / 123, полный id или слова из заголовка и описания; архив тоже включён'),
            lane: z.enum(ALL_LANES).optional().describe('Ограничить поиск одной колонкой'),
            limit: z.number().int().min(1).max(50).default(10),
          }),
          annotations: { readOnlyHint: true },
        },
        safeTool(async ({ query, lane, limit }) => {
          const state = await readBoard()
          const needle = normalize(query)
          const number = parseTaskNumber(query)
          const exactId = state.items.some((item) => item.id === query.trim())
          return state.items
            .filter((item) => number !== null ? item.number === number : !exactId || item.id === query.trim())
            .filter((item) => !lane || item.lane === lane)
            .map((item) => ({ item, ...(number !== null || exactId ? { score: 1000, matchedTerms: [query.trim()] } : searchRelevance(item, query)) }))
            .filter(({ score }) => !needle || score > 0)
            .sort((left, right) => right.score - left.score || right.item.createdAt - left.item.createdAt)
            .slice(0, limit)
            .map(({ item, score, matchedTerms }) => ({
              ...taskView(state, item, publicUrl),
              match: needle ? { score, matchedTerms } : null,
            }))
        }),
      )

      server.registerTool(
        'get_task_image',
        {
          title: 'Получить изображение задачи',
          description: 'Прочитать PNG, JPEG, WebP или GIF, сохранённый в задаче. attachmentId — id из массива attachments в результате search_tasks.',
          inputSchema: z.object({ taskId: taskReference, attachmentId: z.string().min(1) }),
          annotations: { readOnlyHint: true },
        },
        async ({ taskId, attachmentId }) => {
          try {
            const state = await repository.read()
            if (!state) throw new Error('Доска Funban ещё не создана')
            const item = validateTaskId(state, taskId)
            const attachment = (item.attachments ?? []).find(({ id }) => id === attachmentId)
            const image = decodeImageDataUrl(attachment?.dataUrl)
            if (!image || !imageMime.safeParse(image.mime).success) throw new Error('Изображение не найдено в задаче')
            return {
              content: [
                { type: 'text', text: JSON.stringify(attachmentView(attachment)) },
                { type: 'image', data: image.body.toString('base64'), mimeType: image.mime },
              ],
            }
          } catch (error) {
            return toolResult({ error: error instanceof Error ? error.message : String(error) }, true)
          }
        },
      )

      server.registerTool(
        'create_task',
        {
          title: 'Создать задачу в Funban',
          description:
            'Создать задачу после обязательного смыслового поиска через search_tasks. Не жди просьбы пользователя о связях: сам найди релевантные задачи, передай их id и опиши решение. assigneeName всегда передавай явно.',
          inputSchema: z.object({
            requestId: z
              .string()
              .min(8)
              .max(120)
              .describe('Уникальный id пользовательского запроса; при повторе используй тот же id'),
            title: taskTitle,
            description: taskDescription.default(''),
            inlineImages,
            lane: z.enum(ACTIVE_LANES).optional(),
            columnId: columnSchema.optional(),
            sprint: z
              .string()
              .optional()
              .describe('Для todo/doing/done: current, next или понедельник YYYY-MM-DD'),
            assigneeName: z
              .string()
              .nullable()
              .describe('Явный исполнитель или исполнитель по умолчанию из текущего чата; null — без исполнителя'),
            parentId: taskReference.nullable().default(null),
            relatedTaskIds: z
              .array(taskReference)
              .max(20)
              .describe('Точные id осмысленно связанных задач из результатов search_tasks; [] только если подходящих задач нет'),
            relationSearchQueries: z
              .array(z.string().trim().min(2).max(300))
              .min(1)
              .max(5)
              .describe('Запросы, которые реально были выполнены через search_tasks перед созданием'),
            relationDecision: z
              .string()
              .trim()
              .min(10)
              .max(1200)
              .describe('Почему выбраны эти связи или почему после поиска связей действительно не найдено'),
            ...scoreFields,
          }),
          annotations: { destructiveHint: false, idempotentHint: true },
        },
        safeTool(async (input) =>
          repository.mutate(
            { action: 'create_task', requestId: input.requestId, actor, mcpMemberId },
            (state) => {
              const assignee = findMember(state, input.assigneeName)
              const parent = input.parentId ? validateTaskId(state, input.parentId, 'Родительская задача') : null
              const id = randomUUID()
              const relatedIds = validateRelations(state, id, input.relatedTaskIds)
              const relationDecision = normalize(input.relationDecision)
              if (
                !relatedIds.length &&
                /(связ.{0,35}не (?:был[аио]? )?указан|не просил.{0,20}связ|не было.{0,20}запрос.{0,20}связ)/u.test(relationDecision)
              ) {
                throw new Error(
                  'Отсутствие явной просьбы пользователя не является причиной не ставить связи. Выполни search_tasks, проанализируй найденные задачи и повтори create_task.',
                )
              }
              const { body, attachments } = prepareTaskDescription(input.description, input.inlineImages)
              const now = Date.now()
              const item = {
                id,
                title: input.title,
                body,
                lane: 'inbox',
                sprintId: null,
                parentId: parent?.id ?? null,
                relatedIds,
                assigneeId: assignee?.id ?? null,
                authorId: mcpMemberId === undefined ? actor?.id ?? null : mcpMemberId,
                scores: {},
                attachments,
                stickers: [],
                createdVia: 'agent',
                createdAt: now,
                archivedAt: null,
              }
              applyScores(state, item, input)
              placeTask(state, item, input, timeZone)
              if (actor && !state.actors?.some(existing => existing.id === actor.id)) {
                state.actors = withActor(state.actors, actor)
              }
              state.items.unshift(item)
              for (const relatedId of relatedIds) {
                const related = validateTaskId(state, relatedId)
                related.relatedIds = [...new Set([...(related.relatedIds ?? []), id])]
              }
              return {
                state,
                touchedIds: [id, ...relatedIds],
                result: {
                  task: taskView(state, item, publicUrl),
                  relationAnalysis: {
                    queries: input.relationSearchQueries,
                    decision: input.relationDecision,
                  },
                },
              }
            },
          ),
        ),
      )

      server.registerTool(
        'update_task',
        {
          title: 'Обновить задачу в Funban',
          description: 'Изменить задачу по номеру или ID. columnId переносит в колонку задач. lane=todo/doing/done задаёт статус спринта, done отмечает выполнение, todo возвращает в план. lane=archive переносит в архив.',
          inputSchema: z.object({
            requestId: z.string().min(8).max(120),
            taskId: taskReference,
            requireOpenInCurrentSprint: z.boolean().optional().describe('Отклонить изменение, если задача уже не открыта в текущем спринте.'),
            title: taskTitle.optional(),
            description: taskDescription.optional(),
            inlineImages,
            lane: z.enum(ALL_LANES).optional(),
            columnId: columnSchema.optional(),
            sprint: sprintSchema.optional(),
            assigneeName: z.string().nullable().optional(),
            ...scoreFields,
          }),
          annotations: { destructiveHint: false, idempotentHint: true },
        },
        safeTool(async (input) =>
          repository.mutate(
            { action: 'update_task', requestId: input.requestId, actor, mcpMemberId },
            (state) => {
              const item = validateTaskId(state, input.taskId)
              if (input.requireOpenInCurrentSprint && (
                !['todo', 'doing'].includes(item.lane) || item.sprintId !== mondayInTimeZone(timeZone) ||
                !state.sprints.some((sprint) => sprint.id === item.sprintId && !sprint.closed)
              )) throw new Error('Задача больше не открыта в текущем спринте')
              const hasChange = ['title', 'description', 'lane', 'columnId', 'sprint', 'assigneeName', 'scores', 'priorityScore'].some(
                (key) => Object.hasOwn(input, key),
              ) || Boolean(input.inlineImages?.length)
              if (!hasChange) throw new Error('Не передано ни одного изменения')

              if (input.title !== undefined) item.title = input.title
              if (input.description !== undefined || input.inlineImages?.length) {
                const { body, attachments } = prepareTaskDescription(input.description ?? '', input.inlineImages)
                item.body = body
                item.attachments.push(...attachments)
              }
              if (input.assigneeName !== undefined) {
                item.assigneeId = findMember(state, input.assigneeName)?.id ?? null
              }
              applyScores(state, item, input)
              placeTask(state, item, input, timeZone)

              return {
                state,
                touchedIds: [item.id],
                result: { task: taskView(state, item, publicUrl) },
              }
            },
          ),
        ),
      )

      server.registerTool(
        'link_tasks',
        {
          title: 'Связать задачи в Funban',
          description:
            'Добавить двусторонние связи между задачами, включая архив. Принимает номера #123 / 123 и прежние полные id.',
          inputSchema: z.object({
            requestId: z.string().min(8).max(120),
            taskId: taskReference,
            relatedTaskIds: z.array(taskReference).min(1).max(20),
          }),
          annotations: { destructiveHint: false, idempotentHint: true },
        },
        safeTool(async ({ requestId, taskId, relatedTaskIds }) =>
          repository.mutate({ action: 'link_tasks', requestId, actor, mcpMemberId }, (state) => {
            const item = validateTaskId(state, taskId)
            const relatedIds = validateRelations(state, item.id, relatedTaskIds)
            item.relatedIds = [...new Set([...(item.relatedIds ?? []), ...relatedIds])]
            for (const relatedId of relatedIds) {
              const related = validateTaskId(state, relatedId)
              related.relatedIds = [...new Set([...(related.relatedIds ?? []), item.id])]
            }
            return {
              state,
              touchedIds: [item.id, ...relatedIds],
              result: { task: taskView(state, item, publicUrl) },
            }
          }),
        ),
      )

      return server
    },
    { responseMode: 'json' },
  )
}
