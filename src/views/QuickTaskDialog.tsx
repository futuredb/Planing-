import { Notification } from '../ui/Notifications'
import { Maximize2, SlidersHorizontal, Zap } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { criteriaScore } from '../../priority-score.mjs'
import { AssigneePicker } from '../AssignedFace'
import { unplacedStage, type MatrixStage } from '../matrix-stages'
import { isSprintLane } from '../sprint-order'
import { filesToAttachments, taskFilesMayFit } from '../storage'
import type { NewTaskInput } from '../store'
import { useStore } from '../store-context'
import type { Attachment, Lane } from '../types'
import { Icon } from '../ui/Icon'
import { Modal } from '../ui/Modal'
import { Select } from '../ui/Select'
import { CompactPriorityPicker } from './CompactPriorityPicker'
import { DrawerScoreDetails, DrawerScoreField } from './DrawerScore'
import { MatrixStageIcon } from './MatrixStageSettings'
import { MobileTaskComposer } from './MobileTaskComposer'
import { TaskAttachmentPreview, TaskFiles } from './TaskAttachments'
import { TaskProperties, TaskStatusSelect } from './TaskProperties'
import { TaskTitleField, TaskDescriptionField } from './TaskTextFields'
import { attachmentHref, hasTaskText } from './task-description-content'
import './quick-task-dialog.css'

export function TaskComposer({ initialStage, stages, detailed, mobile, onExpand, onBack, onCreate, onClose }: {
  initialStage: MatrixStage['id']
  stages: MatrixStage[]
  detailed: boolean
  mobile: boolean
  onExpand: () => void
  onBack: () => void
  onCreate: (draft: NewTaskInput, createMore: boolean) => boolean
  onClose: () => void
}) {
  const { state, weekId } = useStore()
  const dialog = useRef<HTMLDialogElement>(null)
  const titleField = useRef<HTMLTextAreaElement>(null)
  const mobileFileInput = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (!mobile) titleField.current?.focus({ preventScroll: true })
  }, [detailed, mobile])
  useEffect(() => {
    if (!detailed) return
    const previous = document.title
    document.title = 'Новая задача · Funban'
    return () => { document.title = previous }
  }, [detailed])
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState({ body: '', hasContent: false })
  const [documentKey, setDocumentKey] = useState(0)
  const [stageId, setStageId] = useState<string>(initialStage)
  const [selectedStatus, setSelectedStatus] = useState<Lane | null>(null)
  const [assigneeId, setAssigneeId] = useState<string | null>(null)
  const [scores, setScores] = useState<Record<string, number>>({})
  const [relatedIds, setRelatedIds] = useState<string[]>([])
  const scoreMenu = useRef<HTMLDivElement>(null)
  const [attachments, setAttachments] = useState<NewTaskInput['attachments']>([])
  const [inlineFiles, setInlineFiles] = useState<NewTaskInput['attachments']>([])
  const [reading, setReading] = useState(false)
  const [inserting, setInserting] = useState(false)
  const [fileError, setFileError] = useState('')
  const [submitError, setSubmitError] = useState('')
  const [createMore, setCreateMore] = useState(false)
  const [preview, setPreview] = useState<Attachment | null>(null)
  const [mobileToolbar, setMobileToolbar] = useState<HTMLDivElement | null>(null)

  const fallbackStage = unplacedStage(stages)
  const columns = stages.length ? stages : [fallbackStage]
  const selectedStage = columns.find(entry => entry.id === stageId) ?? fallbackStage
  const lane = selectedStatus ?? (selectedStage.id === 'inbox' ? 'inbox' : 'backlog')
  const stage = lane === 'backlog' && selectedStage.id === 'inbox' ? fallbackStage : selectedStage
  const compactColumn = lane === 'inbox' && columns.some(column => column.id === 'inbox') ? 'inbox' : stage.id
  const assignee = state.members.find(member => member.id === assigneeId)
  const priority = criteriaScore(scores, state.criteria)
  const priorityValue = priority?.toLocaleString('ru-RU')
  const hasTitle = hasTaskText(title)
  const uploading = reading || inserting
  const canCreate = !uploading && Boolean(hasTitle || description.hasContent || attachments.length)
  const visibleFiles = [...attachments, ...inlineFiles.filter(file => description.body.includes(attachmentHref(file.id)))]
  const sprintClosed = state.sprints.some(sprint => sprint.id === weekId && sprint.closed)
  const close = () => dialog.current?.close()

  async function addFiles(files: File[]) {
    if (!files.length) return
    if (!taskFilesMayFit(files)) {
      setFileError('Файлы слишком большие. Выберите файлы меньшего размера.')
      return
    }
    setReading(true)
    setFileError('')
    try {
      const next = await filesToAttachments(files)
      setAttachments(current => [...current, ...next])
    } catch {
      setFileError('Не удалось прочитать файл. Попробуйте добавить его ещё раз.')
    } finally {
      setReading(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!canCreate || ((mobile || !detailed) && !dialog.current?.open)) return
    if (isSprintLane(lane) && sprintClosed) {
      setSubmitError('Спринт закрыт. Выберите другой статус задачи.')
      return
    }
    const { body, hasContent } = description
    const savedTitle = hasTitle ? title.trim() : (!hasContent && attachments.length ? attachments[0].name : 'Без названия')
    const selectedScores = Object.fromEntries(state.criteria.filter(c => scores[c.id] > 0).map(c => [c.id, scores[c.id]]))
    if (!onCreate({
      title: savedTitle, body, stage: stage.id, lane, assigneeId: assignee?.id ?? null,
      scores: selectedScores, attachments: visibleFiles, relatedIds,
    }, createMore)) {
      setSubmitError('Задача не помещается в запрос на сохранение. Уменьшите объём текста или вложений и попробуйте снова.')
      return
    }
    setSubmitError('')
    setFileError('')
    if (!createMore) {
      if (!detailed) close()
      return
    }
    setTitle('')
    setDescription({ body: '', hasContent: false })
    setAttachments([])
    setInlineFiles([])
    setDocumentKey(key => key + 1)
    setScores({})
    setRelatedIds([])
    scoreMenu.current?.hidePopover()
    titleField.current?.focus()
  }

  function handleFormKey(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
      event.preventDefault()
      event.currentTarget.requestSubmit()
    }
  }

  const titleInput = <TaskTitleField compact={!detailed} autoComplete="off" enterKeyHint={detailed ? 'next' : 'done'}
    ref={titleField} value={title} onChange={event => setTitle(event.target.value.replace(/\r?\n/g, ' '))}
    onKeyDown={event => {
      if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.metaKey || event.ctrlKey) return
      event.preventDefault()
      if (detailed) {
        event.currentTarget.form?.querySelector<HTMLElement>('.description-source, .ProseMirror.description-prose, textarea[aria-label="Описание задачи"]')?.focus()
      } else {
        event.currentTarget.form?.requestSubmit()
      }
    }} />
  const descriptionInput = <TaskDescriptionField key={documentKey} compose compact={!detailed} title={title} body={description.body} attachments={[...attachments, ...inlineFiles]}
    onAttachFile={mobile ? () => mobileFileInput.current?.click() : undefined}
    toolbarHost={mobile ? mobileToolbar : undefined}
    onChange={(body, files, hasContent = false, nextTitle) => {
      if (nextTitle !== undefined) setTitle(nextTitle)
      setDescription({ body, hasContent })
      if (files) setInlineFiles(current => [...current, ...files])
    }}
    onUploadingChange={setInserting}
    onOpenAttachment={attachment => {
      if (detailed) { setPreview(attachment); return }
      const link = document.createElement('a')
      link.href = attachment.dataUrl
      link.download = attachment.name
      link.click()
    }} />
  const textFields = <>{titleInput}{descriptionInput}</>

  const filePicker = <label className="file-button quick-task-attach" title="Прикрепить файлы">
    <Icon name={reading ? 'loading' : 'attachment'} size={18} />
    <input type="file" multiple aria-label="Прикрепить файлы" disabled={reading} onChange={event => {
      void addFiles(Array.from(event.target.files ?? []))
      event.target.value = ''
    }} />
  </label>

  const fileList = attachments.length > 0 && <ul className="quick-task-files" aria-label="Вложения">
    {attachments.map(file => <li key={file.id}><Icon name="attachment" size={14} />
      <span title={file.name}>{file.name}</span>
      <button type="button" aria-label={`Убрать файл ${file.name}`}
        onClick={() => setAttachments(current => current.filter(entry => entry.id !== file.id))}><Icon name="close" size={14} /></button>
    </li>)}
  </ul>
  function selectColumn(value: string) {
    setStageId(value)
    setSelectedStatus(null)
  }

  const columnPicker = isSprintLane(lane) || lane === 'archive'
    ? <TaskStatusSelect className="quick-task-select" value={lane} onChange={setSelectedStatus} sprintClosed={sprintClosed} />
    : <Select className="quick-task-select" ariaLabel="Колонка" value={compactColumn} showValueTitle
        onValueChange={selectColumn}
        options={columns.map(entry => ({ value: entry.id, label: entry.title, visual: <MatrixStageIcon stage={entry} /> }))} />
  const updateScore = (id: string, value: number) => setScores(current => ({ ...current, [id]: value }))
  const priorityPicker = state.criteria.length > 0 && <CompactPriorityPicker button={{
    className: 'quick-task-chip quick-task-priority',
    'aria-label': priorityValue === undefined ? 'Приоритет не задан' : `Приоритет ${priorityValue} из 10`,
    title: 'Приоритет',
  }}
    menuRef={scoreMenu} criteria={state.criteria} scores={scores} onScore={updateScore}>
    <Zap size={15} aria-hidden="true" />
    <span className="quick-task-total">{priorityValue ?? '—'}</span>
  </CompactPriorityPicker>
  const assigneePicker = <AssigneePicker value={assignee?.id ?? null} onChange={setAssigneeId} />

  const repeat = <button type="button" className="quick-task-repeat" role="switch" aria-checked={createMore}
    onClick={() => setCreateMore(!createMore)}><span aria-hidden="true" />Создать ещё</button>
  const actions = <div className="quick-task-actions">
    {repeat}
    <button type="submit" className="primary-button" disabled={!canCreate}>Добавить</button>
  </div>

  const feedback = <>
    {reading && <Notification tone="info" message="Читаем файлы…" />}
    {fileError && <Notification tone="error" message={fileError} onDismiss={() => setFileError('')} />}
    {submitError && <Notification tone="error" message={submitError} onDismiss={() => setSubmitError('')} />}
  </>

  const properties = <TaskProperties
    draft={{ assigneeId: assignee?.id ?? null, lane, column: compactColumn, authorId: state.currentMemberId, scores, relatedIds }}
    onAssigneeChange={setAssigneeId} onStatusChange={setSelectedStatus} onColumnChange={selectColumn}
    onScore={updateScore}
    onLink={id => setRelatedIds(current => [...current, id])}
    onUnlink={id => setRelatedIds(current => current.filter(entry => entry !== id))}
    mobileDraft={mobile} footer={mobile ? repeat : actions} />
  const files = <div className="detail-resources">
    <TaskFiles attachments={visibleFiles} reading={reading}
      onAdd={mobile ? undefined : files => { void addFiles(files) }} onOpen={setPreview} onRemove={id => {
        setAttachments(current => current.filter(file => file.id !== id))
        setInlineFiles(current => current.filter(file => file.id !== id))
      }} />
  </div>
  const attachmentPreview = preview && <TaskAttachmentPreview attachment={preview} onClose={() => setPreview(null)} />

  if (mobile) return <>
    <MobileTaskComposer dialog={dialog} canCreate={canCreate} onSubmit={submit} onFormKey={handleFormKey}
      onClose={onBack} feedback={feedback} properties={properties}
      scores={<>
        <DrawerScoreField score={priority} />
        <DrawerScoreDetails item={{ scores }} criteria={state.criteria} alwaysShowCriteria onScore={updateScore} />
      </>}
      details={<div className="mobile-compose-details drawer-details">
        <div className="mobile-compose-toolbar" ref={setMobileToolbar} />
        <div className="mobile-compose-writing">{textFields}</div>
        <input ref={mobileFileInput} type="file" multiple hidden aria-label="Прикрепить файлы" disabled={reading}
          onChange={event => {
            void addFiles(Array.from(event.currentTarget.files ?? []))
            event.currentTarget.value = ''
          }} />
        {visibleFiles.length > 0 && files}
      </div>} />
    {attachmentPreview}
  </>

  if (detailed) return <>
    <form className="task-sheet task-create-sheet" onSubmit={submit} onKeyDown={handleFormKey}>
      <header className="drawer-head">
        <button type="button" className="icon-button task-back" onClick={onBack} aria-label="Назад" title="Назад">
          <Icon name="left" size={18} />
        </button>
        <h1 id="quick-task-heading">Новая задача</h1>
        <button type="button" className="icon-button task-properties-jump" aria-label="Свойства задачи" title="Свойства задачи"
          onClick={event => event.currentTarget.form?.querySelector<HTMLElement>('#task-properties-heading')?.focus()}><SlidersHorizontal size={15} aria-hidden="true" /></button>
      </header>
      <div className="task-columns">
        <div className="drawer-content">
          <div className="drawer-section drawer-details">
            {textFields}
            {files}
          </div>
        </div>
        {properties}
        {feedback}
      </div>
    </form>
    {attachmentPreview}
  </>

  return <Modal ref={dialog} className="quick-task-dialog" openOnMount aria-labelledby="quick-task-heading" onClose={onClose} onBackdrop={close}>
    <header className="modal-header quick-task-header">
      <button type="button" className="icon-button quick-task-expand" title="Открыть на отдельной странице"
        aria-label="Открыть на отдельной странице" disabled={uploading} onClick={onExpand}><Maximize2 size={16} /></button>
      <div className="quick-task-path">
        <span><Icon name="backlog" size={15} />Задачи</span><Icon name="right" size={13} />
        <h2 id="quick-task-heading">Новая задача</h2>
      </div>
      <button type="button" className="icon-button" title="Закрыть" aria-label="Отмена" onClick={close}><Icon name="close" /></button>
    </header>
    <form className="modal-form" onSubmit={submit} onKeyDown={handleFormKey}>
      <div className="modal-body quick-task-body">
        {textFields}
        {fileList}
      </div>
      <footer className="quick-task-footer">
        <div className="quick-task-properties">
          {filePicker}
          <div className="quick-task-controls">
            <div className="quick-task-property-controls" role="group" aria-label="Свойства задачи">
              {columnPicker}
              {priorityPicker}
              {assigneePicker}
            </div>
            {actions}
          </div>
        </div>
        {feedback}
      </footer>
    </form>
  </Modal>
}
