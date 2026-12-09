import type { StatusKey } from '../types'
import { statusDef } from '../data/options'

export const statusColor = (key: StatusKey) => `var(--s-${key})`

export function StatusBadge({ status }: { status: StatusKey }) {
  return (
    <span className="badge" style={{ color: `var(--s-${status})`, background: `var(--s-${status}-bg)` }}>
      {statusDef(status).label}
    </span>
  )
}
