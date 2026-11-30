import { EMOJIS } from '../../domain/game/lobby'
import { useT } from '../../i18n'

type Props = {
  value: string
  onChange: (emoji: string) => void
  /** Avatars other players in the lobby already have. They can still be picked, but are shown as taken. */
  taken?: string[]
}

/** A grid of avatars to pick from. */
export function EmojiPicker({ value, onChange, taken = [] }: Props) {
  const t = useT()
  return (
    <div role="radiogroup" aria-label={t.online.avatar} className="grid max-w-sm grid-cols-8 gap-1">
      {EMOJIS.map((emoji) => {
        const chosen = emoji === value
        const used = !chosen && taken.includes(emoji)
        return (
          <button
            key={emoji}
            type="button"
            role="radio"
            aria-checked={chosen}
            aria-label={used ? `${emoji} ${t.online.avatarTaken}` : emoji}
            onClick={() => onChange(emoji)}
            className={`flex aspect-square items-center justify-center rounded-lg text-2xl ${
              chosen ? 'bg-accent ring-2 ring-accent' : 'bg-surface'
            } ${used ? 'opacity-35' : ''}`}
          >
            {emoji}
          </button>
        )
      })}
    </div>
  )
}
