/** The game's own emotes, with the cucumber it is also named after. Drawn in ui/online/Gurka.tsx. */
export const GURKAS = ['furious', 'smug', 'crying', 'laughing', 'doffel', 'broke', 'sleeping', 'sliced'] as const

export type GurkaName = (typeof GURKAS)[number]

/** What players can send during a game. The same list is in firestore.rules, which refuses anything else. */
export const EMOTES = [...GURKAS, '😂', '💩', '👏', '🧂', '🎻', '🤡', '🐔', '🍀'] as const

export type Emote = (typeof EMOTES)[number]

/** The cucumber an emote stands for, or null when it is an ordinary emoji. */
export const gurkaOf = (emote: string): GurkaName | null => GURKAS.find((g) => g === emote) ?? null
