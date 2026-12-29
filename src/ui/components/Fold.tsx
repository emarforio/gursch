import { useState } from 'react'
import type { ReactNode } from 'react'
import { Icon } from './Icon'

/** The parts that are folded, kept on the device. */
const KEY = 'gursch.v1.folded'

function readFolded(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(saved) ? saved.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}

function saveFolded(id: string, folded: boolean) {
  try {
    const others = readFolded().filter((x) => x !== id)
    localStorage.setItem(KEY, JSON.stringify(folded ? [...others, id] : others))
  } catch {
    // Not essential: it is open again next time.
  }
}

type Props = {
  /** What it is remembered by. Without one it cannot be folded and is only a heading with its content. */
  id?: string
  title: string
  className?: string
  /** Classes for the heading, such as its padding inside a box. */
  heading?: string
  children: ReactNode
}

/** A part of a page under a heading that can be folded away. The choice is remembered on the device. */
export function Fold({ id, title, className = '', heading = 'pb-2', children }: Props) {
  const [open, setOpen] = useState(() => id === undefined || !readFolded().includes(id))
  if (id === undefined) {
    return (
      <div className={className}>
        <h2 className={`font-semibold ${heading}`}>{title}</h2>
        {children}
      </div>
    )
  }
  return (
    <details
      className={className}
      open={open}
      onToggle={(e) => {
        const now = e.currentTarget.open
        if (now === open) return
        setOpen(now)
        saveFolded(id, !now)
      }}
    >
      <summary className={`flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden ${heading}`}>
        <h2 className="font-semibold">{title}</h2>
        <Icon name={open ? 'up' : 'down'} size={18} className="text-muted" />
      </summary>
      {children}
    </details>
  )
}
