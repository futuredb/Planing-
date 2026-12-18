import type { ReactNode } from 'react'
import { Icon } from './Icon'

export function DisclosureSummary({ id, children }: { id?: string; children: ReactNode }) {
  return <summary id={id} className="disclosure-summary">
    <Icon name="right" size={14} className="disclosure-chevron" />
    <span>{children}</span>
  </summary>
}
