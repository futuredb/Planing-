import { lazy, Suspense, type ComponentProps } from 'react'
import { createPortal } from 'react-dom'
import { GrowingTextarea } from '../ui/GrowingTextarea'
import { Notification } from '../ui/Notifications'
import { hasTaskText } from './task-description-content'

type TitleProps = Omit<ComponentProps<typeof GrowingTextarea>, 'className' | 'wrapperClassName'> & { compact?: boolean }
type DescriptionProps = ComponentProps<typeof import('./TaskDescription').default>

export function TaskTitleField({ compact = false, ...props }: TitleProps) {
  return <GrowingTextarea {...props}
    className={compact ? 'quick-task-title' : 'drawer-title'}
    wrapperClassName={compact ? undefined : 'detail-editor detail-title-editor'}
    placeholder="Название задачи" aria-label="Название задачи" />
}

function PlainTaskDescription({ body, onChange, onAttachFile, toolbarHost }: Pick<DescriptionProps, 'body' | 'onChange' | 'onAttachFile' | 'toolbarHost'>) {
  return <>
    <Notification message="Форматирование недоступно. Можно добавить обычное описание." />
    {onAttachFile && toolbarHost && createPortal(
      <button type="button" className="secondary-button" onClick={onAttachFile}>Добавить файл</button>, toolbarHost)}
    <GrowingTextarea aria-label="Описание задачи" placeholder="Описание задачи" value={body}
      wrapperClassName={onAttachFile ? 'detail-editor' : undefined}
      className={onAttachFile ? 'drawer-description' : undefined}
      onChange={event => {
        const text = event.currentTarget.value
        onChange(text, undefined, hasTaskText(text))
      }} />
  </>
}

const TaskDescription = lazy<typeof import('./TaskDescription').default>(() =>
  import('./TaskDescription').catch(() => ({ default: PlainTaskDescription })))

export function TaskDescriptionField(props: DescriptionProps) {
  return <Suspense fallback={<p className={props.compact ? 'quick-task-loading' : 'field-label'} role="status">Загружаем описание…</p>}>
    <TaskDescription {...props} />
  </Suspense>
}
