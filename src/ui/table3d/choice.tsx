import { Component } from 'react'
import type { ReactNode } from 'react'
import { create } from 'zustand'
import { useT } from '../../i18n'
import { Button } from '../components/Button'
import { Icon } from '../components/Icon'

/**
 * Whether the table is shown in 3D on a wide screen. Kept on the device and
 * never synced. Nothing here imports the 3D library, which is only loaded once
 * the 3D table is shown.
 */
const KEY = 'gursch.v1.table3d'

function saved(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on'
  } catch {
    return false
  }
}

type Choice = {
  on: boolean
  /** The device could not show it, such as without WebGL. The flat table is shown until it is asked for again. */
  failed: boolean
}

export const useTable3D = create<Choice>(() => ({ on: saved(), failed: false }))

function setTable3D(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, 'on')
    else localStorage.removeItem(KEY)
  } catch {
    // Storage is blocked. The choice lasts until the page is closed.
  }
  useTable3D.setState({ on, failed: false })
}

/** Goes back to the flat table, without forgetting the choice. */
export const table3DFailed = () => useTable3D.setState({ failed: true })

/** Turns the 3D table on and off. Shown on wide screens only. */
export function Table3DButton({ className = '' }: { className?: string }) {
  const t = useT()
  const { on, failed } = useTable3D()
  const active = on && !failed
  return (
    <>
      {failed && (
        <p className="self-center text-sm text-bad" role="alert">
          {t.table3d.failed}
        </p>
      )}
      <Button
        size="sm"
        variant={active ? 'primary' : 'plain'}
        className={`flex shrink-0 items-center gap-1.5 ${className}`}
        aria-pressed={active}
        title={active ? t.table3d.turnOff : t.table3d.turnOn}
        onClick={() => setTable3D(!active)}
      >
        <Icon name="cube" size={18} />
        {t.table3d.label}
      </Button>
    </>
  )
}

/** Shows the flat table when the 3D one cannot be loaded or drawn. */
export class Table3DBoundary extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false }
  static getDerivedStateFromError() {
    return { broken: true }
  }
  override componentDidCatch(error: unknown) {
    console.error('The 3D table could not be shown', error)
    table3DFailed()
  }
  override render() {
    return this.state.broken ? null : this.props.children
  }
}
