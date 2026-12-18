import fs from 'node:fs'
import path from 'node:path'
import { restoreAttachmentData } from './state-transport.mjs'
import { attributeChanges } from './portal-auth.mjs'
import { assignTaskNumbers } from './task-numbers.mjs'

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return fallback
    throw new Error(`Не удалось прочитать данные Funban: ${error.message}`, { cause: error })
  }
}

function writeAtomic(file, body) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, body)
  fs.renameSync(tmp, file)
}

export function isSprintWeek(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value && date.getUTCDay() === 1
}

function assertState(state) {
  const invalid = () => { throw new Error('Некорректный формат состояния Funban') }
  if (!state || typeof state !== 'object' || !Number.isFinite(state.updatedAt)) invalid()
  for (const key of ['members', 'criteria', 'sprints', 'items', 'comments']) {
    if (!Array.isArray(state[key])) invalid()
    const ids = new Set()
    for (const entry of state[key]) {
      if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string' || !entry.id || ids.has(entry.id)) invalid()
      ids.add(entry.id)
    }
  }
  const members = new Set(state.members.map((entry) => entry.id))
  const actors = new Set(members)
  if (state.actors !== undefined && !Array.isArray(state.actors)) invalid()
  for (const actor of state.actors ?? []) {
    if (!actor || typeof actor.id !== 'string' || !actor.id.startsWith('portal:') || actors.has(actor.id) ||
        typeof actor.name !== 'string' || !actor.name.trim() || actor.name.length > 200) invalid()
    actors.add(actor.id)
  }
  const sprints = new Set(state.sprints.map((entry) => entry.id))
  const items = new Set(state.items.map((entry) => entry.id))
  if (!members.size || !state.roles || typeof state.roles !== 'object' || Array.isArray(state.roles)) invalid()
  if (state.roleSettings !== undefined) {
    if (!Array.isArray(state.roleSettings)) invalid()
    const ids = new Set()
    for (const role of state.roleSettings) {
      if (!role || typeof role.id !== 'string' || !role.id.trim() || ids.has(role.id) ||
          typeof role.name !== 'string' || !role.name.trim() || typeof role.icon !== 'string' ||
          (role.hint !== undefined && typeof role.hint !== 'string')) invalid()
      ids.add(role.id)
    }
  }
  if (state.inboxColumnMigrated !== undefined && typeof state.inboxColumnMigrated !== 'boolean') invalid()
  if (state.matrixStages !== undefined) {
    if (!Array.isArray(state.matrixStages)) invalid()
    const ids = new Set()
    for (const stage of state.matrixStages) {
      if (!stage || typeof stage.id !== 'string' || !/^[a-z0-9-]+$/.test(stage.id) || ids.has(stage.id) ||
          typeof stage.title !== 'string' || !stage.title.trim() || stage.title.length > 80 ||
          typeof stage.icon !== 'string' || typeof stage.color !== 'string') invalid()
      ids.add(stage.id)
    }
  }
  if (state.matrixStageOrder !== undefined && (!Array.isArray(state.matrixStageOrder) ||
      state.matrixStageOrder.some(id => typeof id !== 'string') ||
      new Set(state.matrixStageOrder).size !== state.matrixStageOrder.length)) invalid()
  if (state.matrixCardOrder !== undefined) {
    if (!state.matrixCardOrder || typeof state.matrixCardOrder !== 'object' || Array.isArray(state.matrixCardOrder)) invalid()
    for (const [lane, ids] of Object.entries(state.matrixCardOrder)) {
      if (!/^[a-z0-9-]+$/.test(lane) || !Array.isArray(ids) ||
          ids.some(id => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length) invalid()
    }
  }
  for (const member of state.members) {
    if (typeof member.name !== 'string' || typeof member.role !== 'string' || typeof member.avatar !== 'string') invalid()
  }
  for (const sprint of state.sprints) {
    if (typeof sprint.goal !== 'string' || typeof sprint.weekStart !== 'string' ||
        !isSprintWeek(sprint.id) || sprint.weekStart !== sprint.id ||
        typeof sprint.goalClosed !== 'boolean' || typeof sprint.closed !== 'boolean') invalid()
    if (sprint.additionalGoalResults !== undefined && (
      !Array.isArray(sprint.additionalGoalResults) || sprint.additionalGoalResults.length > 2 ||
      sprint.additionalGoalResults.some(result => typeof result !== 'string' || !result.trim())
    )) invalid()
    const resultCount = Number(Boolean(sprint.goal.trim())) + (sprint.additionalGoalResults?.length ?? 0)
    if (sprint.goalResultDetails !== undefined && (
      !Array.isArray(sprint.goalResultDetails) || sprint.goalResultDetails.length !== resultCount ||
      sprint.goalResultDetails.some(detail => detail !== null &&
        (!detail || typeof detail.icon !== 'string'))
    )) invalid()
    if (sprint.goalResultDone !== undefined) {
      const flags = sprint.goalResultDone
      if (!Array.isArray(flags) || !resultCount || flags.length !== resultCount ||
          flags.some(value => typeof value !== 'boolean') || sprint.goalClosed !== flags.every(Boolean)) invalid()
    }
    if (sprint.cardOrder !== undefined) {
      if (!sprint.cardOrder || typeof sprint.cardOrder !== 'object' || Array.isArray(sprint.cardOrder)) invalid()
      for (const [lane, ids] of Object.entries(sprint.cardOrder)) {
        if (!['todo', 'doing', 'done'].includes(lane) || !Array.isArray(ids) ||
            ids.some(id => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length) invalid()
      }
    }
  }
  for (const criterion of state.criteria) {
    if (typeof criterion.name !== 'string' || typeof criterion.hint !== 'string' ||
        typeof criterion.invert !== 'boolean' || !Number.isFinite(criterion.weight) ||
        !Number.isFinite(criterion.max) || criterion.max <= 0 ||
        !Number.isFinite(criterion.step) || criterion.step <= 0) invalid()
  }
  const attachmentIds = new Set()
  for (const item of state.items) {
    if ((item.number !== undefined && (!Number.isSafeInteger(item.number) || item.number < 1)) ||
      !['inbox', 'backlog', 'todo', 'doing', 'done', 'archive'].includes(item.lane) ||
      (item.priorityScore !== undefined && (!Number.isFinite(item.priorityScore) || item.priorityScore < 0 || item.priorityScore > 10)) ||
      typeof item.title !== 'string' || typeof item.body !== 'string' ||
      !Array.isArray(item.attachments) || !Array.isArray(item.stickers) ||
      !Array.isArray(item.relatedIds) || !item.scores || typeof item.scores !== 'object' || Array.isArray(item.scores) ||
      Object.values(item.scores).some((score) => !Number.isFinite(score)) || !Number.isFinite(item.createdAt) ||
      (item.archivedAt != null && !Number.isFinite(item.archivedAt)) ||
      (item.parentId != null && !items.has(item.parentId)) ||
      (item.sprintId != null && !sprints.has(item.sprintId)) ||
      (item.assigneeId != null && !members.has(item.assigneeId)) ||
      (item.authorId != null && !actors.has(item.authorId)) ||
      (['todo', 'doing', 'done'].includes(item.lane) && !item.sprintId) ||
      item.relatedIds.some((id) => !items.has(id) || id === item.id)) invalid()
    for (const attachment of item.attachments) {
      if (!attachment || typeof attachment.id !== 'string' || !attachment.id || attachmentIds.has(attachment.id) ||
          typeof attachment.name !== 'string' || typeof attachment.mime !== 'string' ||
          typeof attachment.dataUrl !== 'string' ||
          !(attachment.dataUrl.startsWith('/api/attachments/') || /^data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,/i.test(attachment.dataUrl))) invalid()
      attachmentIds.add(attachment.id)
    }
    for (const sticker of item.stickers) {
      if (!sticker || typeof sticker.id !== 'string' || typeof sticker.sticker !== 'string' ||
          !actors.has(sticker.by) || !['x', 'y', 'rot', 'scale'].every((key) => Number.isFinite(sticker[key]))) invalid()
    }
  }
  const parents = new Map(state.items.map((item) => [item.id, item.parentId]))
  const visited = new Set()
  for (const item of state.items) {
    const chain = new Set()
    let id = item.id
    while (id && !visited.has(id)) {
      if (chain.has(id)) invalid()
      chain.add(id)
      id = parents.get(id)
    }
    for (const ancestor of chain) visited.add(ancestor)
  }
  for (const comment of state.comments) if (!items.has(comment.itemId) || !actors.has(comment.authorId) || typeof comment.text !== 'string' || !Number.isFinite(comment.createdAt)) invalid()
}

function conflict(message, currentUpdatedAt) {
  const error = new Error(message)
  error.statusCode = 409
  error.currentUpdatedAt = Number(currentUpdatedAt) || 0
  return error
}

function assertSafeReplacement(previous, incoming, deletedRoots = []) {
  if (incoming.matrixStages && !incoming.matrixStages.some(stage => stage.id === 'unassigned') &&
      (previous?.matrixStages?.some(stage => stage.id === 'unassigned') ?? true)) {
    throw Object.assign(new Error('Нельзя удалить колонку для возврата задач из спринта.'), { statusCode: 422 })
  }
  if (!previous?.items?.length) return
  const incomingIds = new Set(incoming.items.map((item) => item.id))
  const removedCount = previous.items.reduce(
    (count, item) => count + (incomingIds.has(item.id) ? 0 : 1),
    0,
  )
  const removed = previous.items.filter((item) => !incomingIds.has(item.id))
  const removedIds = new Set(removed.map((item) => item.id))
  const roots = removed.filter((item) => !item.parentId || !removedIds.has(item.parentId))
  const confirmed = new Set(deletedRoots)
  const isExplicitDeletion = roots.length > 0 && roots.every((item) => confirmed.has(item.id))
  if (!isExplicitDeletion && ((incoming.items.length === 0 && previous.items.length > 0) || removedCount > 5)) {
    throw conflict(
      `Защита Funban отклонила массовое удаление ${removedCount} задач`,
      previous.updatedAt,
    )
  }
}

function nextVersion(previous, incoming) {
  void incoming
  return Math.max(
    Date.now(),
    Number(previous?.updatedAt ?? 0) + 1,
  )
}

function trimRequests(requests) {
  return Object.fromEntries(
    Object.entries(requests)
      .sort(([, left], [, right]) => Number(right.at) - Number(left.at))
      .slice(0, 1000),
  )
}

// Run before opening the board. Keep the pre-upgrade files independent of future writes.
export function snapshotBeforeUpgrade(stateFile) {
  const source = path.dirname(stateFile)
  const name = path.basename(stateFile)
  const destination = path.join(source, '.before-funban-mcp-0.3')
  if (!fs.existsSync(stateFile)) throw new Error('На рабочем томе отсутствует файл доски Funban')
  assertState(readJson(stateFile))
  if (fs.existsSync(destination)) {
    assertState(readJson(path.join(destination, name)))
    return destination
  }

  const temporary = fs.mkdtempSync(destination + '-')
  function copyVerified(from, to) {
    const info = fs.lstatSync(from)
    if (info.isDirectory()) {
      fs.mkdirSync(to, { mode: 0o700 })
      for (const entry of fs.readdirSync(from)) copyVerified(path.join(from, entry), path.join(to, entry))
      return
    }
    if (!info.isFile()) throw new Error('Неожиданный тип файла на томе Funban')
    const bytes = fs.readFileSync(from)
    fs.writeFileSync(to, bytes, { flag: 'wx', mode: 0o600, flush: true })
    if (!fs.readFileSync(to).equals(bytes)) throw new Error('Не удалось проверить резервную копию Funban')
  }
  try {
    for (const entry of fs.readdirSync(source)) {
      if (entry === name || entry.startsWith(name + '.')) copyVerified(path.join(source, entry), path.join(temporary, entry))
    }
    assertState(readJson(path.join(temporary, name)))
    fs.renameSync(temporary, destination)
    return destination
  } catch (error) {
    fs.rmSync(temporary, { recursive: true, force: true })
    throw error
  }
}

export function createStateRepository(stateFile, { onChange = () => {} } = {}) {
  const metadataFile = `${stateFile}.mcp.json`
  const auditFile = `${stateFile}.audit.jsonl`
  let queue = Promise.resolve()
  let cachedState

  function exclusive(operation) {
    const run = queue.then(operation, operation)
    queue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  function readState() {
    if (cachedState !== undefined) return cachedState
    if (!fs.existsSync(stateFile)) {
      cachedState = null
      return null
    }
    const state = readJson(stateFile, undefined)
    assertState(state)
    const original = JSON.stringify(state)
    const metadata = readMetadata(state)
    if (assignTaskNumbers(state, metadata, { trustStoredNumbers: true })) {
      // Keep a private, one-time copy of the legacy board before migration.
      try { fs.writeFileSync(`${stateFile}.before-task-numbers.json`, original, { flag: 'wx', mode: 0o600 }) }
      catch (error) { if (error.code !== 'EEXIST') throw error }
      state._funbanMetadata = metadata
      state.updatedAt = nextVersion(state)
      assertState(state)
      writeState(state)
    }
    cachedState = state
    return state
  }

  function writeState(state) {
    writeAtomic(stateFile, JSON.stringify(state))
    cachedState = state
  }

  function notify(previous, next) {
    try { Promise.resolve(onChange(previous, next)).catch(() => {}) } catch {}
  }

  function readMetadata(state) {
    const metadata = state._funbanMetadata ?? readJson(metadataFile, { touchedAt: {}, requests: {} })
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata) ||
        (metadata.requests && (typeof metadata.requests !== 'object' || Array.isArray(metadata.requests))) ||
        (metadata.actorRequests && (typeof metadata.actorRequests !== 'object' || Array.isArray(metadata.actorRequests))) ||
        (metadata.touchedAt && (typeof metadata.touchedAt !== 'object' || Array.isArray(metadata.touchedAt)))) {
      throw new Error('Некорректные метаданные Funban')
    }
    return structuredClone(metadata)
  }

  return {
    read() {
      return exclusive(() => readState())
    },

    readIfVersion(version) {
      return exclusive(() => {
        const state = readState()
        if (state && Number(state.updatedAt) === Number(version)) return null
        return state
      })
    },

    replace(rawBody, baseVersion, deletedRoots = [], actor = null) {
      return exclusive(() => {
        const previous = readState()
        let incoming = JSON.parse(rawBody)
        assertState(incoming)
        // Older board clients can save an unrelated edit without sending matrix settings.
        for (const key of ['matrixStages', 'matrixStageOrder', 'matrixCardOrder', 'inboxColumnMigrated']) {
          if (previous?.[key] !== undefined && incoming[key] === undefined) incoming[key] = previous[key]
        }
        incoming = attributeChanges(previous, incoming, actor)
        // Only the authenticated confirmation endpoint can create a review receipt.
        const decisions = new Map((previous?.items ?? []).map(item => [item.id, item.trendwatchDecision]))
        const reviews = new Map((previous?.items ?? []).map(item => [item.id, item.priorityReview]))
        for (const item of incoming.items) {
          delete item.priorityReview
          if (reviews.get(item.id)) item.priorityReview = structuredClone(reviews.get(item.id))
          delete item.trendwatchDecision
          if (decisions.get(item.id)) item.trendwatchDecision = decisions.get(item.id)
        }
        assertState(incoming)

        if (previous && Number(baseVersion) !== Number(previous.updatedAt)) {
          throw conflict(
            'Доска изменилась после загрузки этой вкладки. Обновите данные и повторите действие.',
            previous.updatedAt,
          )
        }
        incoming = previous ? restoreAttachmentData(previous, incoming) : incoming
        assertSafeReplacement(previous, incoming, deletedRoots)
        delete incoming._funbanMetadata
        const metadata = readMetadata(previous ?? {})
        assignTaskNumbers(incoming, metadata)
        incoming._funbanMetadata = metadata
        assertState(incoming)

        incoming.updatedAt = nextVersion(previous, incoming)
        writeState(incoming)
        notify(previous, incoming)
        return { state: incoming, preservedIds: [] }
      })
    },

    mutate({ action, requestId, actor, mcpMemberId }, operation) {
      return exclusive(() => {
        const state = readState()
        if (!state) throw new Error('Доска Funban ещё не создана')
        if (mcpMemberId && !state.members.some(member => member.id === mcpMemberId)) {
          throw new Error('Участник, к которому привязан MCP-токен, больше не входит в команду.')
        }
        const metadata = readMetadata(state)

        const requestKey = requestId && actor
          ? JSON.stringify([actor.id, action, requestId, ...(mcpMemberId !== undefined ? [mcpMemberId] : [])])
          : requestId
        const requestBucket = actor ? 'actorRequests' : 'requests'
        const requests = metadata[requestBucket] ?? {}
        if (requestKey && Object.hasOwn(requests, requestKey)) {
          const result = structuredClone(requests[requestKey].result)
          const number = metadata.taskNumbers?.byId?.[result.task?.id]
          if (result.task && Number.isSafeInteger(number)) Object.assign(result.task, { number, reference: `#${number}` })
          return { ...result, deduplicated: true }
        }

        const outcome = operation(structuredClone(state))
        assignTaskNumbers(outcome.state, metadata)
        // Tool results are constructed before the server assigns a new number.
        if (outcome.result?.task?.id) {
          const task = outcome.state.items.find((item) => item.id === outcome.result.task.id)
          if (task) Object.assign(outcome.result.task, { number: task.number, reference: `#${task.number}` })
        }
        assertState(outcome.state)
        const version = nextVersion(state, outcome.state)
        outcome.state.updatedAt = version
        metadata.touchedAt ??= {}
        for (const id of outcome.touchedIds ?? []) metadata.touchedAt[id] = version
        const result = { ...outcome.result, updatedAt: version, deduplicated: false }
        metadata[requestBucket] = trimRequests(requestKey ? { ...requests, [requestKey]: { at: version, result } } : requests)
        outcome.state._funbanMetadata = metadata
        // Board data and request deduplication are committed together.
        writeState(outcome.state)
        // Keep the old sidecar for rollback compatibility; the state file is authoritative.
        try { writeAtomic(metadataFile, JSON.stringify(metadata)) } catch (error) { console.error('Funban metadata mirror failed:', error.message) }
        try {
          fs.appendFileSync(auditFile, `${JSON.stringify({
            at: new Date(version).toISOString(), action, requestId: requestId ?? null,
            ...(actor ? { actorId: actor.id } : {}),
            ...(mcpMemberId !== undefined ? { mcpMemberId } : {}),
            taskIds: outcome.touchedIds ?? [],
          })}\n`)
        } catch (error) { console.error('Funban audit log failed:', error.message) }

        notify(state, outcome.state)
        return result
      })
    },
  }
}
