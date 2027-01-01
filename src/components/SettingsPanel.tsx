import { Cloud, Download, HardDriveUpload, LogOut, RotateCcw, ShieldCheck, Smartphone } from 'lucide-react'
import { useMemo, useState } from 'react'
import { guestBackend } from '../lib/guestBackend'
import { hasGuestProgress, planGuestImport } from '../lib/guestImport'
import { clearDeviceSupabaseConfig, supabaseConfig } from '../lib/supabase'
import * as E from '../lib/harderEveryday'
import { isOwner, personalSpace } from '../lib/selectors'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { DayPlanSetting } from './DayPlanSetting'
import { GuestImportSheet } from './GuestImportPrompt'
import { InstallSetting } from './InstallApp'
import { NotificationSettings } from './NotificationSettings'
import { ReinstateButton, StatusPills } from './PlayerBadges'
import { ConnectSupabaseForm, SupabaseSetupSteps } from './SupabaseSetup'
import { ChunkyButton, Notice, SectionTitle } from './ui'

function GroupAdmin() {
  const { snapshot, world, me, backend, run, busy, activeGroup } = useApp()
  const owner = isOwner(world, snapshot.groupId, me.id)
  if (!activeGroup || !(owner || me.role === 'admin')) return null
  return (
    <section className="card space-y-3 p-4">
      <SectionTitle icon={<ShieldCheck className="size-5" />}>Group admin</SectionTitle>
      <p className="text-sm font-semibold text-ink-soft">
        Bring back someone who is out (they get a permanent Revived badge), or eliminate someone by group vote.
        {!owner && " Only the group's owner can bring someone back."}
        {` This only counts in ${activeGroup.emoji} ${activeGroup.name}.`}
      </p>
      {snapshot.profiles.map((p) => (
        <div key={p.id} className="flex items-center gap-2.5">
          <Avatar profile={p} size="sm" />
          <div className="min-w-0 flex-1">
            <div className="truncate font-bold">{p.display_name}</div>
            <div className="flex flex-wrap gap-1">
              <StatusPills person={p} />
            </div>
          </div>
          {!E.isOut(p.status) && (
            <ChunkyButton
              tone="white"
              size="sm"
              disabled={busy}
              onClick={() =>
                window.confirm(`Eliminate ${p.display_name}? (libre food!)`) &&
                void run(() => backend.eliminateMember(activeGroup.id, p.id), `${p.display_name} eliminated 🍕`)
              }
            >
              Eliminate
            </ChunkyButton>
          )}
          <ReinstateButton person={p} />
        </div>
      ))}
    </section>
  )
}

export function SettingsPanel() {
  const { backend, demo, today, live, notify, guest, world, groups, activeGroup } = useApp()
  const [importOpen, setImportOpen] = useState(false)
  const [guestRev, setGuestRev] = useState(0)
  const canImportGuest = useMemo(() => {
    void guestRev
    if (backend.mode !== 'supabase') return false
    const db = guestBackend.peek()
    if (!db || !hasGuestProgress(db)) return false
    const targets = groups.length > 0 ? groups.map((g) => g.id) : [activeGroup?.id ?? personalSpace(world)?.id ?? ''].filter(Boolean)
    return targets.some((id) => planGuestImport(db, world, id).transferableCount > 0)
  }, [backend.mode, groups, activeGroup, world, guestRev])
  const resetDemo = () => {
    if (!demo) return
    if (!window.confirm('Reset Demo Data? Your logs, groups, the 6 sample friends (Leo, Mark, Bea, Kiko, Dave, Sam) and every skip start fresh.')) return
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
      version: 3,
      exportedAt: new Date().toISOString(),
      mode: backend.mode,
      challengeDay: today,
      data,
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `harder-everyday-backup-${today}.json`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }
  return (
    <div className="space-y-4">
      <DayPlanSetting />
      <InstallSetting />
      <NotificationSettings />
      <GroupAdmin />
      <section className="card space-y-3 p-4">
        <SectionTitle icon="⚙️">Data &amp; mode</SectionTitle>
        {guest ? (
          <Notice tone={guest.temporary ? 'sos' : 'sky'} icon={<Smartphone className="size-5" />} title="Guest mode">
            {guest.temporary
              ? 'This browser can’t save changes. Export a backup before signing in, refreshing or closing this page.'
              : 'Anyone using this browser can see your guest workouts. They stay separate from your account. Clearing site data removes them.'}
          </Notice>
        ) : backend.mode === 'demo' ? (
          <Notice tone="violet" icon={<Smartphone className="size-5" />} title="Local Demo Mode">
            Just a test: nothing is saved or sent to the database. Refreshing starts over with the same sample data, and closing the tab ends the demo. There are 2 sample groups — Barkada (Leo, Mark, Bea &amp; Kiko) and Gym Bros (Mark, Dave &amp; Sam) — and each is its own game. To
            play for real, sign out and use your own account.
          </Notice>
        ) : (
          <Notice tone="sky" icon={<Cloud className="size-5" />} title="Live · Supabase">
            Synced with {new URL(supabaseConfig.url).host} ({supabaseConfig.source === 'env' ? '.env.local' : 'keys saved on this device'}).{' '}
            {live ? 'Changes from your friends show up right away.' : 'No live connection right now, so it checks for changes every minute.'}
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
          {canImportGuest && (
            <ChunkyButton tone="sky" size="sm" onClick={() => setImportOpen(true)}>
              <HardDriveUpload className="size-4" /> Save guest progress…
            </ChunkyButton>
          )}
          {demo && (
            <ChunkyButton tone="white" size="sm" onClick={() => void demo.signOut()}>
              <LogOut className="size-4" /> Sign out of the demo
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
      {importOpen && (
        <GuestImportSheet
          open
          onClose={() => setImportOpen(false)}
          onSaved={() => {
            setImportOpen(false)
            setGuestRev((n) => n + 1)
          }}
        />
      )}
    </div>
  )
}
