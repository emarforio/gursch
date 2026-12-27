import { useState } from 'react'
import { MAX_GAME_NAME } from '../../domain/session'
import { useT } from '../../i18n'
import { Button } from './Button'
import { LengthHint } from './LengthHint'

type FieldProps = { id: string; value: string; onChange: (name: string) => void; className?: string }

/** The optional name of a game, such as "Weekend in Berlin". */
export function GameNameField({ id, value, onChange, className = '' }: FieldProps) {
  const t = useT()
  return (
    <div className={className}>
      <label className="block font-semibold" htmlFor={id}>
        {t.gameName.label} <span className="font-normal text-muted">{t.gameName.optional}</span>
      </label>
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={MAX_GAME_NAME}
        placeholder={t.gameName.example}
        autoComplete="off"
        className="mt-2 block h-11 w-full max-w-md rounded-lg bg-surface px-3 outline-none ring-1 ring-line focus:ring-2 focus:ring-accent"
      />
      <LengthHint value={value} max={MAX_GAME_NAME} />
    </div>
  )
}

/** A button that turns into a field for naming the game. An empty name goes back to showing the date. */
export function RenameGame({ name, onSave }: { name: string; onSave: (name: string) => void }) {
  const t = useT()
  const [draft, setDraft] = useState<string | null>(null)
  if (draft === null) {
    return (
      <Button size="sm" className="mt-2" onClick={() => setDraft(name)}>
        {name ? t.gameName.rename : t.gameName.add}
      </Button>
    )
  }
  return (
    <form
      className="mt-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (draft.trim() !== name) onSave(draft.trim())
        setDraft(null)
      }}
    >
      <GameNameField id="rename-game" value={draft} onChange={setDraft} />
      <div className="mt-2 flex gap-2">
        <Button type="submit" size="sm" variant="primary">
          {t.gameName.save}
        </Button>
        <Button size="sm" onClick={() => setDraft(null)}>
          {t.common.cancel}
        </Button>
      </div>
    </form>
  )
}
