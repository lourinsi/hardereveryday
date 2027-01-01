import { Bell, Settings2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { cx } from '../lib/cx'
import { isEvening } from '../lib/harderEveryday'
import { bellItems, itemGroups, timeAgo, type BellItem } from '../lib/notifications'
import { refreshPush } from '../lib/push'
import { readSeenReminders, storeSeenReminders, useApp } from '../state/appContext'
import { useNow } from '../state/clock'
import { AnswerOffer } from './AnswerOffer'
import { Avatar } from './Avatar'
import { PhoneNotifications } from './PhoneNotifications'
import { Popover } from './ui'

const SECTIONS: { id: BellItem['section']; title: string }[] = [
  { id: 'TODO', title: 'Needs you' },
  { id: 'SOON', title: 'Coming up' },
  { id: 'NEWS', title: 'Latest' },
]

function BellRow({ item, onOpen }: { item: BellItem; onOpen: () => void }) {
  const { world, groups } = useApp()
  const ago = useNow((nowMs) => item.at && timeAgo(item.at, nowMs))
  const person = world.accounts.find((a) => a.id === item.actorId)
  const details = [groups.length > 1 && itemGroups(item, groups), ago].filter(Boolean).join(' · ')
  return (
    <li className={cx('rounded-2xl', item.unread ? 'bg-sky-wash' : 'bg-cream')}>
      <button type="button" onClick={onOpen} className="flex w-full items-start gap-3 px-3 py-2 text-left">
        <span className="relative shrink-0" aria-hidden="true">
          {person ? (
            <>
              <Avatar profile={{ ...person, status: 'ACTIVE' }} size="sm" />
              <span className="absolute -right-1.5 -bottom-1 text-sm leading-none">{item.icon}</span>
            </>
          ) : (
            <span className="grid size-9 place-items-center rounded-full bg-white text-lg leading-none">{item.icon}</span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm leading-snug font-bold">{item.text}</span>
          {details && <span className="block text-xs font-bold text-ink-soft">{details}</span>}
        </span>
        {item.unread && (
          <span className="mt-1.5 size-2 shrink-0 rounded-full bg-coral">
            <span className="sr-only">New</span>
          </span>
        )}
      </button>
      {item.offer && (
        <div className="px-3 pb-3">
          <AnswerOffer r={item.offer} />
        </div>
      )}
    </li>
  )
}

/** Header bell, for all my groups: what needs me, what's coming up, and what happened. Closing it marks it as read. */
export function NotificationBell() {
  const { world, activeGroup, me, today, backend, demo, reload, setActiveGroup, setSelectedDate, setTab } = useApp()
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set(demo ? [] : readSeenReminders(me.id)))
  const anchor = useRef<HTMLButtonElement>(null)
  const evening = useNow(isEvening)
  const items = useMemo(() => bellItems(world, today, seen, evening), [world, today, seen, evening])
  const count = items.filter((x) => x.unread).length

  const { pushKey } = world
  useEffect(() => {
    if (pushKey) refreshPush(backend, pushKey).catch((err: unknown) => console.warn('Refreshing phone notifications failed', err))
  }, [backend, pushKey])

  const close = () => {
    setOpen(false)
    const reminders = items.filter((x) => x.section === 'SOON').map((x) => x.key)
    setSeen(new Set(reminders))
    if (!demo) storeSeenReminders(me.id, reminders)
    if (world.notifications.every((n) => n.read_at)) return
    const newest = Math.max(...world.notifications.map((n) => n.id))
    backend.markNotificationsRead(newest).then(reload, (err: unknown) => console.warn('Marking notifications as read failed', err))
  }
  const openItem = (x: BellItem) => {
    close()
    // Only when what it is about can't be seen in the group on screen.
    if (x.groupIds.length > 0 && !(activeGroup && x.groupIds.includes(activeGroup.id))) setActiveGroup(x.groupIds[0])
    if (x.date) setSelectedDate(x.date)
    setTab(x.tab)
  }
  const openSettings = () => {
    close()
    setTab('rules')
    // After the Rules tab has rendered (and in place of setTab's scroll to the top).
    setTimeout(() => document.getElementById('notification-settings')?.scrollIntoView({ behavior: 'smooth' }), 60)
  }

  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={count > 0 ? `Notifications, ${count} new` : 'Notifications'}
        onClick={() => setOpen(true)}
        className="btn-press relative grid size-9 shrink-0 place-items-center rounded-full border-[3px] border-white bg-white/70 text-ink shadow-[0_3px_0_0_rgba(146,108,30,0.18)]"
      >
        <Bell className="size-[18px]" strokeWidth={2.75} />
        {count > 0 && (
          <span
            key={count}
            className="absolute -top-2 -right-1.5 grid h-5 min-w-5 animate-pop place-items-center rounded-full border-2 border-white bg-sos-ink px-1 font-display text-[11px] leading-none font-semibold text-white tabular-nums"
          >
            {count > 9 ? '9+' : count}
          </span>
        )}
      </button>
      {open && (
        <Popover anchor={anchor} onClose={close} label="Notifications" width={352} align="right">
          <div className="px-2 pt-1.5 pb-2 font-display text-base font-semibold">🔔 Notifications</div>
          {items.length === 0 ? (
            <p className="px-2 pb-2 text-sm font-bold text-ink-soft">
              Nothing yet. Missed days, friends offering you a hand, Special Events, Boss Days, 9 PM reminders and news from your groups show up here.
            </p>
          ) : (
            <div className="max-h-[60dvh] space-y-3 overflow-y-auto">
              {SECTIONS.map(({ id, title }) => {
                const rows = items.filter((x) => x.section === id)
                if (rows.length === 0) return null
                return (
                  <section key={id} aria-label={title}>
                    <h4 className="mb-1 px-2 text-[11px] font-extrabold tracking-wide text-ink-soft uppercase">{title}</h4>
                    <ul className="space-y-1.5">
                      {rows.map((x) => (
                        <BellRow key={x.key} item={x} onOpen={() => openItem(x)} />
                      ))}
                    </ul>
                  </section>
                )
              })}
            </div>
          )}
          {pushKey && <PhoneNotifications publicKey={pushKey} />}
          {(pushKey || world.emails) && (
            <button type="button" onClick={openSettings} className="mt-2 flex w-full items-center justify-center gap-1.5 py-1.5 text-xs font-extrabold text-sky-ink">
              <Settings2 className="size-4" /> Notification settings
            </button>
          )}
        </Popover>
      )}
    </>
  )
}
