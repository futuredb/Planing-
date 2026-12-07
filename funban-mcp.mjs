import { randomUUID } from 'node:crypto'
import { MarkdownManager } from '@tiptap/markdown'
import { isSprintWeek } from './state-repository.mjs'
import { withActor } from './portal-auth.mjs'
import { attachmentUrl, decodeImageDataUrl } from './state-transport.mjs'
import { registerTelegramReactions } from './telegram-reactions.mjs'
import { parseTaskNumber } from './task-numbers.mjs'
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'
import * as z from 'zod/v4'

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

const INSTRUCTIONS = `Если пользователь указал #123, используй этот номер в taskId без поиска по названию. Номера доступны в поле number и reference результатов. search_tasks с query="#123" возвращает точную задачу, включая архив. Для переноса в архив вызови update_task с lane="archive", для возврата — с lane="backlog" или другим рабочим статусом. Перед первым созданием задачи в каждом чате выясни у пользователя имя исполнителя по умолчанию и сохрани его в контексте разговора. При создании задачи всегда передавай assigneeName: явное имя из запроса имеет приоритет, иначе используй имя по умолчанию. Общий токен не является личностью пользователя. Перед КАЖДЫМ create_task обязательно вызови search_tasks: ищи не только дубли, но и родительские инициативы, задачи про тот же продукт или проблему и возможные зависимости. Пользователь не обязан отдельно просить о связях. Сравни заголовки и описания найденных задач, передай осмысленно связанные точные id в relatedTaskIds и кратко объясни решение в relationDecision. Пустой relatedTaskIds допустим только когда после поиска действительно нет содержательно связанной задачи; отсутствие явной просьбы о связи не является причиной оставить его пустым. Без отдельного подтверждения не удаляй задачи, не закрывай спринт и не меняй роли.`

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

function resolveSprint(state, lane, requested, timeZone) {
  if (!SPRINT_LANES.has(lane)) return null
  if (requested === undefined || requested === 'current') {
    return ensureSprint(state, mondayInTimeZone(timeZone))
  }
  if (requested === 'next') {
    return ensureSprint(state, mondayInTimeZone(timeZone, 1))
  }
  if (!isSprintWeek(requested)) {
    throw new Error('Неделя должна быть current, next или датой понедельника YYYY-MM-DD')
  }
  return ensureSprint(state, requested)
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

function validateScores(state, scores) {
  if (!scores) return {}
  const criteria = new Map(state.criteria.map((criterion) => [criterion.id, criterion]))
  for (const [id, value] of Object.entries(scores)) {
    const criterion = criteria.get(id)
    if (!criterion) throw new Error(`Критерий оценки «${id}» не найден`)
    if (value < 0 || value > criterion.max) {
      throw new Error(`Оценка «${criterion.name}» должна быть от 0 до ${criterion.max}`)
    }
  }
  return scores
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
    scores: item.scores ?? {},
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
        { name: 'funban', version: '0.2.0' },
        { instructions: INSTRUCTIONS },
      )
      registerTelegramReactions(server, reactions, safeTool)

      server.registerTool(
        'get_context',
        {
          title: 'Контекст Funban',
          description: 'Получить участников, недели, критерии оценки и правила постановки задач.',
          annotations: { readOnlyHint: true },
        },
        safeTool(async () => {
          const state = await repository.read()
          if (!state) throw new Error('Доска Funban ещё не создана')
          return {
            currentWeek: mondayInTimeZone(timeZone),
            nextWeek: mondayInTimeZone(timeZone, 1),
            members: state.members.map(({ id, name }) => ({ id, name })),
            criteria: state.criteria.map(({ id, name, hint, max, step, invert, weight }) => ({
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
          const state = await repository.read()
          if (!state) throw new Error('Доска Funban ещё не создана')
          const sprintId = mondayInTimeZone(timeZone)
          const sprint = state.sprints.find((entry) => entry.id === sprintId)
          if (!sprint || sprint.closed) return { sprintId, tasks: [] }
          const members = new Map(state.members.map((member) => [member.id, member.name]))
          const tasks = ['doing', 'todo'].flatMap((lane) => {
            const order = new Map((sprint.cardOrder?.[lane] ?? []).map((id, index) => [id, index]))
            return state.items.filter((item) => item.sprintId === sprintId && item.lane === lane)
              .sort((a, b) => (order.get(a.id) ?? order.size) - (order.get(b.id) ?? order.size))
              .map((item) => ({
                id: item.id, number: item.number, title: item.title, lane,
                assigneeName: members.get(item.assigneeId) ?? null,
              }))
          })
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
          const state = await repository.read()
          if (!state) throw new Error('Доска Funban ещё не создана')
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
            lane: z.enum(ACTIVE_LANES).default('inbox'),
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
            scores: z.record(z.string(), z.number()).optional(),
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
              const sprintId = resolveSprint(state, input.lane, input.sprint, timeZone)
              if (state.sprints.some(sprint => sprint.id === sprintId && sprint.closed)) {
                throw new Error('Выберите открытый спринт для новой задачи')
              }
              const now = Date.now()
              const item = {
                id,
                title: input.title,
                body,
                lane: input.lane,
                sprintId,
                parentId: parent?.id ?? null,
                relatedIds,
                assigneeId: assignee?.id ?? null,
                authorId: mcpMemberId === undefined ? actor?.id ?? null : mcpMemberId,
                scores: validateScores(state, input.scores),
                attachments,
                stickers: [],
                createdVia: 'agent',
                createdAt: now,
                archivedAt: null,
              }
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
          description: 'Обновить задачу по номеру #123 / 123 или полному id. lane=archive переносит в архив; другой статус возвращает из архива. Не удаляет задачи.',
          inputSchema: z.object({
            requestId: z.string().min(8).max(120),
            taskId: taskReference,
            requireOpenInCurrentSprint: z.boolean().optional().describe('Отклонить изменение, если задача уже не открыта в текущем спринте.'),
            title: taskTitle.optional(),
            description: taskDescription.optional(),
            inlineImages,
            lane: z.enum(ALL_LANES).optional(),
            sprint: z.string().optional(),
            assigneeName: z.string().nullable().optional(),
            scores: z.record(z.string(), z.number()).optional(),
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
              const hasChange = ['title', 'description', 'lane', 'sprint', 'assigneeName', 'scores'].some(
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
              if (input.scores !== undefined) item.scores = validateScores(state, input.scores)
              if (input.lane !== undefined) item.lane = input.lane
              if (input.lane !== undefined || input.sprint !== undefined) {
                const keepExistingSprint =
                  SPRINT_LANES.has(item.lane) && input.sprint === undefined && item.sprintId
                item.sprintId = keepExistingSprint
                  ? item.sprintId
                  : resolveSprint(state, item.lane, input.sprint, timeZone)
              }
              item.archivedAt = item.lane === 'archive' ? (item.archivedAt ?? Date.now()) : null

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
