import { Check, ChevronDown, KeyRound, Plus, Settings2, UserPlus } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { cx } from '../lib/cx'
import { membersOf, myDay, type MyDay } from '../lib/selectors'
import { MAX_GROUPS } from '../lib/types'
import { useApp, type GroupSheetView } from '../state/appContext'
import { Mascot } from './Mascot'
import { ChunkyButton, Popover } from './ui'

const TODAY_LINE: Record<MyDay, string> = {
  TODO: '⏳ Not done today',
  SKIP_PLANNED: '😴 Skip today',
  // PICTURE/VIDEO OFF: VIDEO: '📹 No picture/video yet today',
  DONE: '✅ Done today',
  MISSED: '❌ Missed today',
  OUT: "🍕 You're out",
}

/** Top of Today, Calendar and Friends: which group's members are on screen. Tap to switch, + to create or join another. */
export function GroupSwitcher() {
  const { groups, activeGroup, setActiveGroup, openGroupSheet, world, snapshot, today, isLive, guest } = useApp()
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  if (guest) return null
  const full = groups.length >= MAX_GROUPS
  const count = (id: string) => membersOf(world, id).length
  const go = (view: GroupSheetView) => {
    setOpen(false)
    openGroupSheet(view)
  }
  const action = (view: GroupSheetView, icon: ReactNode, label: string) => (
    <button type="button" onClick={() => go(view)} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-extrabold hover:bg-cream">
      {icon}
      <span className="min-w-0 truncate">{label}</span>
    </button>
  )
  return (
    <div className="flex min-w-0 items-center gap-2">
      <button
        ref={anchor}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={activeGroup ? `Group: ${activeGroup.name}, ${count(activeGroup.id)} members. Switch group` : 'Just me: no group yet. Create or join one'}
        onClick={() => (activeGroup ? setOpen(true) : openGroupSheet('create'))}
        className="btn-press inline-flex min-h-10 min-w-0 items-center gap-2 rounded-full border-2 border-violet-200 bg-white py-1 pr-3 pl-1.5 font-display text-[15px] font-semibold shadow-[0_3px_0_0_#ddd6fe]"
      >
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-violet-100 text-base" aria-hidden="true">
          {activeGroup?.emoji ?? '🙂'}
        </span>
        <span className="min-w-0 text-left leading-tight">
          <span className="block text-[10px] font-extrabold tracking-wide text-ink-soft uppercase">{activeGroup ? 'Viewing group' : 'No group yet'}</span>
          <span className="block truncate">{activeGroup?.name ?? 'Just me'}</span>
        </span>
        {activeGroup && <span className="shrink-0 rounded-full bg-violet-100 px-2 py-0.5 text-xs text-violet-700 tabular-nums">👥 {count(activeGroup.id)}</span>}
        <ChevronDown className="size-4 shrink-0 text-ink-soft" strokeWidth={3} />
      </button>
      {!full && (
        <button
          type="button"
          aria-label="Create or join a group"
          onClick={() => openGroupSheet('create')}
          className="btn-press grid size-10 shrink-0 place-items-center rounded-full border-2 border-white bg-gradient-to-b from-violet-400 to-violet-500 text-white shadow-[0_3px_0_0_#6d28d9]"
        >
          <Plus className="size-5" strokeWidth={3} />
        </button>
      )}
      {open && activeGroup && (
        <Popover anchor={anchor} onClose={() => setOpen(false)} label="Switch group">
          {groups.length > 1 && (
            <p className="px-3 pb-1.5 text-xs font-bold text-ink-soft">
              {isLive(today) && <span className="block text-ink">{TODAY_LINE[myDay(snapshot, today)]}</span>}
              Your workouts and skips are the same in every group.
            </p>
          )}
          <div className="max-h-80 space-y-1 overflow-y-auto">
            {groups.map((g) => {
              const active = g.id === activeGroup.id
              return (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setActiveGroup(g.id)
                    setOpen(false)
                  }}
                  className={cx('flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left font-display font-semibold', active ? 'bg-violet-100 text-violet-900' : 'hover:bg-cream')}
                >
                  <span aria-hidden="true">{g.emoji}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{g.name}</span>
                  </span>
                  <span className="shrink-0 text-xs text-ink-soft tabular-nums">👥 {count(g.id)}</span>
                  <Check className={cx('size-4 shrink-0 text-violet-600', !active && 'invisible')} strokeWidth={3} />
                </button>
              )
            })}
          </div>
          <div className="mt-1.5 border-t-2 border-dashed border-line pt-1.5">
            {action('manage', <Settings2 className="size-4 shrink-0 text-violet-500" />, `Invite & manage ${activeGroup.name}`)}
            {full ? (
              <p className="px-3 py-2 text-xs font-bold text-ink-soft">You&apos;re in {groups.length} groups, the most for now. Leave one to add another.</p>
            ) : (
              <>
                {action('create', <UserPlus className="size-4 shrink-0 text-coral" />, 'Create a group')}
                {action('join', <KeyRound className="size-4 shrink-0 text-sky-pop" />, 'Join with a code')}
              </>
            )}
          </div>
        </Popover>
      )}
    </div>
  )
}

/** Shown where friends would be while I'm in no group at all. */
export function NoGroupCard() {
  const { openGroupSheet, guest } = useApp()
  return (
    <section data-tour="friends" className="rounded-[1.75rem] border-[3px] border-white bg-gradient-to-br from-violet-100 via-rose-50 to-cream-deep p-5 text-center shadow-[0_5px_0_0_#ddd6fe]">
      <Mascot mood="party" className="mx-auto size-24 animate-bob" />
      <h2 className="mt-1 font-display text-2xl font-bold">Better with friends!</h2>
      {guest ? (
        <>
          <p className="mx-auto mt-1 max-w-sm text-sm font-bold text-ink-soft">
            Sign in to start a group or join with a code. See who’s finished and help each other on tough days. Guest workouts stay separate.
          </p>
          <ChunkyButton tone="violet" className="mt-4" aria-haspopup="dialog" onClick={() => guest.openAuth('signin')}>
            <UserPlus className="size-5" /> Sign in for groups
          </ChunkyButton>
        </>
      ) : (
        <>
          <p className="mx-auto mt-1 max-w-sm text-sm font-bold text-ink-soft">
            Start a group for your barkada or hop into one with an invite code. Until then you&apos;re playing solo: your first group starts a fresh game, with fresh skips.
          </p>
          <div className="mt-4 flex flex-col justify-center gap-2 min-[400px]:flex-row">
            <ChunkyButton tone="violet" onClick={() => openGroupSheet('create')}>
              <UserPlus className="size-5" /> Create a Group
            </ChunkyButton>
            <ChunkyButton tone="white" onClick={() => openGroupSheet('join')}>
              <KeyRound className="size-5" /> Join with Code
            </ChunkyButton>
          </div>
        </>
      )}
    </section>
  )
}

/** A group with only me in it: the next step is inviting someone. */
export function InviteNudge() {
  const { activeGroup, openGroupSheet } = useApp()
  if (!activeGroup) return null
  return (
    <div className="flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-violet-300 bg-violet-50 p-4 text-center">
      <p className="text-sm font-bold text-violet-800">
        It&apos;s just you in {activeGroup.emoji} {activeGroup.name} so far. Send your friends the invite link!
      </p>
      <ChunkyButton tone="violet" size="sm" onClick={() => openGroupSheet('manage')}>
        <UserPlus className="size-4" /> Invite friends
      </ChunkyButton>
    </div>
  )
}
