import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import tokenPolicy from './mcp-token-policy.json' with { type: 'json' }

export const maxTokenLifetimeMinutes = tokenPolicy.maxLifetimeDays * 24 * 60
const idPattern = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'
const tokenPattern = new RegExp(`^fbm_(${idPattern})\\.[A-Za-z0-9_-]{43}$`)
export const personalTokenId = new RegExp(`^${idPattern}$`)

function digest(token) {
  return createHash('sha256').update(token).digest()
}

function tokenMemberId(record) {
  return record.unassignedAuthor ? null : record.memberId
}

function metadata(record) {
  const { id, name, createdAt, expiresAt } = record
  const memberId = tokenMemberId(record)
  return { id, name, createdAt, expiresAt, ...(memberId !== undefined ? { memberId } : {}) }
}

export function createMcpTokenStore(stateFile, now = Date.now) {
  const file = `${stateFile}.mcp-tokens.json`

  function read() {
    let text
    try { text = fs.readFileSync(file, 'utf8') }
    catch (error) {
      if (error.code === 'ENOENT') return []
      throw error
    }

    // Keep malformed contents out of error messages and fail closed.
    let records
    try { records = JSON.parse(text) } catch {}
    if (!Array.isArray(records) || records.some(record => !record ||
      typeof record.id !== 'string' || !personalTokenId.test(record.id) ||
      typeof record.name !== 'string' || !/^portal:[A-Za-z0-9_-]{1,200}$/.test(record.actor?.id ?? '') ||
      typeof record.actor?.name !== 'string' || typeof record.hash !== 'string' ||
      !/^[0-9a-f]{64}$/.test(record.hash) ||
      (record.memberId !== undefined && (typeof record.memberId !== 'string' || !record.memberId)) ||
      (record.unassignedAuthor !== undefined && (record.unassignedAuthor !== true || record.memberId !== undefined)) ||
      !Number.isSafeInteger(record.createdAt) || !Number.isSafeInteger(record.expiresAt))) {
      throw new Error('Некорректное хранилище MCP-токенов')
    }
    return records
  }

  function save(records) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const temporary = `${file}.${randomUUID()}.tmp`
    try {
      fs.writeFileSync(temporary, JSON.stringify(records), { flag: 'wx', mode: 0o600, flush: true })
      fs.renameSync(temporary, file)
    } finally {
      fs.rmSync(temporary, { force: true })
    }
  }

  return {
    list(actorId) {
      const time = now()
      return read().filter(record => record.actor.id === actorId && record.expiresAt > time).map(metadata)
    },
    issue(actor, name, memberId, lifetimeMinutes = maxTokenLifetimeMinutes) {
      const createdAt = now()
      const records = read().filter(record => record.expiresAt > createdAt)
      const id = randomUUID()
      const token = `fbm_${id}.${randomBytes(32).toString('base64url')}`
      const record = {
        // Keep a missing member ID readable by older versions of the token store.
        id, name, actor, createdAt,
        ...(memberId === null ? { unassignedAuthor: true } : { memberId }),
        expiresAt: createdAt + lifetimeMinutes * 60_000, hash: digest(token).toString('hex'),
      }
      save([record, ...records])
      return { ...metadata(record), token }
    },
    revoke(actorId, id) {
      const records = read()
      const remaining = records.filter(record => record.id !== id || record.actor.id !== actorId)
      if (remaining.length === records.length) return false
      save(remaining)
      return true
    },
    authenticate(token) {
      const id = tokenPattern.exec(token)?.[1]
      if (!id) return null
      const record = read().find(entry => entry.id === id)
      if (!record || record.expiresAt <= now() || !timingSafeEqual(digest(token), Buffer.from(record.hash, 'hex'))) return null
      return { actor: record.actor, expiresAt: record.expiresAt, memberId: tokenMemberId(record) }
    },
  }
}
