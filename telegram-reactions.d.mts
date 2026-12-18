import type { IncomingMessage, ServerResponse } from 'node:http'

export function createTelegramReactions(stateFile: string): {
  exists(id: string): Promise<boolean>
  add(input: { customEmojiId: string; emoji: string; webpBase64: string; needsRepainting?: boolean }): Promise<{ status: 'added' | 'exists' }>
  list(): Promise<{ id: string; label: string; src: string; needsRepainting?: boolean }[]>
  serve(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean>
}
