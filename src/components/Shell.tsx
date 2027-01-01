import { WifiOff } from 'lucide-react'
import { useState } from 'react'
import { useApp } from '../state/appContext'
import { BottomNav } from './BottomNav'
import { CalendarTab } from './CalendarTab'
import { CalendarDateView } from './DayView'
import { FriendsTab } from './FriendsTab'
import { GroupSheet } from './GroupSheet'
import { GuestBar } from './GuestBar'
import { GuestImportPrompt } from './GuestImportPrompt'
import { isSupabaseConfigured } from '../lib/supabase'
import { Header } from './Header'
import { RulesTab } from './RulesTab'
import { ConnectSupabaseForm, SupabaseSetupSteps } from './SupabaseSetup'
import { TodayTab } from './TodayTab'
import { FirstVisit } from './Tour'
import { ChunkyButton, Notice, Sheet } from './ui'

function DemoBanner() {
  const { backend, demo, notify } = useApp()
  const [open, setOpen] = useState(false)
  if (backend.mode !== 'demo') return null
  if (isSupabaseConfigured) {
    return (
      <div className="relative mx-auto -mt-2 mb-4 flex max-w-2xl justify-center px-4">
        <div className="inline-flex flex-wrap items-center justify-center gap-x-1.5 rounded-full border-2 border-violet-200 bg-violet-50 px-3 py-1 text-xs font-extrabold text-violet-700">
          <span className="whitespace-nowrap">🧸 Demo Mode · resets on refresh</span>
          <button type="button" onClick={() => void backend.signOut()} className="whitespace-nowrap underline underline-offset-2">
            Sign out →
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className="relative mx-auto -mt-2 mb-4 flex max-w-2xl justify-center px-4">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex flex-wrap items-center justify-center gap-x-1.5 rounded-full border-2 border-violet-200 bg-violet-50 px-3 py-1 text-xs font-extrabold text-violet-700"
      >
        <span className="whitespace-nowrap">🧸 Demo Mode · resets on refresh</span>
        <span className="whitespace-nowrap underline underline-offset-2">Connect Supabase →</span>
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title="🧸 Demo Mode — Connect Supabase">
        <div className="space-y-4">
          <p className="text-sm font-semibold text-ink-soft">
            This is a test with 2 sample groups that is never saved: refresh to start over — Barkada (Leo, Mark, Bea &amp; Kiko) and Gym Bros (Mark,
            Dave &amp; Sam) — perfect for testing every rule with Preview Date. To play for real with your group, connect a free Supabase project:
          </p>
          <SupabaseSetupSteps />
          <details className="rounded-2xl border-2 border-dashed border-line-strong p-3">
            <summary className="cursor-pointer font-display text-sm font-semibold">No terminal handy? Connect just this device</summary>
            <div className="pt-3">
              <ConnectSupabaseForm />
            </div>
          </details>
          <div className="flex flex-wrap gap-2">
            <ChunkyButton tone="sky" size="sm" onClick={() => setOpen(false)}>
              Keep playing in Demo Mode
            </ChunkyButton>
            {demo && (
              <ChunkyButton
                tone="white"
                size="sm"
                onClick={() => {
                  if (window.confirm('Reset Demo Data? Your logs, groups, the 6 sample friends and every skip start fresh.')) {
                    demo.reset()
                    notify('Demo data reset ✨', 'success')
                    setOpen(false)
                  }
                }}
              >
                Reset Demo Data
              </ChunkyButton>
            )}
          </div>
        </div>
      </Sheet>
    </div>
  )
}

const CLOCK = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' })

/** The last load failed: what is on screen may be old. It keeps trying by itself. */
function OfflineBanner() {
  const { loadError, loadedAt, reload } = useApp()
  if (!loadError) return null
  return (
    <div role="status" className="mx-auto mb-4 max-w-2xl px-4">
      <Notice tone="amber" icon={<WifiOff className="size-5" />} title={`This is how things were at ${CLOCK.format(loadedAt)}`}>
        Couldn&apos;t load what&apos;s new: {loadError}.{' '}
        <button type="button" onClick={() => void reload()} className="font-extrabold underline underline-offset-2">
          Try again
        </button>
      </Notice>
    </div>
  )
}

export function Shell() {
  const { tab, dateView, guest, tourAgain } = useApp()
  return (
    // Room for the bottom nav (~5rem) plus breathing space. The nav also rises by the device's safe-area
    // inset (iPhone home indicator, Android gesture bar), so the last row of any page stays clear of it.
    <div className="min-h-dvh pb-[calc(7rem+env(safe-area-inset-bottom))]">
      <Header />
      {guest ? <GuestBar /> : <DemoBanner />}
      <OfflineBanner />
      <main className="mx-auto max-w-2xl px-4">
        {tab === 'today' && <TodayTab />}
        {tab === 'calendar' && (dateView ? <CalendarDateView date={dateView} /> : <CalendarTab />)}
        {tab === 'friends' && <FriendsTab />}
        {tab === 'rules' && <RulesTab />}
      </main>
      <BottomNav />
      {guest ? (
        tourAgain && <FirstVisit />
      ) : (
        <>
          <GroupSheet />
          <GuestImportPrompt />
        </>
      )}
    </div>
  )
}
