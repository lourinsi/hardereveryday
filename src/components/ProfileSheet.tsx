import { LogOut } from 'lucide-react'
import { useState } from 'react'
import { cx } from '../lib/cx'
import { isSupabaseConfigured } from '../lib/supabase'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { SavesUsed, StatusPills } from './PlayerBadges' // PICTURE/VIDEO OFF: VideoStreak
import { ChunkyButton, Sheet } from './ui'

const EMOJIS = ['🐶', '🦁', '🦊', '🐼', '🐨', '🐯', '🐸', '🐵', '🐰', '🐻', '🐧', '🦄', '🐙', '🐢', '🦖', '🐱']
const COLORS = ['#FFE27A', '#FFD8A8', '#FFC9A8', '#FECACA', '#FBCFE8', '#E9D5FF', '#E3E8FF', '#BAE6FD', '#BBF7D0', '#E2E8F0']

/** An avatar set elsewhere stays pickable even if it isn't one of the presets. */
const withCurrent = (options: string[], current: string) => (options.includes(current) ? options : [current, ...options])

/** Where I stand in the group on screen. */
function MyGame() {
  const { me, snapshot, today, activeGroup } = useApp()
  if (!activeGroup) return null
  return (
    <section aria-label={`You in ${activeGroup.name}`} className="mb-4 space-y-2">
      <div className="flex flex-wrap items-center gap-1.5 text-sm font-extrabold">
        {activeGroup.emoji} {activeGroup.name}
        <StatusPills person={snapshot.profiles.find((p) => p.id === me.id) ?? me} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        {/* PICTURE/VIDEO OFF: <VideoStreak person={me} /> */}
        <SavesUsed person={me} date={today} />
      </div>
    </section>
  )
}

function ProfileEditor({ onDone }: { onDone: () => void }) {
  const { me, backend, run, busy, notify } = useApp()
  const [name, setName] = useState(me.display_name)
  const [emoji, setEmoji] = useState(me.avatar_emoji)
  const [color, setColor] = useState(me.avatar_color)
  const dirty = name.trim() !== me.display_name || emoji !== me.avatar_emoji || color !== me.avatar_color
  const save = async () => {
    const saved = await run(async () => {
      await backend.updateProfile({ display_name: name.trim(), avatar_emoji: emoji, avatar_color: color })
      return true
    }, 'Profile updated ✨')
    if (saved) onDone()
  }
  const signOut = () => backend.signOut().catch((err: unknown) => notify(`Couldn't sign out: ${err instanceof Error ? err.message : String(err)}`, 'error'))
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <div className="flex items-center gap-3">
        <Avatar profile={{ ...me, avatar_emoji: emoji, avatar_color: color }} size="lg" />
        <label className="min-w-0 flex-1">
          <span className="mb-1 block text-xs font-extrabold text-ink-soft">Name</span>
          <input
            value={name}
            maxLength={40}
            autoComplete="nickname"
            onChange={(e) => setName(e.target.value)}
            className="w-full min-w-0 rounded-2xl border-2 border-line-strong bg-white px-3 py-2 font-display text-lg font-semibold"
          />
        </label>
      </div>
      <div role="group" aria-label="Avatar">
        <div className="mb-1.5 text-xs font-extrabold text-ink-soft">Avatar</div>
        <div className="flex flex-wrap gap-1.5">
          {withCurrent(EMOJIS, me.avatar_emoji).map((e) => (
            <button
              key={e}
              type="button"
              aria-pressed={emoji === e}
              onClick={() => setEmoji(e)}
              className={cx('grid size-10 place-items-center rounded-xl border-2 text-xl', emoji === e ? 'border-sky-pop bg-sky-wash' : 'border-line bg-white')}
            >
              {e}
            </button>
          ))}
        </div>
      </div>
      <div role="group" aria-label="Color">
        <div className="mb-1.5 text-xs font-extrabold text-ink-soft">Color</div>
        <div className="flex flex-wrap gap-2">
          {withCurrent(COLORS, me.avatar_color).map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Color ${c}`}
              aria-pressed={color === c}
              onClick={() => setColor(c)}
              className={cx('size-9 rounded-full border-[3px]', color === c ? 'border-ink' : 'border-white shadow')}
              style={{ background: c }}
            />
          ))}
        </div>
      </div>
      <ChunkyButton type="submit" tone="sky" className="w-full" disabled={busy || !dirty || !name.trim()}>
        {busy ? 'Saving…' : 'Save profile'}
      </ChunkyButton>
      <div className="border-t-2 border-dashed border-line pt-3 text-center">
        <ChunkyButton tone="white" size="sm" onClick={() => void signOut()}>
          <LogOut className="size-4" /> {backend.mode === 'demo' ? 'Sign out of the demo' : 'Sign out'}
        </ChunkyButton>
      </div>
    </form>
  )
}

/** My avatar on every tab. Opens my name, avatar and color, plus Sign out. */
function ProfileButton() {
  const { me } = useApp()
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return (
    <>
      <button type="button" aria-label="My profile" aria-haspopup="dialog" onClick={() => setOpen(true)} className="btn-press grid shrink-0 rounded-full">
        <Avatar profile={me} size="sm" />
      </button>
      <Sheet open={open} onClose={close} title="🙂 My profile">
        <MyGame />
        <ProfileEditor onDone={close} />
      </Sheet>
    </>
  )
}

/** Header button: the way in, and my avatar once I'm signed in. */
export function AccountButton() {
  const { guest } = useApp()
  if (!guest) return <ProfileButton />
  return (
    <button
      type="button"
      data-tour="account"
      aria-haspopup="dialog"
      onClick={() => guest.openAuth('signin')}
      className="btn-press min-h-9 shrink-0 rounded-full border-2 border-white bg-gradient-to-b from-coral to-tangerine px-3.5 font-display text-sm font-semibold whitespace-nowrap text-white shadow-[0_3px_0_0_#e05a4a]"
    >
      {isSupabaseConfigured ? 'Sign in / up' : 'Sign in'}
    </button>
  )
}
