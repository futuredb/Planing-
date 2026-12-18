import { Extension, type Editor, type Range } from '@tiptap/core'
import { ReactRenderer } from '@tiptap/react'
import Suggestion, { type SuggestionProps } from '@tiptap/suggestion'
import { CodeXml, Heading1, Heading2, List, ListChecks, ListOrdered, Link2, ImagePlus, Minus, Paperclip, Quote, Table2, Type } from 'lucide-react'
import { DescriptionBlockList } from './DescriptionBlockList'

export type BlockAction = {
  label: string
  keywords: string
  icon: typeof Type
  run: (editor: Editor, range?: Range) => void
}

function blockChain(editor: Editor, range?: Range) {
  const chain = editor.chain().focus()
  return range ? chain.deleteRange(range) : chain
}

export function descriptionBlocks(attachFile: () => void, insertAddress: (editor: Editor, image?: boolean) => void, mobile = false): BlockAction[] {
  const textBlocks: BlockAction[] = [
    { label: 'Текст', keywords: 'text paragraph абзац', icon: Type, run: (e, r) => blockChain(e, r).setParagraph().run() },
    { label: 'Заголовок 1', keywords: 'heading h1', icon: Heading1, run: (e, r) => blockChain(e, r).setHeading({ level: 1 }).run() },
    { label: 'Заголовок 2', keywords: 'heading h2', icon: Heading2, run: (e, r) => blockChain(e, r).setHeading({ level: 2 }).run() },
  ]
  const media: BlockAction[] = [
    { label: 'Ссылка', keywords: 'link адрес', icon: Link2, run: (e, r) => { blockChain(e, r).run(); insertAddress(e) } },
    { label: 'Изображение по ссылке', keywords: 'image url фото картинка', icon: ImagePlus, run: (e, r) => { blockChain(e, r).run(); insertAddress(e, true) } },
    { label: mobile ? 'Изображение с устройства' : 'Картинка или файл', keywords: 'image file photo attachment вложение',
      icon: mobile ? ImagePlus : Paperclip, run: (e, r) => { blockChain(e, r).run(); attachFile() } },
  ]
  const lists: BlockAction[] = [
    { label: 'Маркированный список', keywords: 'list bullet', icon: List, run: (e, r) => blockChain(e, r).toggleBulletList().run() },
    { label: 'Нумерованный список', keywords: 'list ordered', icon: ListOrdered, run: (e, r) => blockChain(e, r).toggleOrderedList().run() },
    { label: 'Чек-лист', keywords: 'todo checklist список задачи', icon: ListChecks, run: (e, r) => blockChain(e, r).toggleTaskList().run() },
  ]
  const other: BlockAction[] = [
    { label: 'Цитата', keywords: 'quote', icon: Quote, run: (e, r) => blockChain(e, r).toggleBlockquote().run() },
    { label: 'Блок кода', keywords: 'code', icon: CodeXml, run: (e, r) => blockChain(e, r).setCodeBlock().run() },
    { label: 'Таблица', keywords: 'table', icon: Table2, run: (e, r) => blockChain(e, r).insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run() },
    { label: 'Разделитель', keywords: 'divider rule линия', icon: Minus, run: (e, r) => blockChain(e, r).setHorizontalRule().run() },
  ]
  return mobile ? [...lists, ...media.slice(1).reverse(), ...textBlocks, ...other]
    : [textBlocks[0], ...media, ...textBlocks.slice(1), ...lists, ...other]
}

type BlockSuggestion = SuggestionProps<BlockAction, BlockAction>

export function descriptionSlashMenu(blocks: BlockAction[], container?: string) {
  return Extension.create({
    name: 'taskDescriptionSlash',
    priority: 200,
    addProseMirrorPlugins() {
      return [Suggestion<BlockAction, BlockAction>({
        editor: this.editor,
        char: '/',
        container,
        startOfLine: true,
        allowSpaces: true,
        allow: ({ editor }) => !editor.isActive('codeBlock'),
        items: ({ query }) => blocks.filter(item => `${item.label} ${item.keywords}`.toLowerCase().includes(query.trim().toLowerCase())),
        command: ({ editor, range, props }) => props.run(editor, range),
        render: () => {
          let component: ReactRenderer | undefined
          let unmount: (() => void) | undefined
          let state: BlockSuggestion
          let selected = 0
          const props = () => ({ items: state.items, selected, choose: state.command })
          return {
            onStart(next) {
              state = next
              selected = 0
              component = new ReactRenderer(DescriptionBlockList, { editor: next.editor, props: props(), className: 'description-popup' })
              unmount = next.mount(component.element)
            },
            onUpdate(next) {
              if (next.query !== state.query || selected >= next.items.length) selected = 0
              state = next
              component?.updateProps(props())
            },
            onKeyDown({ event }) {
              if (event.key === 'Escape') {
                event.preventDefault()
                return true
              }
              if (event.isComposing || !state?.items.length) return false
              if (event.key === 'Enter') {
                state.command(state.items[selected])
                return true
              }
              if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return false
              const length = state.items.length
              selected = (selected + (event.key === 'ArrowDown' ? 1 : length - 1)) % length
              component?.updateProps(props())
              return true
            },
            onExit() {
              unmount?.()
              component?.destroy()
              component = undefined
            },
          }
        },
      })]
    },
  })
}
