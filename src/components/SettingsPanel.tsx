import { Cloud, Download, LogOut, Plug, ShieldCheck, Smartphone } from 'lucide-react'
import { useState } from 'react'
import { cx } from '../lib/cx'
import {
  clearDeviceSupabaseConfig,
  isSupabaseConfigured,
  looksLikeSupabaseConfig,
  saveDeviceSupabaseConfig,
  setForceDemo,
  supabaseConfig,
} from '../lib/supabase'
import { useApp } from '../state/appContext'
import { Avatar } from './Avatar'
import { ChunkyButton, Notice, SectionTitle } from './ui'

const EMOJIS = ['🐶', '🦁', '🦊', '🐼', '🐨', '🐯', '🐸', '🐵', '🐰', '🐻', '🐧', '🦄', '🐙', '🐢', '🦖', '🐱']
const COLORS = ['#FFE27A', '#FFD8A8', '#FFC9A8', '#FECACA', '#FBCFE8', '#E9D5FF', '#E3E8FF', '#BAE6FD', '#BBF7D0', '#E2E8F0']

function ProfileEditor() {
  const { me, backend, run } = useApp()
  const [name, setName] = useState(me.display_name)
  const [emoji, setEmoji] = useState(me.avatar_emoji)
  const [color, setColor] = useState(me.avatar_color)
  const dirty = name !== me.display_name || emoji !== me.avatar_emoji || color !== me.avatar_color
  return (
    <section className="card space-y-3 p-4">
      <SectionTitle icon="🙂">My profile</SectionTitle>
      <div className="flex items-center gap-3">
        <Avatar profile={{ ...me, avatar_emoji: emoji, avatar_color: color }} size="lg" />
        <input
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          className="min-w-0 flex-1 rounded-2xl border-2 border-line-strong bg-white px-3 py-2 font-display text-lg font-semibold"
          aria-label="Display name"
        />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {EMOJIS.map((e) => (
          <button key={e} type="button" onClick={() => setEmoji(e)} className={cx('grid size-10 place-items-center rounded-xl border-2 text-xl', emoji === e ? 'border-sky-pop bg-sky-wash' : 'border-line bg-white')}>
            {e}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {COLORS.map((c) => (
          <button key={c} type="button" aria-label={`Color ${c}`} onClick={() => setColor(c)} className={cx('size-8 rounded-full border-[3px]', color === c ? 'border-ink' : 'border-white shadow')} style={{ background: c }} />
        ))}
      </div>
      <ChunkyButton tone="sky" size="sm" disabled={!dirty || !name.trim()} onClick={() => void run(() => backend.updateProfile({ display_name: name.trim(), avatar_emoji: emoji, avatar_color: color }), 'Profile updated ✨')}>
        Save profile
      </ChunkyButton>
    </section>
  )
}

function GroupAdmin() {
  const { snapshot, me, backend, run } = useApp()
  if (me.role !== 'admin') return null
  return (
    <section className="card space-y-3 p-4">
      <SectionTitle icon={<ShieldCheck className="size-5" />}>Group admin</SectionTitle>
      <p className="text-sm font-semibold text-ink-soft">Fix mistakes: reinstate someone eliminated by a glitch, or eliminate by group vote.</p>
      {snapshot.profiles.map((p) => (
        <div key={p.id} className="flex items-center gap-2.5">
          <Avatar profile={p} size="sm" />
          <span className="min-w-0 flex-1 truncate font-bold">{p.display_name}</span>
          {p.status === 'ACTIVE' ? (
            <ChunkyButton tone="white" size="sm" onClick={() => window.confirm(`Eliminate ${p.display_name}? (libre food!)`) && void run(() => backend.adminSetStatus(p.id, 'ELIMINATED'), `${p.display_name} eliminated 🍕`)}>
              Eliminate
            </ChunkyButton>
          ) : (
            <ChunkyButton tone="mint" size="sm" onClick={() => void run(() => backend.adminSetStatus(p.id, 'ACTIVE'), `${p.display_name} is back in!`)}>
              Reinstate
            </ChunkyButton>
          )}
        </div>
      ))}
    </section>
  )
}

function ConnectSupabase() {
  const [url, setUrl] = useState(supabaseConfig.source === 'device' ? supabaseConfig.url : '')
  const [key, setKey] = useState('')
  const valid = looksLikeSupabaseConfig(url.trim(), key.trim())
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid) return
        saveDeviceSupabaseConfig(url, key)
        window.location.reload()
      }}
    >
      <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://YOUR-PROJECT.supabase.co" className="w-full rounded-xl border-2 border-line-strong bg-white px-3 py-2 text-sm font-semibold" aria-label="Supabase URL" />
      <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="anon / publishable key" className="w-full rounded-xl border-2 border-line-strong bg-white px-3 py-2 text-sm font-semibold" aria-label="Supabase anon key" />
      <ChunkyButton type="submit" tone="sky" size="sm" disabled={!valid}>
        <Plug className="size-4" /> Connect &amp; reload
      </ChunkyButton>
      <p className="text-xs font-semibold text-ink-soft">Saved on this device only. Prefer .env.local (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY) for the group build.</p>
    </form>
  )
}

export function SettingsPanel() {
  const { backend, demo, snapshot, today, realToday, run } = useApp()
  const exportBackup = () => {
    const payload = {
      app: 'harder-everyday',
      version: 1,
      exportedAt: new Date().toISOString(),
      mode: backend.mode,
      manilaToday: realToday,
      effectiveToday: today,
      data: demo ? demo.exportState() : snapshot,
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
      <ProfileEditor />
      <GroupAdmin />
      <section className="card space-y-3 p-4">
        <SectionTitle icon="⚙️">Data &amp; mode</SectionTitle>
        {backend.mode === 'demo' ? (
          <Notice tone="violet" icon={<Smartphone className="size-5" />} title="Local Demo Mode">
            Everything lives in this browser (localStorage) with 4 sample friends. Connect Supabase to play for real with your group.
          </Notice>
        ) : (
          <Notice tone="sky" icon={<Cloud className="size-5" />} title="Live · Supabase">
            Synced with {new URL(supabaseConfig.url).host} ({supabaseConfig.source === 'env' ? '.env.local' : 'keys saved on this device'}). Realtime updates on.
          </Notice>
        )}
        <div className="flex flex-wrap gap-2">
          <ChunkyButton tone="amber" size="sm" onClick={exportBackup}>
            <Download className="size-4" /> Export JSON backup
          </ChunkyButton>
          {backend.mode === 'supabase' && (
            <>
              <ChunkyButton tone="white" size="sm" onClick={() => void run(() => backend.signOut())}>
                <LogOut className="size-4" /> Sign out
              </ChunkyButton>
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
            </>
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
          <details className="rounded-2xl border-2 border-dashed border-line-strong p-3">
            <summary className="font-display font-semibold">Connect Supabase later…</summary>
            <div className="pt-3">
              <ConnectSupabase />
            </div>
          </details>
        )}
      </section>
    </div>
  )
}
