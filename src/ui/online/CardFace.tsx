import type { ReactElement } from 'react'
import { suitOf, valueOf } from '../../domain/game/cards'
import type { Card } from '../../domain/game/cards'
import { useT } from '../../i18n'

const SUITS = ['♠', '♥', '♦', '♣'] as const

export type CardSize = 'lg' | 'md' | 'sm' | 'xs'

type Props = {
  card: Card
  /** `lg` in the hand, the others on the table. */
  size?: CardSize
  selected?: boolean
  /** A card just got in a trade, marked so it is easy to spot in the hand. */
  fresh?: boolean
  onClick?: () => void
  disabled?: boolean
  /** On the table after an open trade: whether the player took this card or left it. */
  mark?: 'taken' | 'left'
}

const boxes: Record<CardSize, string> = {
  lg: 'h-21 w-14 rounded-lg',
  md: 'h-16 w-12 rounded-lg',
  sm: 'h-12 w-9 rounded-md',
  xs: 'h-9 w-6.5 rounded',
}

const corners = {
  md: 'top-1 left-1.5 gap-0.5 text-lg',
  sm: 'top-1 left-1 gap-0.5 text-sm',
  xs: 'top-0.5 left-0.5 text-[11px]',
}

/**
 * A playing card, white like a real one in both themes. Only the value counts
 * in Gursch; the suit is shown so the cards look like cards. The value sits in
 * the top left corner so it stays readable when cards overlap.
 */
export function CardFace({ card, size = 'lg', selected, fresh, onClick, disabled, mark }: Props) {
  const t = useT()
  const value = valueOf(card)
  const suit = SUITS[suitOf(card)]
  const red = suitOf(card) === 1 || suitOf(card) === 2
  const label = t.common.faceCards[value] ?? String(value)
  const name = fresh ? `${label}, ${t.play.newCard}` : mark ? `${label}, ${mark === 'taken' ? t.play.takenCard : t.play.leftCard}` : label
  const lift = selected ? '-translate-y-3 ring-3 ring-accent shadow-lg' : fresh ? 'ring-2 ring-amber-400 shadow-sm' : 'ring-1 ring-black/15 shadow-sm'
  // A card that was left is shaded like one that cannot be picked in the hand, and never see-through.
  const marked = mark === 'taken' ? '-translate-y-1 ring-2 ring-amber-400' : mark === 'left' ? 'ring-1 ring-black/40 brightness-60 grayscale' : ''
  const cls = `relative block shrink-0 select-none bg-card transition-transform ${red ? 'text-card-red' : 'text-card-text'} ${boxes[size]} ${marked || lift}`
  const content =
    size === 'lg' ? (
      <>
        <span className="absolute top-1 left-1.5 flex flex-col items-center leading-none">
          <span className="text-xl font-bold">{t.common.card(value)}</span>
          <span aria-hidden className="text-base">
            {suit}
          </span>
        </span>
        <span aria-hidden className="absolute right-1.5 bottom-1 text-3xl leading-none">
          {suit}
        </span>
        {fresh && (
          // On the left and narrow, so it still shows when the next card covers all but the edge of this one.
          <span aria-hidden className="absolute bottom-0 left-0 min-w-5.5 rounded-tr-md rounded-bl-lg bg-amber-400 px-px text-center text-[9px] leading-4 font-bold text-black uppercase">
            {t.play.newTag}
          </span>
        )}
      </>
    ) : (
      <span className={`absolute flex flex-col items-center leading-none ${corners[size]}`}>
        <span className="font-bold">{t.common.card(value)}</span>
        <span aria-hidden>{suit}</span>
      </span>
    )
  if (!onClick) {
    return (
      <span className={cls} role="img" aria-label={name}>
        {content}
      </span>
    )
  }
  return (
    // Shaded rather than see-through, as overlapping cards would show through each other.
    <button type="button" className={`${cls} disabled:brightness-60 disabled:grayscale`} onClick={onClick} disabled={disabled} aria-pressed={selected} aria-label={name}>
      {content}
    </button>
  )
}

/** A face-up card as a small tag, for cards everyone has seen in a hand. */
export function CardTag({ card }: { card: Card }) {
  const t = useT()
  const value = valueOf(card)
  const red = suitOf(card) === 1 || suitOf(card) === 2
  return (
    <span
      className={`inline-flex h-4.5 items-center rounded-sm bg-card px-1 text-[11px] leading-none font-bold ring-1 ring-black/15 ${red ? 'text-card-red' : 'text-card-text'}`}
      role="img"
      aria-label={t.common.faceCards[value] ?? String(value)}
    >
      {t.common.card(value)}
      <span aria-hidden>{SUITS[suitOf(card)]}</span>
    </span>
  )
}

/**
 * A row of cards. When there is not room for all of them side by side they
 * overlap, with each value still showing in its corner. A hand too large for
 * that scrolls sideways.
 */
export function Fan({ width, children }: { width: string; children: ReactElement[] }) {
  const count = children.length
  return (
    // The padding keeps a lifted card and its outline inside the part that scrolls.
    <div className="-mx-1 -mt-3 flex justify-center-safe overflow-x-auto px-1 pt-3.5 pb-1 [scrollbar-width:thin]">
      {children.map((child, i) => (
        <div
          key={child.key ?? i}
          className="shrink-0"
          style={i < count - 1 ? { width: `max(1.375rem, min(calc(${width} + 0.375rem), calc((100% - ${width}) / ${Math.max(count - 1, 1)})))` } : undefined}
        >
          {child}
        </div>
      ))}
    </div>
  )
}

/** A short text list of card values, such as "3, 7, K". */
export function cardList(cards: Card[], card: (value: number) => string): string {
  return cards.map((c) => card(valueOf(c))).join(', ')
}
