import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { createStateRepository, snapshotBeforeUpgrade } from '../state-repository.mjs'
import { restoreAttachmentData, stateForClient } from '../state-transport.mjs'
import { createTelegramReactions } from '../telegram-reactions.mjs'
import { createMcpTokenStore, maxTokenLifetimeMinutes } from '../mcp-token-store.mjs'
import { startMockPortal } from './mock-portal.mjs'

const fetch = (url, init = {}) => globalThis.fetch(url, { ...init, headers: { Cookie: 'funban_preview_session=lily', ...init.headers } })

const sharedToken = 'test-shared-token'

function fixture() {
  return {
    updatedAt: 1_000,
    members: [
      { id: 'm1', name: 'Лиля', role: '', avatar: '' },
      { id: 'm2', name: 'Ваня', role: '', avatar: '' },
    ],
    currentMemberId: 'm1',
    roles: {},
    criteria: [
      {
        id: 'impact',
        name: 'Влияние',
        weight: 1,
        invert: false,
        hint: '',
        max: 5,
        step: 1,
      },
    ],
    sprints: [],
    items: [
      {
        id: 'existing-1',
        title: 'Проверить реквизиты',
        body: '',
        lane: 'backlog',
        sprintId: null,
        parentId: null,
        relatedIds: [],
        assigneeId: 'm2',
        authorId: 'm1',
        scores: {},
        attachments: [
          {
            id: 'pixel-1',
            name: 'pixel.png',
            mime: 'image/png',
            dataUrl:
              'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
          },
        ],
        stickers: [],
        createdAt: 900,
        archivedAt: null,
      },
      {
        id: 'existing-agent',
        title: 'Реализовать создание задач через Е-агентов',
        body: 'Научить Codex и Claude создавать задачи в Funban и расставлять между ними связи.',
        lane: 'backlog',
        sprintId: null,
        parentId: null,
        relatedIds: [],
        assigneeId: 'm1',
        authorId: 'm1',
        scores: {},
        attachments: [],
        stickers: [],
        createdAt: 850,
        archivedAt: null,
      },
    ],
    comments: [],
  }
}

async function freePort() {
  const socket = net.createServer()
  await new Promise((resolve, reject) => {
    socket.once('error', reject)
    socket.listen(0, '127.0.0.1', resolve)
  })
  const address = socket.address()
  const port = typeof address === 'object' && address ? address.port : 0
  await new Promise((resolve) => socket.close(resolve))
  return port
}

async function waitForServer(url, processLogs) {
  const deadline = Date.now() + 8_000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${url}api/health`)
      if (response.ok) return
    } catch {
      // The child process is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`Funban did not start:\n${processLogs.join('')}`)
}

function jsonResult(result) {
  const text = result.content.find((entry) => entry.type === 'text')?.text
  assert.ok(text, 'tool should return JSON text')
  return JSON.parse(text)
}

test('attachment transport keeps binary data in storage and sends only lazy URLs', () => {
  const stored = fixture()
  const client = stateForClient(stored)
  assert.equal(client.items[0].attachments[0].dataUrl, '/api/attachments/pixel-1')
  assert.ok(JSON.stringify(client).length < JSON.stringify(stored).length)
  assert.deepEqual(restoreAttachmentData(stored, client), stored)
})

test('personal MCP tokens stop authenticating after their expiry', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'funban-token-expiry-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const actor = { id: 'portal:test', name: 'Пользователь' }
  let time = Date.now()
  const store = createMcpTokenStore(path.join(directory, 'state.json'), () => time)
  const standard = store.issue(actor, 'Стандартный токен')
  const short = store.issue(actor, 'Токен на минуту', 'm1', 1)
  assert.equal(standard.expiresAt - standard.createdAt, 90 * 24 * 60 * 60_000)
  assert.equal(short.expiresAt - short.createdAt, 60_000)
  time = short.expiresAt - 1
  assert.deepEqual(store.authenticate(short.token)?.actor, actor)
  time = short.expiresAt
  assert.equal(store.authenticate(short.token), null)
  assert.deepEqual(store.list(actor.id).map(token => token.id), [standard.id])
  time = standard.expiresAt
  assert.equal(store.authenticate(standard.token), null)
  assert.deepEqual(store.list(actor.id), [])
})

async function startServer({ port, stateFile, portalUrl, token, snapshot = false }) {
  const processLogs = []
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      FUNBAN_PORTAL_IDENTITY_URL: portalUrl,
      PORT: String(port),
      FUNBAN_DATA: stateFile,
      FUNBAN_SNAPSHOT_BEFORE_MCP_03: snapshot ? '1' : '0',
      FUNBAN_MCP_TOKEN: token,
      FUNBAN_PUBLIC_URL: `http://127.0.0.1:${port}/`,
      FUNBAN_TRENDWATCH_ENABLED: '0',
      DASHBOARD_INGEST_URL: '',
      DASHBOARD_INGEST_TOKEN: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout.on('data', (chunk) => processLogs.push(chunk.toString()))
  child.stderr.on('data', (chunk) => processLogs.push(chunk.toString()))
  try { await waitForServer(`http://127.0.0.1:${port}/`, processLogs) } catch (error) {
    await stopServer(child)
    throw error
  }
  return child
}

async function stopServer(child) {
  if (child.exitCode !== null || child.signalCode !== null) return
  child.kill('SIGTERM')
  await new Promise(resolve => child.once('exit', resolve))
}

test('personal tokens are private, persistent, attributed and revocable without a shared token', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'funban-personal-mcp-'))
  const stateFile = path.join(directory, 'state.json')
  fs.writeFileSync(stateFile, JSON.stringify(fixture()))
  const port = await freePort()
  const url = `http://127.0.0.1:${port}/`
  const portal = await startMockPortal()
  const clients = []
  let child
  t.after(async () => {
    await Promise.allSettled(clients.map(client => client.close()))
    if (child) await stopServer(child)
    await portal.close()
    fs.rmSync(directory, { recursive: true, force: true })
  })

  const start = () => startServer({ port, stateFile, portalUrl: portal.url, token: '' })
  child = await start()

  const request = (session, endpoint = 'api/mcp/tokens', init = {}) => globalThis.fetch(url + endpoint, {
    ...init,
    headers: { ...(session ? { Cookie: `funban_preview_session=${session}` } : {}), ...init.headers },
  })
  const issueOptionsFor = (memberId, lifetimeMinutes) => ({
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Codex', memberId, lifetimeMinutes }),
  })
  const issueOptions = issueOptionsFor('m2')
  assert.equal((await request(null, undefined, issueOptions)).status, 401)
  assert.equal((await request('lily', undefined, {
    ...issueOptions, headers: { ...issueOptions.headers, Origin: 'https://other.invalid' },
  })).status, 403)
  assert.equal((await request('lily', undefined, { ...issueOptions, headers: { 'Content-Type': 'text/plain' } })).status, 415)
  const withoutMember = await request('lily', undefined, issueOptionsFor(undefined))
  assert.equal(withoutMember.status, 422)
  assert.match((await withoutMember.json()).error, /Обновите страницу Funban/)
  for (const invalidMember of ['unknown', 'portal:preview-ivan']) {
    assert.equal((await request('lily', undefined, issueOptionsFor(invalidMember))).status, 422)
  }
  for (const duration of [null, 0, 1.5, '15', maxTokenLifetimeMinutes + 1]) {
    assert.equal((await request('lily', undefined, issueOptionsFor('m2', duration))).status, 422)
  }
  assert.deepEqual(await request('lily').then(response => response.json()), { tokens: [], memberIds: ['m1', 'm2'] })
  assert.equal((await request(null, 'mcp')).status, 401)

  const expired = createMcpTokenStore(stateFile, () => Date.now() - 120_000)
    .issue({ id: 'portal:preview-lily', name: 'Лиля' }, 'Просроченный токен', 'm2', 1)
  assert.equal((await request(null, 'mcp', { headers: { Authorization: `Bearer ${expired.token}` } })).status, 401)

  async function issue(session, memberId, lifetimeMinutes) {
    const response = await request(session, undefined, issueOptionsFor(memberId, lifetimeMinutes))
    assert.equal(response.status, 201)
    assert.match(response.headers.get('cache-control'), /no-store/)
    const issued = await response.json()
    assert.equal(/^fbm_[\da-f-]+\.[A-Za-z0-9_-]{43}$/.test(issued.token), true)
    assert.equal(issued.memberId, memberId)
    assert.equal(issued.name, 'Codex')
    assert.equal(issued.expiresAt - issued.createdAt, (lifetimeMinutes ?? maxTokenLifetimeMinutes) * 60_000)
    return issued
  }

  const legacy = createMcpTokenStore(stateFile).issue({ id: 'portal:preview-lily', name: 'Лиля' }, 'Старый токен')
  const lily = await issue('lily', 'm2', 15)
  const lilyOther = await issue('lily', 'm1')
  const unassigned = await issue('lily', null, 24 * 60)
  const ivan = await issue('ivan', 'm2')
  const storedPath = `${stateFile}.mcp-tokens.json`
  const stored = fs.readFileSync(storedPath, 'utf8')
  assert.ok([lily, lilyOther, unassigned, ivan, legacy].every(({ token }) => !stored.includes(token)))
  const storedUnassigned = JSON.parse(stored).find(record => record.id === unassigned.id)
  assert.equal(storedUnassigned.unassignedAuthor, true)
  assert.equal(Object.hasOwn(storedUnassigned, 'memberId'), false)
  assert.equal(fs.statSync(storedPath).mode & 0o777, 0o600)
  const details = ({ id, name, createdAt, expiresAt, memberId }) => ({
    id, name, createdAt, expiresAt, ...(memberId !== undefined ? { memberId } : {}),
  })
  assert.deepEqual(await request('lily').then(response => response.json()), {
    tokens: [details(unassigned), details(lilyOther), details(lily), details(legacy)],
    memberIds: ['m1', 'm2'],
  })
  assert.equal((await request('ivan', `api/mcp/tokens/${lily.id}`, { method: 'DELETE' })).status, 404)

  await stopServer(child)
  child = await start()

  async function connect(token) {
    const client = new Client({ name: 'personal-token-tests', version: '1.0.0' })
    clients.push(client)
    await client.connect(new StreamableHTTPClientTransport(new URL('mcp', url), {
      requestInit: { headers: { Authorization: `Bearer ${token}`, 'X-Funban-Actor-Id': 'portal:untrusted' } },
    }))
    return client
  }

  const [lilyClient, lilyOtherClient, ivanClient, legacyClient, unassignedClient] = await Promise.all(
    [lily, lilyOther, ivan, legacy, unassigned].map(({ token }) => connect(token)),
  )
  const createTask = (client, title) => client.callTool({
    name: 'create_task',
    arguments: {
      requestId: 'same-request-id', title, assigneeName: null, relatedTaskIds: [],
      relationSearchQueries: ['проверка токена'], relationDecision: 'В тестовой доске связи не найдены.',
    },
  }).then(jsonResult)
  const lilyTask = await createTask(lilyClient, 'Личная задача Лили')
  const lilyOtherTask = await createTask(lilyOtherClient, 'Задача от второго участника')
  const ivanTask = await createTask(ivanClient, 'Личная задача Вани')
  const legacyTask = await createTask(legacyClient, 'Задача со старым токеном')
  const unassignedTask = await createTask(unassignedClient, 'Задача от агента без автора')
  const retry = await createTask(lilyClient, 'Личная задача Лили')
  assert.equal(retry.task.id, lilyTask.task.id)
  assert.equal(new Set([lilyTask, lilyOtherTask, ivanTask, legacyTask, unassignedTask].map(({ task }) => task.id)).size, 5)
  const state = await request('lily', 'api/state').then(response => response.json())
  assert.equal(state.items.find(item => item.id === lilyTask.task.id)?.authorId, 'm2')
  assert.equal(state.items.find(item => item.id === lilyOtherTask.task.id)?.authorId, 'm1')
  assert.equal(state.items.find(item => item.id === ivanTask.task.id)?.authorId, 'm2')
  assert.equal(state.items.find(item => item.id === legacyTask.task.id)?.authorId, 'portal:preview-lily')
  assert.equal(state.items.find(item => item.id === unassignedTask.task.id)?.authorId, null)
  const audit = fs.readFileSync(`${stateFile}.audit.jsonl`, 'utf8').trim().split('\n').map(line => JSON.parse(line))
  const lilyAction = audit.find(entry => entry.taskIds.includes(lilyTask.task.id))
  assert.equal(lilyAction?.actorId, 'portal:preview-lily')
  assert.equal(lilyAction?.mcpMemberId, 'm2')
  const unassignedAction = audit.find(entry => entry.taskIds.includes(unassignedTask.task.id))
  assert.equal(unassignedAction?.actorId, 'portal:preview-lily')
  assert.equal(unassignedAction?.mcpMemberId, null)

  assert.equal((await request('lily', `api/mcp/tokens/${lily.id}`, { method: 'DELETE' })).status, 204)
  assert.deepEqual(await request('lily').then(response => response.json()), {
    tokens: [details(unassigned), details(lilyOther), details(legacy)],
    memberIds: ['m1', 'm2'],
  })
  const revoked = () => request(null, 'mcp', { headers: { Authorization: `Bearer ${lily.token}` } })
  assert.equal((await revoked()).status, 401)
  await stopServer(child)
  child = await start()
  assert.equal((await revoked()).status, 401)
  assert.ok((await (await connect(ivan.token)).listTools()).tools.some(tool => tool.name === 'get_context'))
})

test('MCP creates assigned linked tasks once and protects them from a stale tab', async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'funban-mcp-'))
  const stateFile = path.join(tempDir, 'state.json')
  const initialState = fixture()
  fs.writeFileSync(stateFile, JSON.stringify(initialState))
  const port = await freePort()
  const rootUrl = `http://127.0.0.1:${port}/`
  const portal = await startMockPortal()
  let child

  let client
  t.after(async () => {
    await client?.close()
    if (child) await stopServer(child)
    fs.rmSync(tempDir, { recursive: true, force: true })
    await portal.close()
  })

  child = await startServer({ port, stateFile, portalUrl: portal.url, token: sharedToken })

  const initialResponse = await fetch(`${rootUrl}api/state`)
  assert.equal(initialResponse.status, 200)
  assert.equal(initialResponse.headers.get('www-authenticate'), null)
  const initialPayload = await initialResponse.json()
  // New server-owned numbers and session metadata can outweigh a tiny fixture
  // image. Check the transport contract rather than the total JSON byte count.
  assert.ok(initialPayload.items.every((item) =>
    item.attachments.every((attachment) => attachment.dataUrl.startsWith('/api/attachments/')),
  ))
  assert.ok(initialPayload.items.every((item) => Number.isSafeInteger(item.number)))
  assert.equal(new Set(initialPayload.items.map((item) => item.number)).size, initialPayload.items.length)
  assert.equal(initialPayload.items.length, initialState.items.length)
  assert.equal(initialPayload.items[0].attachments[0].dataUrl, '/api/attachments/pixel-1')

  const attachmentResponse = await fetch(`${rootUrl}api/attachments/pixel-1`)
  assert.equal(attachmentResponse.status, 200)
  assert.equal(attachmentResponse.headers.get('content-type'), 'image/png')
  assert.ok((await attachmentResponse.arrayBuffer()).byteLength > 0)

  const unchangedState = await fetch(`${rootUrl}api/state?since=${initialPayload.updatedAt}`)
  assert.equal(unchangedState.status, 304)

  const moved = await fetch(`${rootUrl}api/items/existing-1/move`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lane: 'doing', sprintId: '2026-10-26', requestId: 'browser-move-001' }),
  })
  assert.equal(moved.status, 200)
  assert.equal((await moved.json()).lane, 'doing')
  const afterMove = await fetch(`${rootUrl}api/state`).then((response) => response.json())
  assert.equal(afterMove.items.find((item) => item.id === 'existing-1').lane, 'doing')
  assert.ok(
    fs.readFileSync(stateFile, 'utf8').includes('data:image/png;base64,'),
    'lazy attachment response must not replace stored image data',
  )

  const unauthorized = await fetch(`${rootUrl}mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  })
  assert.equal(unauthorized.status, 401)
  assert.equal(unauthorized.headers.get('www-authenticate'), 'Bearer')

  client = new Client({ name: 'funban-integration-test', version: '1.0.0' })
  const transport = new StreamableHTTPClientTransport(new URL(`${rootUrl}mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${sharedToken}` } },
  })
  await client.connect(transport)

  const tools = await client.listTools()
  assert.deepEqual(
    tools.tools.map((tool) => tool.name).sort(),
    ['create_column', 'create_task', 'get_context', 'get_sprint', 'get_task', 'get_task_image', 'get_telegram_reaction',
      'import_telegram_reaction', 'link_tasks', 'list_columns', 'list_sprint_tasks', 'list_sprints', 'list_tasks',
      'search_tasks', 'set_week_goal', 'update_task'],
  )

  const context = jsonResult(await client.callTool({ name: 'get_context', arguments: {} }))
  await t.test('Telegram imports are atomic and available in the authenticated website catalog', async () => {
    const customEmojiId = '5374136196349802790'
    const query = { name: 'get_telegram_reaction', arguments: { customEmojiId } }
    assert.deepEqual(jsonResult(await client.callTool(query)), { exists: false })
    const webpBase64 = 'UklGRhwAAABXRUJQVlA4TA8AAAAvB8ABAAdQwIj+ByKi/wEA'
    const args = { customEmojiId, emoji: '💚', webpBase64, needsRepainting: true }
    const invalid = await client.callTool({ name: 'import_telegram_reaction', arguments: { ...args, webpBase64: 'eA==' } })
    assert.equal(invalid.isError, true)
    assert.deepEqual(jsonResult(await client.callTool(query)), { exists: false })
    const write = () => client.callTool({ name: 'import_telegram_reaction', arguments: args })
    const outcomes = (await Promise.all([write(), write()])).map(r => jsonResult(r).status).sort()
    assert.deepEqual(outcomes, ['added', 'exists'])
    assert.deepEqual(jsonResult(await client.callTool(query)), { exists: true })
    const src = '/api/reactions/' + customEmojiId + '.webp'
    const records = [{ id: 'tg-' + customEmojiId, label: '💚', src, needsRepainting: true }]
    const response = await fetch(rootUrl + 'api/reactions')
    assert.deepEqual(await response.json(), { reactions: records })
    assert.deepEqual(await createTelegramReactions(stateFile).list(), records, 'new process can read the catalog from disk')
    assert.equal((await globalThis.fetch(rootUrl + 'api/reactions')).status, 401)
    assert.equal((await globalThis.fetch(new URL(src, rootUrl))).status, 401)
    const media = await fetch(new URL(src, rootUrl))
    assert.equal(media.headers.get('content-type'), 'image/webp')
    assert.deepEqual(Buffer.from(await media.arrayBuffer()), Buffer.from(webpBase64, 'base64'))
  })
  assert.deepEqual(context.members.map((member) => member.name), ['Лиля', 'Ваня'])
  assert.match(context.defaultAssigneeRule, /текущего чата/i)
  assert.match(context.relationRule, /отдельно|явно/i)

  const relationCandidates = jsonResult(
    await client.callTool({
      name: 'search_tasks',
      arguments: { query: 'Создавать задачи через Е-агентов из чата', limit: 10 },
    }),
  )
  assert.equal(relationCandidates[0].id, 'existing-agent')
  assert.ok(relationCandidates[0].match.matchedTerms.includes('создавать'))
  assert.ok(relationCandidates[0].match.matchedTerms.includes('агентов'))

  const rejectedMissingAnalysis = await client.callTool({
    name: 'create_task',
    arguments: {
      requestId: 'chat-request-rejected-001',
      title: 'Тестовая задача из другого чата',
      description: 'Проверяем обязательный анализ связей.',
      lane: 'backlog',
      assigneeName: 'Лиля',
      relatedTaskIds: [],
      relationSearchQueries: ['задачи через Е-агентов'],
      relationDecision: 'Связь не была указана в запросе пользователя.',
    },
  })
  assert.equal(rejectedMissingAnalysis.isError, true)
  assert.match(jsonResult(rejectedMissingAnalysis).error, /не является причиной/i)

  const request = {
    requestId: 'chat-request-001',
    title: 'Упростить новый онбординг',
    description: 'Описание сформировано из сообщения пользователя.',
    lane: 'todo',
    sprint: 'next',
    assigneeName: 'Лиля',
    relatedTaskIds: ['existing-agent'],
    relationSearchQueries: ['создание задач через Е-агентов', 'автоматизация онбординга'],
    relationDecision:
      'Связываю с инициативой про Е-агентов: новая задача проверяет этот способ постановки на сценарии онбординга.',
    scores: { impact: 4 },
  }
  const first = jsonResult(
    await client.callTool({ name: 'create_task', arguments: request }),
  )
  assert.equal(first.task.assignee.name, 'Лиля')
  assert.equal(first.task.createdVia, 'agent')
  assert.deepEqual(first.task.relatedTaskIds, ['existing-agent'])
  assert.deepEqual(first.relationAnalysis.queries, request.relationSearchQueries)
  assert.equal(first.deduplicated, false)

  const repeated = jsonResult(
    await client.callTool({ name: 'create_task', arguments: request }),
  )
  assert.equal(repeated.task.id, first.task.id)
  assert.equal(repeated.deduplicated, true)

  const found = jsonResult(
    await client.callTool({
      name: 'search_tasks',
      arguments: { query: 'онбординг', limit: 10 },
    }),
  )
  assert.equal(found.length, 1)
  assert.equal(found[0].id, first.task.id)

  const linked = jsonResult(
    await client.callTool({
      name: 'link_tasks',
      arguments: {
        requestId: 'link-request-001',
        taskId: first.task.id,
        relatedTaskIds: ['existing-1'],
      },
    }),
  )
  assert.ok(linked.task.relatedTaskIds.includes('existing-1'))

  const updated = jsonResult(
    await client.callTool({
      name: 'update_task',
      arguments: {
        requestId: 'update-request-001',
        taskId: first.task.id,
        assigneeName: 'Ваня',
        lane: 'doing',
      },
    }),
  )
  assert.equal(updated.task.assignee.name, 'Ваня')
  assert.equal(updated.task.sprintId, first.task.sprintId)

  const storedAfterMcp = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
  assert.equal(
    storedAfterMcp.items.filter((item) => item.id === first.task.id).length,
    1,
  )
  assert.equal(
    storedAfterMcp.items.find((item) => item.id === first.task.id).createdVia,
    'agent',
  )
  assert.ok(storedAfterMcp.items[0].relatedIds.includes('existing-1'))
  assert.ok(
    storedAfterMcp.items.find((item) => item.id === 'existing-1').relatedIds.includes(first.task.id),
  )
  assert.ok(
    storedAfterMcp.items.find((item) => item.id === 'existing-agent').relatedIds.includes(first.task.id),
  )

  const staleSave = await fetch(`${rootUrl}api/state`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-Funban-Base-Updated-At': String(initialState.updatedAt),
    },
    body: JSON.stringify(initialState),
  })
  assert.equal(staleSave.status, 409)

  const storedAfterStaleSave = await fetch(`${rootUrl}api/state`).then((response) =>
    response.json(),
  )
  assert.ok(storedAfterStaleSave.items.some((item) => item.id === first.task.id))
  assert.ok(
    storedAfterStaleSave.sprints.some((sprint) => sprint.id === first.task.sprintId),
  )

  const legacyTabSave = await fetch(`${rootUrl}api/state`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(initialState),
  })
  assert.equal(legacyTabSave.status, 409)
  const storedAfterLegacyTab = await fetch(`${rootUrl}api/state`).then((response) =>
    response.json(),
  )
  assert.ok(storedAfterLegacyTab.items.some((item) => item.id === first.task.id))

  const destructiveSave = await fetch(`${rootUrl}api/state`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-Funban-Base-Updated-At': String(storedAfterLegacyTab.updatedAt),
    },
    body: JSON.stringify({ ...storedAfterLegacyTab, items: [] }),
  })
  assert.equal(destructiveSave.status, 409)

  const afterRejectedWipe = await fetch(`${rootUrl}api/state`).then((response) =>
    response.json(),
  )
  assert.equal(afterRejectedWipe.items.length, storedAfterLegacyTab.items.length)

  const changedState = await fetch(
    `${rootUrl}api/state?since=${storedAfterLegacyTab.updatedAt}`,
  )
  assert.equal(changedState.status, 304)

  const taskId = first.task.reference
  const closeFromChat = (requestId) => client.callTool({
    name: 'update_task', arguments: { taskId, lane: 'done', requestId, requireOpenInCurrentSprint: true },
  })
  assert.equal((await closeFromChat('test-next-week-denied')).isError, true)
  const moveToCurrent = (requestId) => client.callTool({
    name: 'update_task', arguments: { taskId, lane: 'todo', sprint: 'current', requestId },
  })
  await moveToCurrent('test-current-week')
  const list = jsonResult(await client.callTool({ name: 'list_sprint_tasks', arguments: {} }))
  assert.equal(list.sprintId, context.currentWeek)
  assert.ok(list.tasks.some((task) => task.id === first.task.id && task.number === first.task.number))
  assert.equal(jsonResult(await closeFromChat('telegram-event-1')).task.lane, 'done')
  await moveToCurrent('test-reopen-task')
  assert.equal(jsonResult(await closeFromChat('telegram-event-1')).deduplicated, true)
  assert.equal(jsonResult(await closeFromChat('telegram-event-2')).deduplicated, false)
  assert.equal((await closeFromChat('telegram-event-3')).isError, true)

  await t.test('Markdown and inline images round-trip through MCP and the board API', async () => {
    const original = initialState.items[0].attachments[0]
    const base64 = original.dataUrl.split(',')[1]
    const image = { key: 'preview', name: 'Макет.png', mime: 'image/png', base64 }
    const example = '`![Пример](attachment:preview)`'
    const description = '## План\n\n***Проверить форму***\n\n![Макет](<attachment:preview>)\n\n- [ ] Сверить текст\n\n' + example
    const create = (overrides = {}) => client.callTool({ name: 'create_task', arguments: {
      ...request, requestId: 'formatted-task-001', title: 'Пробный макет', description, inlineImages: [image], ...overrides,
    } })
    const invalid = await create({ inlineImages: [{ ...image, mime: 'image/gif' }] })
    assert.equal(invalid.isError, true)
    assert.equal((await create({ inlineImages: [] })).isError, true)
    const created = jsonResult(await create()).task
    const [storedImage] = created.attachments
    assert.equal(created.description, description.replace('attachment:preview', storedImage.url))
    assert.ok(created.description.endsWith(example))
    assert.deepEqual(storedImage, { id: storedImage.id, name: image.name, mime: image.mime, url: `/api/attachments/${storedImage.id}` })
    assert.deepEqual(jsonResult(await create()).task.attachments, [storedImage])
    assert.equal((await fetch(new URL(storedImage.url, rootUrl))).headers.get('content-type'), 'image/png')

    const download = (taskId, attachmentId = storedImage.id) => client.callTool({
      name: 'get_task_image', arguments: { taskId, attachmentId },
    })
    assert.deepEqual((await download(created.reference)).content[1], { type: 'image', data: base64, mimeType: 'image/png' })
    assert.equal((await download('existing-1')).isError, true)
    assert.deepEqual((await download('existing-1', original.id)).content[1].data, base64)

    const update = (changes) => client.callTool({
      name: 'update_task', arguments: { taskId: created.reference, requestId: 'formatted-update-001', ...changes },
    })
    assert.equal((await update({ description: created.description, inlineImages: [image] })).isError, true)
    const updated = jsonResult(await update({
      description: created.description.replace('- [ ]', '- [x]') + '\n\n![Детали](attachment:details)',
      inlineImages: [{ ...image, key: 'details', name: 'Детали.png' }],
    })).task
    assert.deepEqual(updated.attachments[0], storedImage)
    assert.equal(updated.attachments.length, 2)
    assert.ok(updated.description.endsWith(`![Детали](${updated.attachments[1].url})`))
    const [found] = jsonResult(await client.callTool({ name: 'search_tasks', arguments: { query: created.reference } }))
    assert.equal(found.description, updated.description)
    assert.deepEqual(found.attachments, updated.attachments)

    const board = await fetch(`${rootUrl}api/state`).then(response => response.json())
    const item = board.items.find(item => item.id === created.id)
    assert.equal(item.body, updated.description)
    assert.deepEqual(item.attachments.map(({ dataUrl }) => dataUrl), updated.attachments.map(({ url }) => url))
    assert.deepEqual((await fetch(new URL(updated.attachments[1].url, rootUrl))).headers.get('content-type'), 'image/png')
    assert.equal(board.items.find(item => item.id === 'existing-agent').body, initialState.items[1].body)
  })

  await t.test('bad task inputs leave the board intact, and concurrent retries create one task', async () => {
    const board = await fetch(`${rootUrl}api/state`).then(response => response.json())
    const closedWeek = '2026-02-02'
    board.sprints.push({ id: closedWeek, weekStart: closedWeek, goal: '', goalClosed: false, closed: true })
    board.members.push({ ...board.members[0], id: 'm3' })
    board.items.find(item => item.id === 'existing-agent').body = 'слово '.repeat(150_000)
    const save = await fetch(`${rootUrl}api/state`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Funban-Base-Updated-At': String(board.updatedAt) },
      body: JSON.stringify(board),
    })
    assert.equal(save.status, 200)
    const { updatedAt } = await save.json()
    const search = await client.callTool({ name: 'search_tasks', arguments: { query: 'реквизиты' } })
    assert.equal(search.isError, false)
    assert.equal(jsonResult(search)[0].id, 'existing-1')
    const create = (overrides = {}) => client.callTool({ name: 'create_task', arguments: {
      ...request, requestId: 'edge-create-retry', title: 'Проверка повтора', assigneeName: null, ...overrides,
    } })
    for (const [label, overrides] of [
      ['невидимое название', { title: ' \u200b ' }],
      ['одинаковые имена участников', { assigneeName: 'Лиля' }],
      ['несуществующий исполнитель', { assigneeName: 'Нет такого имени' }],
      ['непонедельник', { sprint: '2026-02-03' }],
      ['закрытый спринт', { sprint: closedWeek }],
      ['пустая неделя вместо отсутствующего поля', { sprint: '' }],
      ['неизвестный родитель', { parentId: 'missing-parent' }],
      ['оценка выше максимальной', { scores: { impact: 6 } }],
    ]) {
      assert.equal((await create(overrides)).isError, true, label)
    }
    const unchanged = await fetch(`${rootUrl}api/state`).then(response => response.json())
    assert.equal(unchanged.updatedAt, updatedAt)
    assert.equal(unchanged.items.length, board.items.length)

    const outcomes = (await Promise.all([create({ assigneeName: 'm1' }), create({ assigneeName: 'm1' })])).map(jsonResult)
    assert.deepEqual(outcomes.map(result => result.deduplicated).sort(), [false, true])
    assert.equal(outcomes[0].task.id, outcomes[1].task.id)
    assert.equal(outcomes[0].task.assignee.id, 'm1')
    const persisted = await fetch(`${rootUrl}api/state`).then(response => response.json())
    assert.equal(persisted.items.filter(item => item.title === 'Проверка повтора').length, 1)
  })

  await t.test('sprint reminders include the entire current sprint in board order', async () => {
    const board = await fetch(`${rootUrl}api/state`).then((response) => response.json())
    const makeTasks = (sprintId, count) => Array.from({ length: count }, (_, index) => ({
      ...initialState.items[1], id: `task-${sprintId}-${index}`, lane: 'todo', sprintId,
    }))
    const current = makeTasks(context.currentWeek, 75)
    const future = makeTasks(context.nextWeek, 55)
    const sprint = board.sprints.find((entry) => entry.id === context.currentWeek)
    sprint.cardOrder = { todo: [current[74].id, current[33].id] }
    board.items.push(...current, ...future)
    const save = await fetch(`${rootUrl}api/state`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Funban-Base-Updated-At': String(board.updatedAt) },
      body: JSON.stringify(board),
    })
    assert.equal(save.status, 200)
    const { tasks } = jsonResult(await client.callTool({ name: 'list_sprint_tasks', arguments: {} }))
    const included = tasks.filter((task) => task.id.startsWith('task-'))
    assert.equal(included.length, current.length)
    assert.ok(included.every((task) => task.id.includes(context.currentWeek)))
    assert.deepEqual(included.slice(0, 2).map((task) => task.id), sprint.cardOrder.todo)
  })
})

test('MCP and the board share columns, sprint tasks, scores and weekly goals across restarts', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'funban-board-mcp-'))
  const stateFile = path.join(directory, 'state.json')
  const board = fixture()
  board.criteria.push({ ...board.criteria[0], id: 'effort', name: 'Трудозатраты', step: 0.5, invert: true })
  const oldWeek = '2025-12-01'
  const closedWeek = '2025-12-08'
  board.sprints = [
    { id: oldWeek, weekStart: oldWeek, goal: 'Первая \\ Вторая', goalClosed: false, closed: false },
    { id: closedWeek, weekStart: closedWeek, goal: 'Архив', goalClosed: true, closed: true },
  ]
  board.matrixStages = [
    { id: 'stage-review', title: 'Ревью', color: 'blue', icon: 'flag' },
    { id: 'stage-ready', title: 'Подготовка', color: 'green', icon: 'flask' },
  ]
  board.matrixStageOrder = ['stage-ready', 'stage-review']
  board.matrixCardOrder = { unassigned: ['existing-1', 'existing-agent'] }
  fs.writeFileSync(stateFile, JSON.stringify(board))
  const port = await freePort()
  const url = `http://127.0.0.1:${port}/`
  const portal = await startMockPortal()
  let child, client
  t.after(async () => {
    await client?.close()
    if (child) await stopServer(child)
    await portal.close()
    fs.rmSync(directory, { recursive: true, force: true })
  })
  const issued = createMcpTokenStore(stateFile).issue({ id: 'portal:test', name: 'Тест' }, 'Тест', 'm1')
  async function start() {
    child = await startServer({ port, stateFile, portalUrl: portal.url, token: '', snapshot: true })
    assert.equal((await fetch(url + 'api/health')).headers.get('x-funban-mcp-version'), '0.3.0')
    client = new Client({ name: 'funban-board-tests', version: '1.0.0' })
    await client.connect(new StreamableHTTPClientTransport(new URL('mcp', url), {
      requestInit: { headers: { Authorization: `Bearer ${issued.token}` } },
    }))
  }
  await start()
  const read = () => fetch(url + 'api/state').then(r => r.json())
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args })
    assert.ok(!result.isError, name + ': ' + result.content[0].text.slice(0, 200))
    return jsonResult(result)
  }
  let seq = 0
  const write = (name, args) => call(name, { requestId: 'board-test-' + ++seq, ...args })
  const initial = await read()
  const context = await call('get_context')
  assert.deepEqual(context.columns.map(c => c.id), ['inbox', 'stage-ready', 'stage-review', 'unassigned'])
  assert.equal((await call('get_sprint')).exists, false)
  assert.equal((await read()).updatedAt, initial.updatedAt)
  const columnArgs = { requestId: 'new-column-1', title: 'Проверка', icon: 'flask', color: 'purple' }
  const { column } = await call('create_column', columnArgs)
  assert.equal((await call('create_column', columnArgs)).deduplicated, true)
  assert.deepEqual((await call('list_columns')).columns, [...context.columns, column])
  assert.deepEqual((await read()).matrixStages.at(-1), column)
  const taskId = '#' + initial.items[0].number
  const update = async args => (await write('update_task', { taskId, ...args })).task
  assert.equal((await update({ columnId: column.id })).columnId, column.id)
  assert.deepEqual((await read()).matrixCardOrder.unassigned, ['existing-agent'])
  assert.equal((await call('list_tasks', { columnId: column.id })).tasks[0].reference, taskId)
  assert.equal((await update({ columnId: 'stage-ready' })).columnId, 'stage-ready')
  assert.equal((await update({ columnId: 'inbox' })).lane, 'inbox')
  assert.equal((await update({ columnId: 'unassigned' })).columnId, 'unassigned')
  await call('search_tasks', { query: 'Тестовая задача' })
  const created = (await write('create_task', {
    title: 'Тестовая задача', columnId: column.id, assigneeName: 'm1', relatedTaskIds: [],
    relationSearchQueries: ['Тестовая задача'], relationDecision: 'Других тестовых задач на доске нет.',
  })).task
  assert.equal(created.columnId, column.id)
  assert.equal(created.lane, 'backlog')
  const firstPage = await call('list_tasks', { limit: 2 })
  assert.equal(firstPage.total, 3)
  assert.equal(firstPage.nextOffset, 2)
  assert.equal((await call('list_tasks', { offset: firstPage.nextOffset })).nextOffset, null)
  const scored = await update({ scores: { impact: 4, effort: 2.5 } })
  assert.equal(scored.score, 4)
  assert.equal((await update({ priorityScore: 8.5 })).score, 8.5)
  assert.deepEqual((await update({ scores: { impact: 3 } })).scores, { impact: 3, effort: 2.5 })
  assert.equal((await call('get_task', { taskId })).task.score, 3)
  assert.equal((await update({ scores: { effort: 0 } })).score, 6)
  await update({ title: 'Правка', description: 'Новый текст', lane: 'todo', sprint: 'next' })
  await update({ lane: 'doing' })
  assert.equal((await call('get_sprint', { sprint: 'next' })).counts.doing, 1)
  const done = await update({ lane: 'done' })
  assert.equal(done.sprintId, context.nextWeek)
  assert.equal(done.columnId, null)
  assert.equal((await call('get_sprint', { sprint: context.nextWeek })).tasks[0].lane, 'done')
  assert.equal((await call('list_tasks', { sprint: 'next', lane: 'done' })).total, 1)
  await update({ lane: 'todo', sprint: 'current' })
  assert.equal((await call('list_sprint_tasks')).tasks[0].number, initial.items[0].number)
  assert.equal((await call('get_sprint')).tasks[0].title, 'Правка')
  assert.equal((await call('list_sprints')).sprints.find(s => s.id === closedWeek).closed, true)
  const goal = args => write('set_week_goal', { sprint: oldWeek, ...args })
  assert.equal((await goal({ position: 1, done: true })).goals[1].done, false)
  assert.equal((await goal({ position: 2, done: true })).goalClosed, true)
  const third = { text: 'Третья', icon: 'flask', requestId: 'third-goal' }
  assert.equal((await goal(third)).goalClosed, false)
  assert.equal((await goal(third)).deduplicated, true)
  await goal({ position: 3, text: 'Релиз', expectedText: 'Третья', done: true })
  await goal({ position: 2, done: false })
  assert.equal((await goal({ position: 2, done: false })).goalClosed, false)
  const saved = await read()
  const week = saved.sprints.find(s => s.id === oldWeek)
  assert.deepEqual(week.additionalGoalResults, ['Вторая', 'Релиз'])
  assert.deepEqual(week.goalResultDone, [true, false, true])
  assert.equal(week.goalResultDetails[2].icon, 'flask')
  assert.equal(saved.items.find(i => i.id === 'existing-1').body, 'Новый текст')
  assert.equal(saved.items.find(i => i.id === 'existing-1').attachments.length, 1)
  for (const [name, args] of [
    ['create_column', { title: ' проверка ' }],
    ['update_task', { taskId, columnId: 'missing', title: 'Нельзя' }],
    ['update_task', { taskId, columnId: column.id, lane: 'done' }],
    ['update_task', { taskId, lane: 'todo', sprint: closedWeek }],
    ['update_task', { taskId, scores: { impact: 2, effort: 2.3 } }],
    ['update_task', { taskId, scores: { impact: 6 } }],
    ['update_task', { taskId, priorityScore: 11 }],
    ['set_week_goal', { sprint: oldWeek, text: 'Четвёртая' }],
    ['set_week_goal', { sprint: oldWeek, position: 1, expectedText: 'Другая', done: false }],
    ['set_week_goal', { sprint: closedWeek, position: 1, done: false }],
    ['set_week_goal', { position: 2, done: true }],
  ]) {
    const result = await client.callTool({ name, arguments: { requestId: 'invalid-' + ++seq, ...args } })
    assert.equal(result.isError, true, JSON.stringify(args))
  }
  assert.deepEqual(await read(), saved)
  await client.close()
  await stopServer(child)
  await start()
  assert.deepEqual(await read(), saved)
  assert.equal((await call('get_task', { taskId: created.number })).task.columnId, column.id)
  const restored = await call('get_sprint', { sprint: oldWeek })
  assert.deepEqual(restored.goals.map(g => [g.text, g.done]), [['Первая', true], ['Вторая', false], ['Релиз', true]])
  assert.equal((await goal({ position: 2, done: true })).goalClosed, true)
})

test('upgrade snapshot restores a board and its sidecars without overwriting the original on restart', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'funban-upgrade-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const file = path.join(directory, 'state.json')
  assert.throws(() => snapshotBeforeUpgrade(file), /отсутствует/)
  fs.writeFileSync(file, '{}')
  assert.throws(() => snapshotBeforeUpgrade(file), /формат/)
  const board = fixture()
  const raw = JSON.stringify(board)
  fs.writeFileSync(file, raw)
  fs.mkdirSync(file + '.reactions')
  fs.writeFileSync(file + '.reactions/icon.webp', Buffer.from([1, 2, 3]))
  fs.writeFileSync(file + '.audit.jsonl', '{}\n')
  const token = createMcpTokenStore(file).issue({ id: 'portal:test', name: 'Тест' }, 'Резерв', 'm1')
  const saved = snapshotBeforeUpgrade(file)
  const copy = path.join(saved, 'state.json')
  assert.equal(fs.statSync(saved).mode & 0o777, 0o700)
  assert.equal(fs.statSync(copy).mode & 0o777, 0o600)
  fs.writeFileSync(file, JSON.stringify({ ...board, updatedAt: 9999 }))
  fs.appendFileSync(file + '.audit.jsonl', '{}\n')
  assert.equal(snapshotBeforeUpgrade(file), saved)
  assert.equal(fs.readFileSync(copy, 'utf8'), raw)
  assert.equal(fs.readFileSync(copy + '.audit.jsonl', 'utf8'), '{}\n')
  assert.deepEqual(fs.readFileSync(copy + '.reactions/icon.webp'), Buffer.from([1, 2, 3]))
  const restore = path.join(directory, 'restore')
  fs.cpSync(saved, restore, { recursive: true })
  const restoredFile = path.join(restore, 'state.json')
  assert.equal(createMcpTokenStore(restoredFile).authenticate(token.token).memberId, 'm1')
  const restored = await createStateRepository(restoredFile).read()
  assert.deepEqual(restored.items[0].attachments, board.items[0].attachments)
  assert.deepEqual(restored.items.map(item => item.id), board.items.map(item => item.id))
})
