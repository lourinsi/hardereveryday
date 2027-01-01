import { Copy, Link2, LogOut, RefreshCw, UserMinus } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { clearPendingInvite, formatInviteCode, inviteLink, parseInvite, pendingInvite, stripInviteFromUrl } from '../lib/invite'
import { membersOf } from '../lib/selectors'
import { MAX_GROUPS, type Group } from '../lib/types'
import { useApp } from '../state/appContext'
import { useNow } from '../state/clock'
import { Avatar } from './Avatar'
import { ChunkyButton, Pill, Sheet } from './ui'
import { FirstVisit } from './Tour'

const GROUP_EMOJIS = ['🏆', '🌴', '🏋️', '🔥', '💪', '🏃', '⚡', '🍕', '🎮', '🏀', '🐶', '🦁', '🚀', '🌈', '👑', '🎓']
const INPUT = 'w-full min-w-0 rounded-2xl border-2 border-line-strong bg-white px-3 py-2.5 font-display text-lg font-semibold'

/** The async clipboard only exists on https / localhost; a phone testing over http://192.168… needs the old way. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const el = document.createElement('textarea')
    el.value = text
    el.style.position = 'fixed'
    document.body.appendChild(el)
    el.select()
    const ok = document.execCommand('copy')
    el.remove()
    return ok
  }
}

function EmojiPicker({ value, onChange }: { value: string; onChange: (e: string) => void }) {
  // A group's own emoji stays pickable even if it isn't one of the presets.
  const options = GROUP_EMOJIS.includes(value) ? GROUP_EMOJIS : [value, ...GROUP_EMOJIS]
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Group emoji">
      {options.map((e) => (
        <button
          key={e}
          type="button"
          aria-pressed={value === e}
          onClick={() => onChange(e)}
          className={cx('grid size-10 place-items-center rounded-xl border-2 text-xl', value === e ? 'border-violet-400 bg-violet-100' : 'border-line bg-white')}
        >
          {e}
        </button>
      ))}
    </div>
  )
}

/** Instead of Create / Join while I'm in as many groups as allowed. */
function GroupsFull() {
  const { groups, setActiveGroup, openGroupSheet } = useApp()
  return (
    <div className="space-y-3">
      <p className="font-semibold text-ink-soft">
        You can be in up to {MAX_GROUPS} groups for now, and you&apos;re in {groups.length}. Leave one first to make room.
      </p>
      {groups.map((g) => (
        <ChunkyButton
          key={g.id}
          tone="white"
          size="sm"
          className="w-full"
          onClick={() => {
            setActiveGroup(g.id)
            openGroupSheet('manage')
          }}
        >
          Manage {g.emoji} {g.name}
        </ChunkyButton>
      ))}
    </div>
  )
}

const FIRST_GROUP = 'Your first group starts a fresh game, with fresh skips.'
const COMING_BACK = 'Were you in a group before? Then you go on where you left off, days in between included.'
/**
 * What joining or creating a group means for my game. In a group already: nothing changes, it is the same one there. In none yet: when I begin and with which
 * skips, and that I owe nothing for the days before.
 */
function StartNote() {
  const { me, groups } = useApp()
  const calendarDay = useNow(E.manilaDate)
  const first = useNow(E.firstDay)
  if (groups.length > 0) {
    return (
      <>
        You keep the same workouts and skips in every group, so nothing to do twice.
        {E.isOut(me.status) && " You're out of the game, so you're out there too, and owe them libre food as well."}
      </>
    )
  }
  const intro = `${FIRST_GROUP} ${COMING_BACK}`
  if (first > E.CHALLENGE_END) return <>{intro}</>
  const target = E.targetText(E.planDayType(me.day_plan, first), E.dayNumber(first))
  const { monthIndex } = E.parseISODate(first)
  const next = monthIndex < 11 && `, and a reserved one every month from ${E.MONTH_SHORT[monthIndex + 1]} 1 on`
  const expiring = E.expiringSkipsFor(first, first)
  const month = E.MONTH_NAMES[monthIndex]
  return (
    <>
      {intro}
      <span className="block pt-1">
      👋 You start {first <= calendarDay ? 'today' : `on ${E.formatShortDate(first)}`} with {target}
      {first > E.CHALLENGE_START && ", like everyone else that day. The days before don't count, and cost you nothing"}.
      {!E.isFullMonth(first, first) &&
        ` You get ${expiring || 'none'} of ${month}'s ${E.EXPIRING_SKIPS_PER_MONTH} expiring skips${expiring < E.EXPIRING_SKIPS_PER_MONTH ? ' (one less for each week that is already over)' : ''}${next || ''}.`}
      </span>
    </>
  )
}

function CreateForm() {
  const { backend, run, busy, setActiveGroup, openGroupSheet } = useApp()
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState(GROUP_EMOJIS[0])
  const submit = async () => {
    const g = await run(() => backend.createGroup(name.trim(), emoji), (created) => `${created.emoji} ${created.name} is ready — invite your friends!`)
    if (!g) return
    setActiveGroup(g.id)
    openGroupSheet('manage')
  }
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <EmojiPicker value={emoji} onChange={setEmoji} />
      <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Group name (e.g. Barkada)" aria-label="Group name" className={INPUT} />
      <ChunkyButton type="submit" tone="violet" className="w-full" disabled={busy || !name.trim()}>
        {emoji} Create group
      </ChunkyButton>
      <p className="text-center text-xs font-bold text-ink-soft">
        <StartNote />
      </p>
    </form>
  )
}

function JoinForm() {
  const { backend, run, busy, setActiveGroup, openGroupSheet } = useApp()
  const [code, setCode] = useState('')
  const submit = async () => {
    const g = await run(() => backend.joinGroup(parseInvite(code)), (joined) => `You're in ${joined.emoji} ${joined.name}!`)
    if (!g) return
    setActiveGroup(g.id)
    openGroupSheet(null)
  }
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <input
        value={code}
        onChange={(e) => setCode(e.target.value)}
        placeholder="Invite code or link"
        aria-label="Invite code or link"
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        className={INPUT}
      />
      <ChunkyButton type="submit" tone="sky" className="w-full" disabled={busy || !code.trim()}>
        Join group
      </ChunkyButton>
      <p className="text-center text-xs font-bold text-ink-soft">
        <StartNote />
      </p>
      {backend.mode === 'demo' && (
        <p className="text-xs font-bold text-ink-soft">
          Demo codes: BARKADA2 and GYMBUDS7. You start in both, so leave one first to try joining it again.
        </p>
      )}
    </form>
  )
}

interface Confirm {
  title: string
  body: ReactNode
  label: string
  action: () => Promise<unknown>
}

function ManageGroup({ group }: { group: Group }) {
  const { world, groups, snapshot, me, backend, run, busy, notify, openGroupSheet } = useApp()
  const [name, setName] = useState(group.name)
  const [emoji, setEmoji] = useState(group.emoji)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  // Owner first, then in the order people joined.
  const members = membersOf(world, group.id).sort(
    (a, b) => Number(b.role === 'owner') - Number(a.role === 'owner') || a.joined_at.localeCompare(b.joined_at),
  )
  const isOwner = members.some((m) => m.user_id === me.id && m.role === 'owner')
  const link = inviteLink(group.invite_code)
  const copy = async (text: string) => {
    if (await copyText(text)) notify('Copied!', 'success')
    else notify('Couldn’t copy — long-press the text to copy it', 'error')
  }
  const leave: Confirm = {
    title: `Leave ${group.emoji} ${group.name}?`,
    body: [
      members.length === 1
        ? 'You are the last member, so this group ends here and its invite code stops working.'
        : `You won't see its members any more, and they won't see you.${isOwner ? ' The longest-standing member becomes the owner.' : ''}`,
      groups.length > 1
        ? 'Your workouts and skips stay as they are in your other groups.'
        : "It's your only group. Leaving doesn't stop the clock: in your next group you go on where you left off, and the days in between count like any other. Workouts you do on your own cover them; the rest cost skips, or can put you out.",
    ].join(' '),
    label: members.length === 1 ? 'End group' : 'Leave group',
    action: async () => {
      const ok = await run(() => backend.leaveGroup(group.id).then(() => true), `You left ${group.name}`)
      if (ok) openGroupSheet(null)
    },
  }
  const rotate: Confirm = {
    title: 'New invite code?',
    body: 'The current code and every link you already shared stop working. Members stay in the group.',
    label: 'Make a new code',
    action: () => run(() => backend.regenerateInviteCode(group.id), 'New invite code ready ✨'),
  }

  return (
    <div className="space-y-5">
      <section className="space-y-2.5 rounded-3xl border-2 border-violet-200 bg-violet-50 p-4 text-center">
        <div className="font-display font-semibold text-violet-800">Invite friends</div>
        <div className="font-display text-3xl font-bold tracking-widest text-violet-900 select-all">{formatInviteCode(group.invite_code)}</div>
        <div className="truncate rounded-xl bg-white px-3 py-2 text-xs font-bold text-ink-soft select-all">{link}</div>
        <div className="flex flex-wrap justify-center gap-2">
          <ChunkyButton tone="violet" size="sm" onClick={() => void copy(link)}>
            <Link2 className="size-4" /> Copy link
          </ChunkyButton>
          <ChunkyButton tone="white" size="sm" onClick={() => void copy(group.invite_code)}>
            <Copy className="size-4" /> Copy code
          </ChunkyButton>
          {isOwner && (
            <ChunkyButton tone="white" size="sm" onClick={() => setConfirm(rotate)}>
              <RefreshCw className="size-4" /> New code
            </ChunkyButton>
          )}
        </div>
      </section>

      <section className="space-y-2">
        <div className="font-display font-semibold">Members ({members.length})</div>
        <ul className="space-y-2">
          {members.map((m) => {
            const p = snapshot.profiles.find((x) => x.id === m.user_id)
            if (!p) return null
            return (
              <li key={p.id} className="flex items-center gap-2.5 rounded-2xl border-2 border-line px-3 py-2">
                <Avatar profile={p} size="sm" />
                <span className="min-w-0 flex-1 truncate font-bold">
                  {p.display_name}
                  {p.id === me.id && p.display_name.trim().toLowerCase() !== 'you' && ' (you)'}
                </span>
                {m.role === 'owner' && <Pill tone="amber">👑 Owner</Pill>}
                {isOwner && p.id !== me.id && (
                  <button
                    type="button"
                    aria-label={`Remove ${p.display_name}`}
                    onClick={() =>
                      setConfirm({
                        title: `Remove ${p.display_name}?`,
                        body: `${p.display_name} loses access to ${group.name}. Whoever still has the invite code can join again. Make a new code afterwards to keep them out.`,
                        label: 'Remove',
                        action: () => run(() => backend.removeGroupMember(group.id, p.id), `${p.display_name} was removed`),
                      })
                    }
                    className="grid size-9 shrink-0 place-items-center rounded-full bg-sos-wash text-sos-ink"
                  >
                    <UserMinus className="size-4" />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      </section>

      {isOwner && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            void run(() => backend.renameGroup(group.id, name.trim(), emoji), 'Group updated ✨')
          }}
        >
          <div className="font-display font-semibold">Name &amp; emoji</div>
          <EmojiPicker value={emoji} onChange={setEmoji} />
          <div className="flex gap-2">
            <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} aria-label="Group name" className={INPUT} />
            <ChunkyButton type="submit" tone="sky" disabled={busy || !name.trim() || (name.trim() === group.name && emoji === group.emoji)}>
              Save
            </ChunkyButton>
          </div>
        </form>
      )}

      <ChunkyButton tone="white" size="sm" className="w-full text-sos-ink" onClick={() => setConfirm(leave)}>
        <LogOut className="size-4" /> Leave group
      </ChunkyButton>

      <Sheet open={!!confirm} onClose={() => setConfirm(null)} title={confirm?.title}>
        <div className="space-y-4">
          <p className="font-semibold text-ink-soft">{confirm?.body}</p>
          <div className="flex gap-2">
            <ChunkyButton tone="white" className="flex-1" onClick={() => setConfirm(null)}>
              Cancel
            </ChunkyButton>
            <ChunkyButton tone="sos" className="flex-1" disabled={busy} onClick={() => void confirm?.action().then(() => setConfirm(null))}>
              {confirm?.label}
            </ChunkyButton>
          </div>
        </div>
      </Sheet>
    </div>
  )
}

/** Create / join / manage groups. Rendered once by the Shell; open it with `openGroupSheet`. */
export function GroupSheet() {
  const { groupSheet: view, openGroupSheet, activeGroup, groups } = useApp()
  if (!view || (view === 'manage' && !activeGroup)) return null
  return (
    <Sheet
      open
      onClose={() => openGroupSheet(null)}
      title={view === 'manage' && activeGroup ? <span className="break-words">{activeGroup.emoji} {activeGroup.name}</span> : 'Add a group'}
    >
      {view === 'manage' && activeGroup ? (
        <ManageGroup key={activeGroup.id} group={activeGroup} />
      ) : groups.length >= MAX_GROUPS ? (
        <GroupsFull />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-cream-deep p-1">
            {(['create', 'join'] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => openGroupSheet(v)}
                className={cx('rounded-xl py-2 font-display font-semibold', view === v ? 'bg-white shadow' : 'text-ink-soft')}
              >
                {v === 'create' ? 'Create Group' : 'Join Group'}
              </button>
            ))}
          </div>
          {view === 'create' ? <CreateForm /> : <JoinForm />}
        </div>
      )}
    </Sheet>
  )
}

/** "Join …?" after opening /?join=CODE, once signed in. The code waited on this device through the sign-in. */
export function InvitePrompt() {
  const { groups, backend, run, busy, notify, setActiveGroup, setTab, openGroupSheet } = useApp()
  const [already] = useState(() => {
    const pending = pendingInvite()
    return groups.find((g) => g.invite_code === pending)
  })
  const [code, setCode] = useState(() => (already ? null : pendingInvite()))
  const opened = useRef(false)
  const done = () => {
    clearPendingInvite()
    setCode(null)
  }
  useEffect(() => {
    if (opened.current) return
    opened.current = true
    stripInviteFromUrl()
    if (!already) return
    clearPendingInvite()
    setActiveGroup(already.id)
    notify(`You're already in ${already.emoji} ${already.name}`)
  }, [already, setActiveGroup, notify])
  // After the invite, not on top of it.
  if (!code) return <FirstVisit />
  if (groups.length >= MAX_GROUPS) {
    return (
      <Sheet open onClose={done} title="💌 You're invited!">
        <div className="space-y-4 text-center">
          <p className="font-semibold text-ink-soft">
            You can be in up to {MAX_GROUPS} groups for now, and you&apos;re in {groups.length}. Leave one, then open the invite link again.
          </p>
          <div className="flex gap-2">
            <ChunkyButton tone="white" className="flex-1" onClick={done}>
              Not now
            </ChunkyButton>
            <ChunkyButton
              tone="violet"
              className="flex-1"
              onClick={() => {
                done()
                openGroupSheet('create')
              }}
            >
              My groups
            </ChunkyButton>
          </div>
        </div>
      </Sheet>
    )
  }
  const join = async () => {
    const g = await run(() => backend.joinGroup(code), (joined) => `You're in ${joined.emoji} ${joined.name}!`)
    if (!g) return
    done()
    setActiveGroup(g.id)
    setTab('friends')
  }
  return (
    <Sheet open onClose={done} title="💌 You're invited!">
      <div className="space-y-4 text-center">
        <p className="font-semibold text-ink-soft">Join the group with this invite code?</p>
        <div className="font-display text-3xl font-bold tracking-widest text-violet-900">{formatInviteCode(code)}</div>
        <p className="text-sm font-semibold text-ink-soft">
          Its members will see your workouts and skips, and you&apos;ll see theirs. <StartNote />
        </p>
        <div className="flex gap-2">
          <ChunkyButton tone="white" className="flex-1" onClick={done}>
            Not now
          </ChunkyButton>
          <ChunkyButton tone="violet" className="flex-1" disabled={busy} onClick={() => void join()}>
            Join group
          </ChunkyButton>
        </div>
      </div>
    </Sheet>
  )
}
