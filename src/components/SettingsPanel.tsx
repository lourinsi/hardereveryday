import { Cloud, Download, RotateCcw, ShieldCheck, Smartphone } from 'lucide-react'
import { clearDeviceSupabaseConfig, isSupabaseConfigured, setForceDemo, supabaseConfig } from '../lib/supabase'
import { membersOf } from '../lib/selectors'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { ConnectSupabaseForm, SupabaseSetupSteps } from './SupabaseSetup'
import { ChunkyButton, Notice, SectionTitle } from './ui'

function GroupAdmin() {
  const { snapshot, world, me, backend, run, activeGroup } = useApp()
  const owner = membersOf(world, snapshot.groupId).some((m) => m.user_id === me.id && m.role === 'owner')
  if (!activeGroup || !(owner || me.role === 'admin')) return null
  return (
    <section className="card space-y-3 p-4">
      <SectionTitle icon={<ShieldCheck className="size-5" />}>Group admin</SectionTitle>
      <p className="text-sm font-semibold text-ink-soft">Fix mistakes: reinstate someone eliminated by a glitch, or eliminate by group vote.
        {` This only counts in ${activeGroup.emoji} ${activeGroup.name}.`}
      </p>
      {snapshot.profiles.map((p) => (
        <div key={p.id} className="flex items-center gap-2.5">
          <Avatar profile={p} size="sm" />
          <span className="min-w-0 flex-1 truncate font-bold">{p.display_name}</span>
          {p.status === 'ACTIVE' ? (
            <ChunkyButton tone="white" size="sm" onClick={() => window.confirm(`Eliminate ${p.display_name}? (libre food!)`) && void run(() => backend.adminSetStatus(activeGroup.id, p.id, 'ELIMINATED'), `${p.display_name} eliminated 🍕`)}>
              Eliminate
            </ChunkyButton>
          ) : (
            <ChunkyButton tone="mint" size="sm" onClick={() => void run(() => backend.adminSetStatus(activeGroup.id, p.id, 'ACTIVE'), `${p.display_name} is back in!`)}>
              Reinstate
            </ChunkyButton>
          )}
        </div>
      ))}
    </section>
  )
}

export function SettingsPanel() {
  const { backend, demo, today, realToday, notify } = useApp()
  const resetDemo = () => {
    if (!demo) return
    if (!window.confirm('Reset Demo Data? Your logs, groups, the 4 sample friends (Leo, Mark, Dave, Sam) and every skip start fresh.')) return
    demo.reset()
    notify('Demo data reset ✨ Fresh groups, fresh skips.', 'success')
  }
  const exportBackup = async () => {
    let data: unknown
    try {
      data = await backend.exportAll()
    } catch (err) {
      return notify(`Couldn't make the backup: ${err instanceof Error ? err.message : String(err)}`, 'error')
    }
    const payload = {
      app: 'harder-everyday',
      version: 2,
      exportedAt: new Date().toISOString(),
      mode: backend.mode,
      manilaToday: realToday,
      effectiveToday: today,
      data,
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `harder-everyday-backup-${realToday}.json`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }
  return (
    <div className="space-y-4">
      <GroupAdmin />
      <section className="card space-y-3 p-4">
        <SectionTitle icon="⚙️">Data &amp; mode</SectionTitle>
        {backend.mode === 'demo' ? (
          <Notice tone="violet" icon={<Smartphone className="size-5" />} title="Local Demo Mode">
            Everything lives in this browser (localStorage) with 2 sample groups — Barkada (Leo &amp; Mark) and Gym Bros (Mark, Dave &amp; Sam). Each group is its own game. Connect Supabase to
            play for real with your group.
          </Notice>
        ) : (
          <Notice tone="sky" icon={<Cloud className="size-5" />} title="Live · Supabase">
            Synced with {new URL(supabaseConfig.url).host} ({supabaseConfig.source === 'env' ? '.env.local' : 'keys saved on this device'}). Realtime updates on.
          </Notice>
        )}
        <div className="flex flex-wrap gap-2">
          {demo && (
            <ChunkyButton tone="white" size="sm" onClick={resetDemo}>
              <RotateCcw className="size-4" /> Reset Demo Data
            </ChunkyButton>
          )}
          <ChunkyButton tone="amber" size="sm" onClick={() => void exportBackup()}>
            <Download className="size-4" /> Export JSON backup
          </ChunkyButton>
          {backend.mode === 'supabase' && (
            <ChunkyButton
              tone="white"
              size="sm"
              onClick={() => {
                setForceDemo(true)
                window.location.reload()
              }}
            >
              Switch to Demo Mode
            </ChunkyButton>
          )}
          {backend.mode === 'demo' && isSupabaseConfigured && (
            <ChunkyButton
              tone="sky"
              size="sm"
              onClick={() => {
                setForceDemo(false)
                window.location.reload()
              }}
            >
              <Cloud className="size-4" /> Switch to Live
            </ChunkyButton>
          )}
          {supabaseConfig.source === 'device' && (
            <ChunkyButton
              tone="white"
              size="sm"
              onClick={() => {
                clearDeviceSupabaseConfig()
                window.location.reload()
              }}
            >
              Forget saved keys
            </ChunkyButton>
          )}
        </div>
        {backend.mode === 'demo' && supabaseConfig.source === 'none' && (
          <details id="connect-supabase" className="rounded-2xl border-2 border-dashed border-line-strong p-3">
            <summary className="cursor-pointer font-display font-semibold">Connect Supabase — setup steps</summary>
            <div className="space-y-4 pt-3">
              <SupabaseSetupSteps />
              <div className="rounded-2xl bg-cream-deep/60 p-3">
                <div className="mb-2 font-display text-sm font-semibold">No terminal handy? Connect just this device:</div>
                <ConnectSupabaseForm />
              </div>
            </div>
          </details>
        )}
      </section>
    </div>
  )
}
