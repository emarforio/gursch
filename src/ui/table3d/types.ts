import type { Plate } from './textures'

/** What the 3D table shows. Plain data, so nothing that uses it has to load the 3D library. */

/**
 * What is printed on a card: a playing card by its number, a value alone where
 * no suit was recorded, or a sum of several cards.
 */
export type Face = `c${number}` | `v${number}` | `s${number}`

/** Where a card goes when it leaves the felt: back to its player, or to the discard pile. */
export type Exit = 'hand' | 'discard'

export type FrontCard = {
  face: Face
  /** A card can lie on the felt and be in this player's hand at once, such as the face-up card of the deal. It is then drawn twice. */
  copy?: boolean
  selected?: boolean
}

export type Seat3D = {
  id: string
  /** Cards held, drawn from the back. 0 for this player, whose hand is `own`. */
  held: number
  /** The cards lying on the felt in front of the player. */
  front: FrontCard[]
  exit: Exit
  /** Whether the front cards come from the deck, and not from the player's hand. */
  dealt: boolean
  /** The name card behind their cards. */
  plate: Plate
  /** What they have won or lost, laid out in chips, or null when it is not known. */
  money: number | null
  /** Whether the front cards lead the trick, or took it. */
  lead: boolean
}

export type HandCard = { face: Face; selected: boolean; disabled: boolean; fresh: boolean }

export type Scene3D = {
  /** Clockwise, the first at the bottom. */
  seats: Seat3D[]
  /** This player's hand, or null for someone watching. */
  own: HandCard[] | null
  /** Whose turn it is, as an index in `seats`. */
  turn: number | null
  /** The piles in the middle, or null to leave them out. */
  piles: { deck: number; discard: number } | null
  /** Lines printed on the felt in the middle, the first small, the second large. */
  print: string[]
}

/** The place of a point of the scene on the page, for what is drawn on top of it. The scene keeps these up to date. */
export const at = (point: string) => ({ left: `var(--${point}-x, -999px)`, top: `var(--${point}-y, -999px)` })
/** The middle of a name card. */
export const seatAt = (i: number) => at(`seat${i}`)
/** Covers the part of a name board that is seen above the cards, turned like it. */
export const onBoard = (i: number) => ({
  ...seatAt(i),
  width: `var(--seat${i}-w, 0px)`,
  height: `var(--seat${i}-h, 0px)`,
  transform: `translate(-50%, -50%) rotate(var(--seat${i}-turn, 0rad))`,
})

/** How long a card played is on its way. Longer than on the flat table, as there is more to see. */
export const PLAY_MS = 750
export const cardsAt = (i: number) => at(`cards${i}`)
/** Just above the front cards. */
export const aboveCardsAt = (i: number) => at(`above${i}`)
export const deckAt = at('deck')
export const discardAt = at('discard')
