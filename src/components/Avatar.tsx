import { cx } from '../lib/cx'
import type { Profile } from '../lib/types'

/** Someone to choose: whose calendar to look at, or who to help. */
export function PersonPill({ person, label, active, onClick }: { person: Profile; label?: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cx(
        'btn-press flex shrink-0 items-center gap-1.5 rounded-full border-2 py-1 pr-3 pl-1 text-sm font-extrabold shadow-[0_3px_0_0_var(--color-line)]',
        active ? 'border-sky-pop bg-sky-wash text-sky-ink' : 'border-line bg-white',
      )}
    >
      <Avatar profile={person} size="sm" className="size-7! text-sm!" />
      {label ?? person.display_name}
    </button>
  )
}

export function Avatar({ profile, size = 'md', className }: { profile: Pick<Profile, 'avatar_emoji' | 'avatar_color' | 'display_name' | 'status'>; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  return (
    <span
      role="img"
      aria-label={profile.display_name}
      className={cx(
        'relative inline-grid shrink-0 place-items-center rounded-full border-[3px] border-white shadow-[0_3px_0_0_rgba(146,108,30,0.18)]',
        size === 'sm' && 'size-9 text-lg',
        size === 'md' && 'size-12 text-2xl',
        size === 'lg' && 'size-16 text-4xl',
        profile.status === 'ELIMINATED' && 'grayscale',
        className,
      )}
      style={{ background: profile.avatar_color }}
    >
      <span className="leading-none">{profile.avatar_emoji}</span>
    </span>
  )
}
