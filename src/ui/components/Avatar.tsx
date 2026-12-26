import { Icon } from './Icon'

/** Without a picture it shows the first letter, or a figure when there is no name either. `size` is in pixels at the normal text size, and grows with it. */
type Props = { name: string; avatar?: string; size?: number }

export function Avatar({ name, avatar, size = 40 }: Props) {
  const style = { width: `${size / 16}rem`, height: `${size / 16}rem`, fontSize: `${(size * 0.42) / 16}rem` }
  if (avatar) {
    return <img src={avatar} alt="" style={style} className="shrink-0 rounded-full object-cover" />
  }
  return (
    <span
      style={style}
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full bg-sunken font-semibold text-muted"
    >
      {name.trim() ? name.trim().slice(0, 1).toUpperCase() : <Icon name="signIn" size={Math.round(size * 0.55)} />}
    </span>
  )
}
