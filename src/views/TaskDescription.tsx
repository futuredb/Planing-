import { Notification } from '../ui/Notifications'
import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom'
import { posToDOMRect, type Editor, type EditorEvents, type JSONContent } from '@tiptap/core'
import Image from '@tiptap/extension-image'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { Paragraph } from '@tiptap/extension-paragraph'
import { TableKit } from '@tiptap/extension-table'
import { Markdown } from '@tiptap/markdown'
import { closeHistory } from '@tiptap/pm/history'
import { NodeSelection, TextSelection, type Selection } from '@tiptap/pm/state'
import { EditorContent, ReactNodeViewRenderer, useEditor, useEditorState } from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'
import StarterKit from '@tiptap/starter-kit'
import { Bold, Code2, ExternalLink, ImagePlus, Italic, Link2, Paperclip, Plus, Strikethrough, Trash2, Unlink2 } from 'lucide-react'
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { checkImageDecodes, filesToAttachments, isInlineImage, taskFilesMayFit } from '../storage'
import type { Attachment } from '../types'
import { DescriptionBlockHandles } from './DescriptionBlockHandles'
import { DescriptionBlockList } from './DescriptionBlockList'
import { DescriptionImage } from './DescriptionImage'
import { descriptionBlocks, descriptionSlashMenu } from './task-description-blocks'
import {
  allowedDescriptionUrl, attachmentHref, clipboardMarkdown, DescriptionAttachments, hasTaskText, isMarkdownFile,
  looksLikeMarkdown, markdownBlockRanges, moveMarkdownBlock, splitTaskMarkdown, taskMarkdown,
} from './task-description-content'
import './task-description.css'

type Props = {
  title: string
  body: string
  attachments: Attachment[]
  onChange: (body: string, attachments?: Attachment[], hasContent?: boolean, title?: string) => void
  onOpenAttachment: (attachment: Attachment) => void
  compose?: boolean
  compact?: boolean
  onAttachFile?: () => void
  toolbarHost?: HTMLElement | null
  onUploadingChange?: (uploading: boolean) => void
}

const DescriptionParagraph = Paragraph.extend({
  parseMarkdown(token, helpers) {
    // Tiptap unwraps an image-only paragraph for its block image schema.
    if (token.tokens?.length === 1 && token.tokens[0].type === 'image') {
      return helpers.createNode('paragraph', undefined, helpers.parseInline(token.tokens))
    }
    return this.parent?.(token, helpers) ?? helpers.createNode('paragraph')
  },
})

const TaskDescriptionImage = Image.extend({
  addNodeView() {
    return ReactNodeViewRenderer(DescriptionImage, { as: 'span' })
  },
  renderMarkdown(node) {
    const { src = '', alt = '', title } = node.attrs ?? {}
    const label = String(alt ?? '').replace(/[\\[\]]/g, '\\$&').replace(/\r?\n/g, ' ')
    const address = String(src ?? '').replace(/[()\s]/g, character => `%${character.charCodeAt(0).toString(16)}`)
    return `![${label}](${address}${title ? ` "${String(title).replace(/[\\"]/g, '\\$&')}"` : ''})`
  },
}).configure({ inline: true })

const focusEditor = (editor: Editor) => editor.commands.focus(undefined, { scrollIntoView: false })

function selectedDescriptionBlock(selection: Selection) {
  const { $from, $to, from, to } = selection
  if (selection instanceof NodeSelection && selection.node.isBlock) return { from, to }
  if (selection instanceof TextSelection && !selection.empty && $from.depth === 1 && $from.sameParent($to)
    && from === $from.start() && to === $to.end()) {
    return { from: $from.before(), to: $to.after() }
  }
  return null
}

const formats: { name: string; mark: string; icon: typeof Bold; shortcut?: string }[] = [
  { name: 'Жирный', mark: 'bold', icon: Bold, shortcut: 'Control+B Meta+B' },
  { name: 'Курсив', mark: 'italic', icon: Italic, shortcut: 'Control+I Meta+I' },
  { name: 'Зачёркнутый', mark: 'strike', icon: Strikethrough },
  { name: 'Код', mark: 'code', icon: Code2 },
]

export default function TaskDescription({ title, body, attachments, onChange, onOpenAttachment, compose = false, compact = compose,
  onAttachFile, onUploadingChange, toolbarHost }: Props) {
  const mobile = Boolean(onAttachFile)
  const id = useId()
  const [sourceDraft, setSourceDraft] = useState<{ value: string; title: string; body: string } | null>(null)
  const source = sourceDraft !== null
  const [uploading, setUploading] = useState(false)
  const [fileError, setFileError] = useState('')
  const [link, setLink] = useState<{ value: string; image: boolean } | null>(null)
  const [linkError, setLinkError] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [blocks] = useState(() => descriptionBlocks(openFilePicker, openLinkEditor, mobile))
  const fileInput = useRef<HTMLInputElement>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const imageRow = useRef<HTMLDivElement>(null)
  const writing = useRef<HTMLDivElement>(null)
  const imagePosition = useRef<number | null>(null)
  const sourceInput = useRef<HTMLTextAreaElement>(null)
  const linkInput = useRef<HTMLInputElement>(null)
  const linkForm = useRef<HTMLFormElement>(null)
  const formatMenu = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const lastBody = useRef(body)
  const previousAttachments = useRef(attachments)
  const pendingUploads = useRef(0)

  function save(markdown: string, files?: Attachment[], hasContent?: boolean, nextTitle?: string) {
    if (!files && markdown === lastBody.current && nextTitle === undefined) return
    lastBody.current = markdown
    onChange(markdown, files, hasContent, nextTitle)
  }

  function saveDocument(current: Editor, files?: Attachment[], markdown = current.getMarkdown(), nextTitle?: string) {
    const doc = current.state.doc
    let hasContent = false
    if (compose) {
      hasContent = hasTaskText(doc.textContent)
      if (!hasContent) doc.descendants(node => {
        if (node.type.name === 'image' && node.attrs.src) hasContent = true
        return !hasContent
      })
    }
    save(markdown, files, hasContent, nextTitle)
  }

  useEffect(() => () => {
    if (pendingUploads.current) onUploadingChange?.(false)
  }, [onUploadingChange])

  function openFilePicker() {
    if (mobile) imageInput.current?.click()
    else fileInput.current?.click()
  }

  function openLinkEditor(current: Editor, image = false) {
    setLinkError(false)
    setLink({ value: image ? '' : current.getAttributes('link').href ?? '', image })
  }

  function beginUpload(current: Editor) {
    pendingUploads.current += 1
    setUploading(true)
    onUploadingChange?.(true)
    setFileError('')
    return () => {
      pendingUploads.current -= 1
      if (current.isDestroyed) return
      const busy = pendingUploads.current > 0
      setUploading(busy)
      onUploadingChange?.(busy)
    }
  }

  async function insertFiles(current: Editor, files: File[], position = current.state.selection.to) {
    if (!taskFilesMayFit(files)) {
      setFileError('Файлы слишком большие. Выберите файлы меньшего размера.')
      return
    }
    const finishUpload = beginUpload(current)
    const mapPosition = ({ transaction }: EditorEvents['transaction']) => {
      position = transaction.mapping.map(position, 1)
    }
    current.on('transaction', mapPosition)
    try {
      const next = await filesToAttachments(files)
      await Promise.all(next.filter(file => isInlineImage(file.mime)).map(file => checkImageDecodes(file.dataUrl)))
      if (current.isDestroyed) return
      const content: JSONContent[] = next.map(file => {
        const href = attachmentHref(file.id)
        return isInlineImage(file.mime)
          ? { type: 'image', attrs: { src: href, alt: file.name } }
          : { type: 'text', text: file.name, marks: [{ type: 'link', attrs: { href } }] }
      })
      const nodes = content.flatMap((node, index) => index ? [{ type: 'text', text: ' ' }, node] : [node])
      const inserted = current.chain().setMeta('preventUpdate', true).insertContentAt(position, nodes, {
        updateSelection: current.state.selection.empty && position === current.state.selection.from,
      }).run()
      if (!inserted) throw new Error('Insertion failed')
      saveDocument(current, next)
    } catch {
      if (!current.isDestroyed) setFileError('Не удалось вставить файл. Попробуйте ещё раз.')
    } finally {
      current.off('transaction', mapPosition)
      finishUpload()
    }
  }

  function updateSource(current: Editor, markdown: string) {
    const parsed = splitTaskMarkdown(markdown)
    const nextTitle = parsed.title === undefined || parsed.title === title.replace(/\r\n?|\n/g, ' ') ? title : parsed.title
    const nextBody = parsed.body === body.replace(/\r\n?/g, '\n') ? body : parsed.body
    setSourceDraft({ value: markdown, title: nextTitle, body: nextBody })
    if (nextBody !== lastBody.current) {
      current.chain().setMeta('addToHistory', false).setContent(nextBody, { contentType: 'markdown', emitUpdate: false }).run()
    }
    saveDocument(current, undefined, nextBody, nextTitle === title ? undefined : nextTitle)
  }

  function pasteIntoSource(current: Editor, input: HTMLTextAreaElement, markdown: string, from = input.selectionStart, to = input.selectionEnd) {
    input.setRangeText(markdown.replace(/\r\n?/g, '\n'), from, to, 'end')
    updateSource(current, input.value)
  }

  async function insertMarkdownFile(current: Editor, file: File, input?: HTMLTextAreaElement) {
    if (!taskFilesMayFit([file])) {
      setFileError('Файл слишком большой.')
      return
    }
    const selection = current.state.selection
    const selected = selection.content()
    let bookmark = selection.getBookmark()
    const sourceValue = input?.value
    const sourceFrom = input?.selectionStart
    const sourceTo = input?.selectionEnd
    const mapSelection = ({ transaction }: EditorEvents['transaction']) => { bookmark = bookmark.map(transaction.mapping) }
    if (!input) current.on('transaction', mapSelection)
    const finishUpload = beginUpload(current)
    try {
      const markdown = await file.text()
      if (current.isDestroyed || !markdown) return
      if (input) {
        if (input === sourceInput.current) {
          if (input.value === sourceValue) pasteIntoSource(current, input, markdown, sourceFrom, sourceTo)
          else pasteIntoSource(current, input, markdown, input.selectionEnd)
        }
      } else {
        const range = bookmark.resolve(current.state.doc)
        const from = range.content().eq(selected) ? range.from : range.to
        const content = range.$from.parent.type.name === 'codeBlock' ? { type: 'text', text: markdown } : markdown
        const inserted = current.commands.insertContentAt({ from, to: range.to }, content, {
          ...(typeof content === 'string' && { contentType: 'markdown' }),
          updateSelection: current.state.selection.eq(range),
        })
        if (!inserted) throw new Error('Insertion failed')
      }
    } catch {
      if (!current.isDestroyed) setFileError('Не удалось вставить Markdown. Попробуйте ещё раз.')
    } finally {
      current.off('transaction', mapSelection)
      finishUpload()
    }
  }

  const editor: Editor | null = useEditor({
    extensions: [
      descriptionSlashMenu(blocks, mobile ? '.mobile-task-composer[open]' : compact ? '.quick-task-dialog[open]' : undefined),
      StarterKit.configure({
        underline: false,
        paragraph: false,
        link: { openOnClick: false, enableClickSelection: true, isAllowedUri: href => allowedDescriptionUrl(href) },
      }),
      Markdown.configure({ markedOptions: { gfm: true, breaks: true } }),
      DescriptionParagraph, TaskList,
      TaskItem.configure({ nested: true, a11y: { checkboxLabel: node => node.textContent || 'Пункт списка' } }),
      TableKit, TaskDescriptionImage,
    ],
    content: body,
    contentType: 'markdown',
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: {
        class: 'description-prose',
        role: 'textbox',
        'aria-label': 'Описание задачи',
        'aria-multiline': 'true',
        'aria-describedby': `${id}-hint`,
        spellcheck: 'true',
      },
      handleKeyDown: (_view, event) => {
        if (!editor || event.isComposing || !(event.metaKey || event.ctrlKey) || event.code !== 'KeyK') return false
        event.preventDefault()
        openLinkEditor(editor)
        return true
      },
      handleDoubleClickOn: (view, _position, node, nodePosition, event) => {
        if (node.type.name !== 'horizontalRule') return false
        event.preventDefault()
        view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, nodePosition)))
        view.focus()
        return true
      },
      handleDoubleClick: (view, position, event) => {
        if (event.target instanceof Element && event.target.closest('.description-image')) return false
        const block = view.state.doc.resolve(position)
        if (!block.parent.isTextblock || !block.parent.textContent || block.parent.type.name === 'codeBlock') return false
        const selection = TextSelection.create(view.state.doc, block.start(), block.end())
        event.preventDefault()
        view.dispatch(view.state.tr.setSelection(selection))
        view.focus()
        return true
      },
      handlePaste: (_view, event) => {
        const clipboard = event.clipboardData
        if (!editor || !clipboard) return false
        if (clipboard.files.length) {
          const files = Array.from(clipboard.files)
          if (files.length === 1 && isMarkdownFile(files[0])) void insertMarkdownFile(editor, files[0])
          else void insertFiles(editor, files)
          return true
        }
        if (editor.isActive('codeBlock')) return false
        const explicitMarkdown = clipboardMarkdown(clipboard)
        if (explicitMarkdown) return editor.commands.insertContent(explicitMarkdown, { contentType: 'markdown' })
        const text = clipboard.getData('text/plain')
        if (!editor.state.selection.empty && /^https?:\/\//i.test(text.trim()) && allowedDescriptionUrl(text.trim())) {
          return editor.commands.setLink({ href: text.trim() })
        }
        return looksLikeMarkdown(text) && editor.commands.insertContent(text, { contentType: 'markdown' })
      },
      handleDrop: (view, event, _slice, moved) => {
        const files = Array.from(event.dataTransfer?.files ?? [])
        if (!editor || moved || !files.length) return false
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY })
        void insertFiles(editor, files, at?.pos)
        return true
      },
      handleClick: (_view, _pos, event) => {
        const anchor = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[href]')
        const href = anchor?.getAttribute('href')
        const attachment = attachments.find(entry => attachmentHref(entry.id) === href)
        if (attachment) {
          event.preventDefault()
          onOpenAttachment(attachment)
          return true
        }
        if (!href || !allowedDescriptionUrl(href) || !(event.metaKey || event.ctrlKey)) return false
        event.preventDefault()
        window.open(href, '_blank', 'noopener,noreferrer')
        return true
      },
    },
    onUpdate: ({ editor: current, transaction }) => {
      // Focusing a list can append an empty paragraph without an edit.
      if (transaction.docChanged) saveDocument(current)
    },
  })

  useEffect(() => {
    if (!editor || lastBody.current === body) return
    lastBody.current = body
    editor.chain().setMeta('addToHistory', false).setContent(body, { contentType: 'markdown', emitUpdate: false }).run()
  }, [body, editor])

  useEffect(() => {
    if (!compose || !editor || editor.isDestroyed || previousAttachments.current === attachments) return
    const currentIds = new Set(attachments.map(file => file.id))
    const removed = new Set(previousAttachments.current.filter(file => !currentIds.has(file.id)).map(file => attachmentHref(file.id)))
    previousAttachments.current = attachments
    if (!removed.size) return

    const transaction = editor.state.tr
    const images: { position: number; size: number }[] = []
    editor.state.doc.descendants((node, position) => {
      if (node.type.name === 'image' && removed.has(node.attrs.src)) images.push({ position, size: node.nodeSize })
      const attachmentLink = node.marks.find(mark => mark.type.name === 'link' && removed.has(mark.attrs.href))
      if (attachmentLink) transaction.removeMark(position, position + node.nodeSize, attachmentLink)
    })
    for (const { position, size } of images.reverse()) transaction.delete(position, position + size)
    if (transaction.docChanged) editor.view.dispatch(transaction)
  }, [attachments, compose, editor])

  const editingLink = link !== null
  useLayoutEffect(() => {
    if (!editingLink || !editor || !linkForm.current) return
    const popup = linkForm.current
    const view = editor.view
    const anchor = {
      contextElement: view.dom,
      getBoundingClientRect: () => posToDOMRect(view, view.state.selection.from, view.state.selection.to),
    }
    const stop = autoUpdate(anchor, popup, () => {
      void computePosition(anchor, popup, {
        strategy: 'fixed', placement: 'bottom-start', middleware: [offset(8), flip(), shift({ padding: 8 })],
      }).then(({ x, y }) => Object.assign(popup.style, { left: `${x}px`, top: `${y}px`, visibility: 'visible' }))
    })
    linkInput.current?.focus({ preventScroll: true })
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !popup.contains(event.target)) setLink(null)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => {
      stop()
      document.removeEventListener('pointerdown', dismiss)
    }
  }, [editingLink, editor])

  useEffect(() => {
    if (!menuOpen || !menu.current || !menuButton.current) return
    const popup = menu.current
    const anchor = menuButton.current
    let active = true
    const stop = autoUpdate(anchor, popup, () => {
      void computePosition(anchor, popup, {
        strategy: 'fixed', placement: 'bottom-start', middleware: [offset(6), flip(), shift({ padding: 8 })],
      }).then(({ x, y }) => {
        if (active) Object.assign(popup.style, { left: `${x}px`, top: `${y}px`, visibility: 'visible' })
      })
    })
    return () => {
      active = false
      stop()
      popup.style.removeProperty('visibility')
    }
  }, [menuOpen])

  const active = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const selection = current?.state.selection
      const block = selection?.$from
      const emptyRow = selection?.empty && block?.depth === 1
        && block.parent.type.name === 'paragraph' && !block.parent.content.size ? block.before() : null
      return {
        marks: formats.map(format => current?.isActive(format.mark)),
        link: current?.getAttributes('link').href as string | undefined,
        emptyRow,
        canDeleteBlock: selection !== undefined && selectedDescriptionBlock(selection) !== null,
        dividerSelected: selection instanceof NodeSelection && selection.node.type.name === 'horizontalRule',
      }
    },
  })
  const emptyRow = active?.emptyRow ?? null
  const sourceValue = sourceDraft === null ? null : sourceDraft.title === title && sourceDraft.body === body
    ? sourceDraft.value : taskMarkdown(title, body)
  const sourceParts = useMemo(() => sourceValue === null ? null : splitTaskMarkdown(sourceValue), [sourceValue])
  const sourceBody = sourceParts?.body
  const sourceBlocks = useMemo(() => sourceBody !== undefined && editor?.markdown
    ? markdownBlockRanges(sourceBody, editor.markdown) : [], [editor, sourceBody])
  const popupRoot = () => (editor && !editor.isDestroyed && editor.view.dom.closest('dialog')) || document.body

  useLayoutEffect(() => {
    const guide = imageRow.current
    const container = writing.current
    if (source || !guide || !container || !editor || emptyRow === null) return
    const position = () => {
      if (editor.isDestroyed) return
      const row = editor.view.nodeDOM(emptyRow)
      if (row instanceof HTMLElement) {
        guide.style.top = `${row.getBoundingClientRect().top - container.getBoundingClientRect().top}px`
      }
    }
    const resize = new ResizeObserver(position)
    resize.observe(container)
    editor.on('mount', position)
    position()
    return () => {
      resize.disconnect()
      editor.off('mount', position)
    }
  }, [editor, emptyRow, source])

  function toggleSource() {
    if (!editor || pendingUploads.current) return
    setLink(null)
    if (source) {
      setSourceDraft(null)
      requestAnimationFrame(() => { if (!editor.isDestroyed) focusEditor(editor) })
    } else {
      menu.current?.hidePopover()
      setSourceDraft({ value: taskMarkdown(title, body), title, body })
      requestAnimationFrame(() => sourceInput.current?.focus())
    }
  }

  function reorderBlock(from: number, to: number) {
    if (!editor || pendingUploads.current || from === to) return
    if (sourceValue !== null && sourceParts) {
      const body = moveMarkdownBlock(sourceParts.body, sourceBlocks, from, to)
      updateSource(editor, sourceValue.slice(0, sourceParts.bodyStart) + body)
      return
    }
    const { doc, tr } = editor.state
    const moved = doc.child(from)
    let position = 0
    let destination = 0
    doc.forEach((node, offset, index) => {
      if (index === from) position = offset
      if (index === to) destination = offset + (to > from ? node.nodeSize : 0)
    })
    tr.delete(position, position + moved.nodeSize)
    tr.insert(tr.mapping.map(destination), moved)
    editor.view.dispatch(closeHistory(tr))
  }

  function submitLink(event: FormEvent) {
    event.preventDefault()
    event.stopPropagation()
    if (!editor || link === null) return
    const value = link.value.trim()
    const address = /^[\w-]+(?:\.[\w-]+)+(?:[/?#]|$)/.test(value) ? `https://${value}` : value
    if (!allowedDescriptionUrl(address) || (link.image && /^(?:mailto|tel):/i.test(address))) {
      setLinkError(true)
      return
    }
    const encoded = address.replace(/[()]/g, character => character === '(' ? '%28' : '%29')
    const chain = editor.chain().focus()
    if (link.image) {
      chain.insertContentAt(editor.state.selection.to, { type: 'image', attrs: { src: encoded, alt: 'Изображение' } }).run()
    } else if (editor.state.selection.empty && !editor.isActive('link')) {
      chain.insertContent({ type: 'text', text: address, marks: [{ type: 'link', attrs: { href: encoded } }] }).run()
    } else {
      chain.extendMarkRange('link').setLink({ href: encoded }).run()
    }
    setLink(null)
  }

  const formatButtons = (mobile ? formats.slice(0, 2) : formats).map(({ name, mark, icon: Glyph, shortcut }, index) => (
    <button key={mark} type="button" title={name} aria-label={name} aria-pressed={Boolean(active?.marks[index])}
      disabled={!editor} aria-keyshortcuts={shortcut} onMouseDown={event => event.preventDefault()}
      onClick={() => editor?.chain().focus().toggleMark(mark).run()}>
      <Glyph size={16} aria-hidden="true" />
    </button>
  ))
  const linkButton = <button type="button" aria-label="Ссылка" title="Ссылка · Ctrl/⌘ K" aria-pressed={Boolean(active?.link)}
    disabled={!editor} aria-keyshortcuts="Control+K Meta+K" onMouseDown={event => event.preventDefault()}
    onClick={() => { if (editor) openLinkEditor(editor) }}><Link2 size={16} aria-hidden="true" /></button>
  const menuBlocks = onAttachFile
    ? [{ label: 'Файл', keywords: '', icon: Paperclip, run: onAttachFile }, ...blocks]
    : blocks
  const deleteBlockButton = active?.canDeleteBlock && <button type="button" className="description-delete-block"
    aria-label="Удалить блок" title="Удалить блок" disabled={uploading}
    onMouseDown={event => event.preventDefault()} onClick={() => {
      if (!editor || pendingUploads.current) return
      const { selection, tr } = editor.state
      const block = selectedDescriptionBlock(selection)
      if (!block) return
      editor.view.dispatch(closeHistory(tr.delete(block.from, block.to)))
      focusEditor(editor)
    }}><Trash2 size={15} aria-hidden="true" /></button>

  const toolbar = <>
      <div className="description-actions">
        <button ref={menuButton} type="button" className="description-action" popoverTarget={`${id}-blocks`}
          disabled={!editor || source} aria-label={mobile ? undefined : 'Вставить блок'}
          onMouseDown={mobile ? event => event.preventDefault() : undefined}>
          <Plus size={16} aria-hidden="true" /> <span>{mobile ? 'Добавить' : 'Вставить'}</span>
        </button>
        {mobile ? <div className="description-format" role="group" aria-label="Форматирование текста">
          {!active?.dividerSelected && <>{formatButtons}{linkButton}</>}
          {deleteBlockButton}
        </div> : <button type="button" className="description-action" aria-pressed={source} disabled={!editor || uploading}
          onClick={toggleSource} title="Редактировать исходный Markdown">
          <Code2 size={15} aria-hidden="true" /> Markdown
        </button>}
      </div>
      <div id={`${id}-blocks`} ref={menu} className="description-popup description-insert-popup" popover="auto"
        onToggle={event => setMenuOpen(event.newState === 'open')}>
        <DescriptionBlockList items={menuBlocks} choose={item => {
          menu.current?.hidePopover()
          if (editor) item.run(editor)
        }} />
      </div>
  </>

  return (
    <section className="task-description" data-compose={compact || mobile || undefined} data-mobile-compose={mobile || undefined}
      aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`} className="sr-only">Описание</h2>
      {mobile ? toolbarHost && createPortal(toolbar, toolbarHost) : !compact && toolbar}
      <input ref={fileInput} type="file" multiple hidden onChange={event => {
        const files = Array.from(event.currentTarget.files ?? [])
        event.currentTarget.value = ''
        if (editor && files.length) {
          focusEditor(editor)
          void insertFiles(editor, files)
        }
      }} />
      <input ref={imageInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={event => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        const position = imagePosition.current
        imagePosition.current = null
        if (!editor || !file) return
        if (!isInlineImage(file.type)) {
          setFileError('Выберите изображение PNG, JPEG, WebP или GIF.')
          return
        }
        focusEditor(editor)
        void insertFiles(editor, [file], position === null ? undefined : Math.min(position, editor.state.doc.content.size))
      }} />
      <p className="sr-only" id={`${id}-hint`}>
        {source ? 'Первая строка с # задаёт название задачи. Ниже — описание.'
          : mobile ? 'Выделите текст для форматирования. В меню «Добавить» доступны списки и файлы.'
          : 'Дважды нажмите на текстовый блок или выделите текст для форматирования. На пустой строке можно вставить изображение. Введите / для выбора типа блока.'}
      </p>
      <div className="description-visual">
        <div ref={writing} className="description-writing">
          {sourceValue !== null && sourceParts && <div className="description-source-grid">
            <div className="description-prose description-source-mirror" aria-hidden="true">
              {sourceParts.titleEnd > 0 && <span className="description-source-block" data-description-title>
                {sourceValue.slice(0, sourceParts.titleEnd)}
              </span>}
              {sourceValue.slice(sourceParts.titleEnd, sourceParts.bodyStart)}
              {sourceBlocks.map(({ from, to }, index) => <Fragment key={from}>
                {sourceParts.body.slice(sourceBlocks[index - 1]?.to ?? 0, from)}
                <span className="description-source-block">{sourceParts.body.slice(from, to)}</span>
              </Fragment>)}
              {sourceParts.body.slice(sourceBlocks.at(-1)?.to ?? 0)}{'​'}
            </div>
            <textarea ref={sourceInput} className="drawer-description description-prose description-source" rows={1}
              value={sourceValue} autoCapitalize="off" spellCheck={false} aria-label="Исходный Markdown" aria-describedby={`${id}-hint`}
              onChange={event => { if (editor) updateSource(editor, event.currentTarget.value) }}
              onPaste={event => {
                if (!editor) return
                const { clipboardData, currentTarget } = event
                const file = clipboardData.files.length === 1 ? clipboardData.files[0] : null
                if (file && isMarkdownFile(file)) {
                  event.preventDefault()
                  void insertMarkdownFile(editor, file, currentTarget)
                  return
                }
                const markdown = clipboardMarkdown(clipboardData)
                if (!markdown) return
                event.preventDefault()
                pasteIntoSource(editor, currentTarget, markdown)
              }} />
          </div>}
          <div hidden={source} className="description-rich-editor">
            <DescriptionAttachments.Provider value={attachments}>
              <EditorContent editor={editor} />
            </DescriptionAttachments.Provider>
            {!mobile && emptyRow !== null && <div ref={imageRow} className="description-row-tools">
              <button type="button" className="description-action description-row-image" aria-label="Вставить изображение с устройства"
                title="Вставить изображение с устройства" disabled={uploading}
                onMouseDown={event => event.preventDefault()} onClick={() => {
                  imagePosition.current = emptyRow + 1
                  imageInput.current?.click()
                }}><ImagePlus size={19} aria-hidden="true" /></button>
            </div>}
          </div>
          {!mobile && editor && <DescriptionBlockHandles editor={editor} writing={writing} markdown={sourceValue}
            disabled={uploading} onMove={reorderBlock} />}
        </div>
        {!mobile && !source && editor && link === null && (
          <BubbleMenu ref={formatMenu} editor={editor} appendTo={popupRoot} className="description-popup description-format"
            options={{
              strategy: 'fixed', placement: active?.dividerSelected ? 'bottom-start' : 'top-start',
              offset: 8, flip: true, shift: { padding: 8 },
              onShow: () => {
                // Tiptap initializes the menu as absolute. Match the strategy before measuring inside a dialog.
                if (formatMenu.current) formatMenu.current.style.position = 'fixed'
              },
            }}
            shouldShow={({ editor: current, view, state }) => !source && view.hasFocus()
              && (selectedDescriptionBlock(state.selection) !== null
                || (!current.isActive('codeBlock') && (!state.selection.empty || current.isActive('link'))))}
            role="group" aria-label="Форматирование текста">
            {!active?.dividerSelected && <>{formatButtons}{linkButton}</>}
            {active?.link && allowedDescriptionUrl(active.link) && (
              <a href={active.link} target="_blank" rel="noopener noreferrer" title="Открыть ссылку" aria-label="Открыть ссылку"
                onMouseDown={event => event.preventDefault()} onClick={event => {
                  const attachment = attachments.find(entry => attachmentHref(entry.id) === active.link)
                  if (attachment) {
                    event.preventDefault()
                    onOpenAttachment(attachment)
                  }
                }}><ExternalLink size={15} aria-hidden="true" /></a>
            )}
            {deleteBlockButton}
          </BubbleMenu>
        )}
        {editor && link !== null && createPortal(
          <form ref={linkForm} className="description-popup description-link-form" data-mobile-compose={mobile || undefined}
            onSubmit={submitLink} onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              event.stopPropagation()
              event.currentTarget.requestSubmit()
              return
            }
            if (event.key !== 'Escape') return
            event.preventDefault()
            event.stopPropagation()
            setLink(null)
            focusEditor(editor)
          }}>
            <label htmlFor={`${id}-link`}>{link.image ? 'Адрес изображения' : 'Адрес ссылки'}</label>
            <div className="description-link-fields">
              <input ref={linkInput} id={`${id}-link`} inputMode="url" placeholder="https://…"
                value={link.value} aria-invalid={linkError || undefined} onChange={event => { setLink({ ...link, value: event.currentTarget.value }); setLinkError(false) }} />
              <button className="primary-button" type="submit">Применить</button>
              {!link.image && active?.link && <button className="description-action" type="button" title="Убрать ссылку" aria-label="Убрать ссылку"
                onClick={() => { editor.chain().focus().extendMarkRange('link').unsetLink().run(); setLink(null) }}>
                <Unlink2 size={16} aria-hidden="true" />
              </button>}
              <button className="description-action" type="button" onClick={() => { setLink(null); focusEditor(editor) }}>Отмена</button>
            </div>
          </form>, popupRoot(),
        )}
      </div>
      {fileError && <Notification tone="error" message={fileError} onDismiss={() => setFileError('')} />}
      {link && linkError && <Notification tone="error" message="Проверьте адрес и попробуйте ещё раз." />}
      {uploading && <Notification tone="info" message="Вставляем файл…" />}
    </section>
  )
}
