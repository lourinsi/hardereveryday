import { CalendarDays, Dumbbell, HeartHandshake, ScrollText } from 'lucide-react'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { walletOf } from '../lib/selectors'
import { useApp, type TabId } from '../state/appContext'

const ITEMS: { id: TabId; label: string; icon: typeof Dumbbell; tint: string }[] = [
  { id: 'today', label: 'Today', icon: Dumbbell, tint: 'text-sky-pop' },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays, tint: 'text-coral' },
  { id: 'friends', label: 'Friends', icon: HeartHandshake, tint: 'text-tangerine' },
  { id: 'rules', label: 'Rules', icon: ScrollText, tint: 'text-amber-pop' },
]

export function BottomNav() {
  const { tab, setTab, snapshot, me, today } = useApp()
  const date = E.clampToChallenge(today)
  const wallet = walletOf(snapshot, me.id, date)
  // Before launch nobody has a January wallet yet: show what Day 1 starts with.
  const preLaunch = today < E.CHALLENGE_START && !wallet.hasWallet
  const expiring = preLaunch ? E.EXPIRING_SKIPS_PER_MONTH : wallet.expiringLeft
  const banked = preLaunch ? wallet.banked + E.BANKED_SKIPS_PER_MONTH : wallet.banked
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto max-w-2xl px-3">
        <div className="mx-auto w-fit rounded-t-2xl border-2 border-b-0 border-line bg-cream-deep px-4 py-1.5 font-display text-[13px] font-semibold tracking-wide whitespace-nowrap shadow-[0_-4px_12px_-8px_rgba(146,108,30,0.4)] sm:text-sm">
          {preLaunch ? 'DAY 1 SKIPS' : 'MY SKIPS'}: {expiring} EXPIRING ⏳ • {banked} RESERVED 🪙
        </div>
        <nav
          aria-label="Main"
          className="mb-2 grid grid-cols-4 gap-1 rounded-3xl border-2 border-line bg-white p-1.5 shadow-[0_4px_0_0_var(--color-line),0_12px_30px_-12px_rgba(146,108,30,0.45)]"
        >
          {ITEMS.map(({ id, label, icon: Icon, tint }) => {
            const active = tab === id
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'btn-press flex flex-col items-center gap-0.5 rounded-2xl py-1.5 font-display text-[13px] font-semibold transition-colors sm:text-sm',
                  active ? 'bg-sun/70 text-ink shadow-[inset_0_-3px_0_0_rgba(217,154,11,0.35)]' : 'text-ink-soft hover:bg-cream',
                )}
              >
                <Icon className={cx('size-6 transition-transform', active ? `${tint} scale-110` : '')} strokeWidth={2.5} />
                {label}
              </button>
            )
          })}
        </nav>
      </div>
    </div>
  )
}
