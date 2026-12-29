import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

/**
 * Holds a page's main action at the bottom of the screen, within reach of a
 * thumb. It stays in view while the page scrolls. The page's <section> must be
 * `flex flex-1 flex-col` so the bar is pushed down when the page is short.
 *
 * While there is more of the page underneath it, the bar gets a top edge and
 * a soft shadow, so it is plain that it lies over content you can scroll to.
 */
export function BottomBar({ children }: { children: ReactNode }) {
  const end = useRef<HTMLDivElement>(null)
  const [over, setOver] = useState(false)

  useEffect(() => {
    const el = end.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    // The marker sits at the bottom edge the bar would have without sticking: out of view means the bar covers content.
    // The bar sticks above the scroller's bottom padding (the phone's safe area), so that strip does not count as in view.
    const root = el.closest('main')
    const inset = root ? parseFloat(getComputedStyle(root).paddingBottom) || 0 : 0
    const watch = new IntersectionObserver(([entry]) => setOver(!entry!.isIntersecting), { root, rootMargin: `0px 0px -${inset}px 0px` })
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  return (
    <>
      <div
        className={`sticky bottom-0 -mx-4 mt-auto px-4 pt-6 pb-4 transition-[background-color,box-shadow] duration-200 ${
          over ? 'border-t border-line bg-surface shadow-[0_-8px_20px_-6px_rgba(0,0,0,0.18)]' : 'border-t border-transparent bg-bg'
        }`}
      >
        {children}
      </div>
      {/* The negative bottom margin, which cancels the page's padding, must be here: on the bar it would lift the marker. */}
      <div ref={end} aria-hidden className="-mt-px -mb-5 h-px shrink-0" />
    </>
  )
}
