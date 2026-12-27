export type Player = {
  id: string
  name: string
  avatar?: string
  /** Guests are temporary players: kept for history and stats, hidden from the regular list. */
  guest: boolean
  createdAt: number
  /** The account this player is. Set on the player made when the user adds themselves. */
  uid?: string
}

export type DealRule = {
  mode: 'fixed' | 'loserScore' | 'difference'
  fixed?: number
  /** 0 caps at the largest possible deal, 1 at one card below it. */
  capBelowMax: number
}

export type SessionConfig = {
  /** Decks of cards mixed together, 1 to MAX_DECKS. Missing in games from before this could be chosen: one deck. */
  decks?: number
  startCards: number
  dealRule: DealRule
  formula: string
}

/** Cards each player finished on: 1 single, 2 doffel, 3 troffel, 4 foffel, and with several decks 5-offel and up. */
export type Finish = number

export type Scores = Record<string, number>

export type Round = {
  id: string
  at: number
  /** Player ids in clockwise order for this round. */
  seats: string[]
  cardsDealt: number
  finish: Finish
  scores: Scores
  /** Only set when a tie had to be resolved. */
  lastTrickLeaderId?: string
  winnerId: string
  loserId: string
  formula: string
  /** What the loser owes the winner. */
  amount: number
}

export type SessionPlayer = Pick<Player, 'id' | 'name' | 'avatar'>

export type Session = {
  id: string
  /** The account that keeps the score: whoever saved a table game, or the host of an online one. */
  ownerUid?: string
  /** The accounts that have this session in their history, always including the owner. Only set in the cloud. */
  participants?: string[]
  /** What the game is called, or empty when it goes by its date. */
  name: string
  createdAt: number
  endedAt?: number
  shared: boolean
  config: SessionConfig
  players: SessionPlayer[]
  seats: string[]
  /** Manual override of the suggested deal for the next round. */
  dealOverride?: number
  /** The code of the online lobby, for a game played online. The server keeps its score, so nobody can edit its rounds. */
  lobby?: string
  rounds: Round[]
}

export const DEFAULT_FORMULA = '(max_score - min_score) * 2'

export const DEFAULT_CONFIG: SessionConfig = {
  decks: 1,
  startCards: 6,
  dealRule: { mode: 'difference', capBelowMax: 1 },
  formula: DEFAULT_FORMULA,
}
