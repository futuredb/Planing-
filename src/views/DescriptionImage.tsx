import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import { useContext } from 'react'
import { isInlineImage } from '../storage'
import { allowedDescriptionUrl, attachmentHref, DescriptionAttachments } from './task-description-content'

export function DescriptionImage({ node }: NodeViewProps) {
  const { src, alt, title } = node.attrs as { src?: string; alt?: string; title?: string }
  const attachments = useContext(DescriptionAttachments)
  const attachment = attachments.find(entry => attachmentHref(entry.id) === src)
  const image = src?.startsWith('/api/attachments/')
    ? attachment && isInlineImage(attachment.mime) && attachment.dataUrl
    : src && allowedDescriptionUrl(src) && !/^(?:mailto|tel):/i.test(src) && src
  return (
    <NodeViewWrapper as="span" className="description-image" contentEditable={false} draggable data-drag-handle>
      {image
        ? <img src={image} alt={alt ?? ''} title={title} loading="lazy" referrerPolicy="no-referrer" />
        : <span className="description-missing-image">{alt ? `Изображение недоступно · ${alt}` : 'Изображение недоступно'}</span>}
    </NodeViewWrapper>
  )
}
