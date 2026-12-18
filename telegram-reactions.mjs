import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import * as z from 'zod/v4'

const idPattern = /^[1-9][0-9]{0,19}$/
const customEmojiId = z.string().max(20).regex(idPattern)
const maxBytes = 4 * 1024 * 1024
const maxBase64 = 4 * Math.ceil(maxBytes / 3)

function decodeWebP(value) {
  if (!value || value.length > maxBase64) throw new Error('Недопустимый размер реакции')
  const bytes = Buffer.from(value, 'base64')
  if (bytes.length < 22 || bytes.length > maxBytes || bytes.toString('base64') !== value ||
      bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.readUInt32LE(4) !== bytes.length - 8 ||
      bytes.toString('ascii', 8, 12) !== 'WEBP') throw new Error('Ожидалось изображение WebP')

  let offset = 12
  let hasImage = false
  while (offset + 8 <= bytes.length) {
    const type = bytes.toString('ascii', offset, offset + 4)
    const size = bytes.readUInt32LE(offset + 4)
    if (size && ['VP8 ', 'VP8L', 'ANMF'].includes(type)) hasImage = true
    offset += 8 + size + (size % 2)
  }
  if (offset !== bytes.length || !hasImage) throw new Error('Повреждённое изображение WebP')
  return bytes
}

export function createTelegramReactions(stateFile) {
  const directory = stateFile + '.reactions'
  const metadata = new Map()
  function entry(id) {
    if (!idPattern.test(id)) throw new Error('Некорректный ID эмодзи')
    return path.join(directory, id)
  }

  async function exists(id) {
    try { return (await stat(entry(id))).isDirectory() }
    catch (error) { if (error.code === 'ENOENT') return false; throw error }
  }

  async function add({ customEmojiId: id, emoji, webpBase64, needsRepainting }) {
    if (await exists(id)) return { status: 'exists' }
    const bytes = decodeWebP(webpBase64)
    await mkdir(directory, { recursive: true })
    const staging = await mkdtemp(path.join(directory, '.import-'))
    const record = needsRepainting ? { label: emoji, needsRepainting: true } : { label: emoji }
    try {
      await writeFile(path.join(staging, 'reaction.webp'), bytes)
      await writeFile(path.join(staging, 'metadata.json'), JSON.stringify(record), 'utf8')
      // The label and media become visible together. Only one importer can win
      // the rename, even when two bot processes import the same Telegram ID.
      await rename(staging, entry(id))
      metadata.set(id, record)
      return { status: 'added' }
    } catch (error) {
      if (['EEXIST', 'ENOTEMPTY'].includes(error.code) && await exists(id)) return { status: 'exists' }
      throw error
    } finally {
      await rm(staging, { recursive: true, force: true })
    }
  }

  async function list() {
    let entries
    try { entries = await readdir(directory, { withFileTypes: true }) }
    catch (error) { if (error.code === 'ENOENT') return []; throw error }
    const ids = entries.filter(e => e.isDirectory() && idPattern.test(e.name)).map(e => e.name).sort()
    return Promise.all(ids.map(async id => {
      if (!metadata.has(id)) {
        metadata.set(id, JSON.parse(await readFile(path.join(entry(id), 'metadata.json'), 'utf8')))
      }
      return { ...metadata.get(id), id: 'tg-' + id, src: '/api/reactions/' + id + '.webp' }
    }))
  }

  async function serve(req, res, pathname) {
    if (pathname !== '/api/reactions' && !pathname.startsWith('/api/reactions/')) return false
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end()
    } else if (pathname === '/api/reactions') {
      const reactions = await list()
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ reactions }))
    } else {
      const match = /^\/api\/reactions\/([1-9][0-9]{0,19})\.webp$/.exec(pathname)
      let bytes
      if (match) {
        try { bytes = await readFile(path.join(entry(match[1]), 'reaction.webp')) }
        catch (error) { if (error.code !== 'ENOENT') throw error }
      }
      if (bytes) {
        res.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=31536000, immutable' }).end(bytes)
      } else res.writeHead(404).end()
    }
    return true
  }

  return { exists, add, list, serve }
}

export function registerTelegramReactions(server, catalog, safeTool) {
  server.registerTool('get_telegram_reaction', {
    title: 'Проверить эмодзи в каталоге реакций',
    inputSchema: z.object({ customEmojiId }), annotations: { readOnlyHint: true },
  }, safeTool(async ({ customEmojiId: id }) => ({ exists: await catalog.exists(id) })))
  server.registerTool('import_telegram_reaction', {
    title: 'Добавить эмодзи Telegram в каталог реакций',
    inputSchema: z.object({
      customEmojiId, emoji: z.string().trim().min(1).max(64),
      webpBase64: z.string().min(1).max(maxBase64), needsRepainting: z.boolean().optional(),
    }),
    annotations: { destructiveHint: false, idempotentHint: true },
  }, safeTool(input => catalog.add(input)))
}
