import { useEffect, useRef } from 'react'
import { isInlineImage, isInlineVideo } from '../storage'
import type { Attachment } from '../types'
import { Icon } from '../ui/Icon'
import { Modal } from '../ui/Modal'

export function TaskFiles({ attachments, reading, onAdd, onOpen, onRemove }: {
  attachments: Attachment[]
  reading?: boolean
  onAdd?: (files: File[]) => void
  onOpen: (file: Attachment) => void
  onRemove: (id: string) => void
}) {
  return <section aria-labelledby="drawer-files-heading">
    <div className="detail-resource-head">
      <h2 id="drawer-files-heading" className={attachments.length ? undefined : 'sr-only'}>
        <span>Вложения</span> <span className="detail-file-count">{attachments.length}</span>
      </h2>
      {onAdd && <label className="file-button detail-file-button">
        <Icon name={reading ? 'loading' : 'attachment'} size={15} />
        Добавить файл
        <input type="file" multiple disabled={reading} onChange={event => {
          onAdd(Array.from(event.currentTarget.files ?? []))
          event.currentTarget.value = ''
        }} />
      </label>}
    </div>
    {attachments.length > 0 && <ul className="detail-file-list">
      {attachments.map(attachment => <li key={attachment.id}>
        <button className="detail-file-open" type="button" title={attachment.name} onClick={() => onOpen(attachment)}>
          <span className="detail-file-thumb" aria-hidden="true"><AttachmentThumb attachment={attachment} /></span>
          <span>{attachment.name}</span>
        </button>
        <button className="detail-file-remove" type="button" aria-label={`Удалить файл ${attachment.name}`} onClick={() => onRemove(attachment.id)}>
          <Icon name="close" size={15} />
        </button>
      </li>)}
    </ul>}
  </section>
}

function AttachmentThumb({ attachment }: { attachment: Attachment }) {
  if (isInlineImage(attachment.mime)) return <img src={attachment.dataUrl} alt={attachment.name} />
  if (isInlineVideo(attachment.mime)) return <video src={attachment.dataUrl} muted playsInline preload="metadata" />
  return <Icon name="attachment" size={16} />
}

export function TaskAttachmentPreview({ attachment, onClose }: { attachment: Attachment; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    const opener = document.activeElement
    dialog?.showModal()
    document.body.classList.add('modal-open')
    return () => {
      dialog?.close()
      document.body.classList.remove('modal-open')
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])

  const image = isInlineImage(attachment.mime)
  const video = isInlineVideo(attachment.mime)
  return <Modal ref={ref} className={image || video ? 'media-preview' : undefined}
    aria-labelledby="attachment-preview-title" onCancel={onClose} onBackdrop={onClose}>
    <header className="modal-header">
      <h2 id="attachment-preview-title" className="attachment-preview-title" title={attachment.name}>{attachment.name}</h2>
      <button type="button" className="icon-button" onClick={onClose} aria-label="Закрыть превью"><Icon name="close" /></button>
    </header>
    <div className="modal-body attachment-preview-body" onClick={event => {
      if (event.target === event.currentTarget) onClose()
    }}>
      {image ? <img src={attachment.dataUrl} alt={attachment.name} /> : video
        ? <video src={attachment.dataUrl} aria-label={attachment.name} controls autoPlay playsInline />
        : <a className="file-preview-card" href={attachment.dataUrl} download={attachment.name}>
          <Icon name="attachment" />
          <span>{attachment.name}</span>
          <small>{attachment.mime || 'Файл'}</small>
        </a>}
    </div>
  </Modal>
}
