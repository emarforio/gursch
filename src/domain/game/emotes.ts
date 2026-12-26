/** What players can send during a game. The same list is in firestore.rules, which refuses anything else. */
export const EMOTES = ['😂', '😭', '😡', '🤔', '😎', '😱', '🥳', '😴', '👏', '🔥', '💩', '🍺'] as const

export type Emote = (typeof EMOTES)[number]
