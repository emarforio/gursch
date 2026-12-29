import { useEffect, useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { useT } from '../../i18n'
import { TableScene } from './scene'
import type { Face, Scene3D } from './types'

export type Canvas3DProps = {
  scene: Scene3D
  /** The card reached with the keyboard, lifted as if it were pointed at. */
  focus?: Face | null
  onHand?: (face: Face) => void
  onFront?: (seat: number, face: Face) => void
  /** What lies on top of the picture, placed with `seatAt` and the like. */
  children: ReactNode
}

/** The 3D table filling its box. Loaded on demand, as it brings the 3D library with it. */
export default function Canvas3D({ scene, focus = null, onHand, onFront, children }: Canvas3DProps) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  const holder = useRef<HTMLDivElement>(null)
  const table = useRef<TableScene | null>(null)
  const calls = useRef({ onHand, onFront })
  useLayoutEffect(() => {
    calls.current = { onHand, onFront }
  })

  // Made anew when the language changes, as the values are printed on the cards.
  useLayoutEffect(() => {
    const made = new TableScene(box.current!, {
      label: t.common.card,
      newTag: t.play.newTag,
      onHand: (face) => calls.current.onHand?.(face),
      onFront: (seat, face) => calls.current.onFront?.(seat, face),
    })
    made.canvas.className = 'absolute inset-0 block touch-none rounded-2xl'
    made.canvas.setAttribute('aria-hidden', 'true')
    holder.current!.append(made.canvas)
    table.current = made
    return () => {
      table.current = null
      made.dispose()
    }
  }, [t])

  useLayoutEffect(() => table.current?.update(scene))
  useEffect(() => table.current?.setHover(focus), [focus])

  return (
    <div ref={box} className="absolute inset-0 isolate overflow-hidden rounded-2xl bg-[#15100c] [container-type:inline-size]">
      <div ref={holder} />
      {children}
    </div>
  )
}
