import type { ComponentPropsWithRef } from 'react'
import './growing-textarea.css'

type Props = Omit<ComponentPropsWithRef<'textarea'>, 'rows' | 'value'> & { value: string; wrapperClassName?: string }

export function GrowingTextarea({ value, wrapperClassName = '', ...props }: Props) {
  return (
    <div className={`growing-textarea ${wrapperClassName}`.trim()}>
      <span aria-hidden="true">{value}{'\u200b'}</span>
      <textarea {...props} rows={1} value={value} />
    </div>
  )
}
