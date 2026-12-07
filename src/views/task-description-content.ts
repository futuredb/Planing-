import type { MarkdownManager } from '@tiptap/markdown'
import { createContext } from 'react'
import type { Attachment } from '../types'

export const DescriptionAttachments = createContext<Attachment[]>([])

export function hasTaskText(text: string) {
  return Boolean(text.replace(/\p{Default_Ignorable_Code_Point}/gu, '').trim())
}

export function taskMarkdown(title: string, body: string) {
  return `# ${title.replace(/\r\n?|\n/g, ' ')}\n\n${body.replace(/\r\n?/g, '\n')}`
}

export function splitTaskMarkdown(markdown: string) {
  const heading = /^ {0,3}#(?:[ \t]([^\n]*)|(?=\n|$))/.exec(markdown)
  const titleEnd = heading?.[0].length ?? 0
  const separator = heading ? /^\n(?:[ \t]*\n)?/.exec(markdown.slice(titleEnd)) : null
  const bodyStart = titleEnd + (separator?.[0].length ?? 0)
  return { title: heading ? heading[1] ?? '' : undefined, titleEnd, bodyStart, body: markdown.slice(bodyStart) }
}

export function attachmentHref(id: string) {
  return `/api/attachments/${encodeURIComponent(id)}`
}

export function allowedDescriptionUrl(href: string) {
  if (!href || /\s|\\/.test(href) || Array.from(href).some(character => character.charCodeAt(0) < 32)) return false
  try {
    const url = new URL(href, window.location.href)
    return ['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol)
  } catch {
    return false
  }
}

const markdownBlock = /(?:^|\n) {0,3}(?:#{1,6}[ \t]|[-*+][ \t]|\d+[.)][ \t]|>|\x60{3}|~~~|(?:=[=]*|(?:-[ \t]*){3,}|(?:[*][ \t]*){3,}|(?:_[ \t]*){3,})[ \t]*(?:$|\r?\n))/
const markdownInline = /\[[^\]\n]+\]\([^)\n]+\)|\*{1,2}[^ *\r\n][^*\r\n]*\*{1,2}|\b_{1,2}[^ _\r\n][^_\r\n]*_{1,2}\b|~~[^~\r\n]+~~|`[^`\r\n]+`/
const markdownTable = /\n[| :-]+\|[| :-]+(?:\n|$)/

export function looksLikeMarkdown(text: string) {
  return markdownBlock.test(text) || markdownInline.test(text) || markdownTable.test(text)
}

export function clipboardMarkdown(clipboard: DataTransfer) {
  return clipboard.getData('text/markdown') || clipboard.getData('text/x-markdown')
}

export function isMarkdownFile(file: File) {
  return /\.(?:md|markdown)$/i.test(file.name) || /^text\/(?:x-)?markdown\b/i.test(file.type)
}

export type MarkdownBlockRange = { from: number; to: number }

export function markdownBlockRanges(markdown: string, manager: MarkdownManager): MarkdownBlockRange[] {
  const blocks: MarkdownBlockRange[] = []
  let offset = 0
  for (const token of manager.instance.lexer(markdown)) {
    const start = markdown.indexOf(token.raw, offset)
    if (start === -1) return []
    offset = start + token.raw.length
    if (token.type === 'space') continue
    const from = start + (token.raw.match(/^(?:[ \t]*\n)+/)?.[0].length ?? 0)
    const to = start + token.raw.replace(/(?:\n[ \t]*)+$/, '').length
    if (to > from) blocks.push({ from, to })
  }
  return blocks
}

export function moveMarkdownBlock(markdown: string, blocks: MarkdownBlockRange[], from: number, to: number) {
  const first = Math.min(from, to)
  const last = Math.max(from, to)
  const order = blocks.slice(first, last + 1)
  const [moved] = order.splice(from - first, 1)
  order.splice(to - first, 0, moved)

  // Two line breaks keep paragraphs and dividers independent in their new locations.
  const gap = (left: number, right: number) => {
    const separator = markdown.slice(left, right)
    return /^\s*$/.test(separator) && !/\n[ \t]*\n/.test(separator)
      ? separator + (separator.includes('\n') ? '\n' : '\n\n')
      : separator
  }
  const start = first > 0 ? blocks[first - 1].to : blocks[first].from
  const end = last < blocks.length - 1 ? blocks[last + 1].from : blocks[last].to
  let result = markdown.slice(0, start) + (first > 0 ? gap(start, blocks[first].from) : '')
  order.forEach((range, index) => {
    if (index > 0) result += gap(blocks[first + index - 1].to, blocks[first + index].from)
    result += markdown.slice(range.from, range.to)
  })
  if (last < blocks.length - 1) result += gap(blocks[last].to, end)
  return result + markdown.slice(end)
}
