import { useApp } from '../state/appContext'
import { BottomNav } from './BottomNav'
import { CalendarTab } from './CalendarTab'
import { FriendsTab } from './FriendsTab'
import { Header } from './Header'
import { RulesTab } from './RulesTab'
import { TodayTab } from './TodayTab'

function DemoBanner() {
  const { backend, setTab, tab } = useApp()
  if (backend.mode !== 'demo') return null
  return (
    <div className="relative mx-auto -mt-2 mb-4 flex max-w-2xl justify-center px-4">
      <button
        type="button"
        onClick={() => setTab('rules')}
        className="inline-flex flex-wrap items-center justify-center gap-x-1.5 rounded-full border-2 border-violet-200 bg-violet-50 px-3 py-1 text-xs font-extrabold text-violet-700"
      >
        <span className="whitespace-nowrap">🧸 Demo Mode · saved on this device</span>
        {tab !== 'rules' && <span className="whitespace-nowrap underline underline-offset-2">Connect Supabase →</span>}
      </button>
    </div>
  )
}

export function Shell() {
  const { tab } = useApp()
  return (
    <div className="min-h-dvh pb-40">
      <Header />
      <DemoBanner />
      <main className="mx-auto max-w-2xl px-4">
        {tab === 'today' && <TodayTab />}
        {tab === 'calendar' && <CalendarTab />}
        {tab === 'friends' && <FriendsTab />}
        {tab === 'rules' && <RulesTab />}
      </main>
      <BottomNav />
    </div>
  )
}
