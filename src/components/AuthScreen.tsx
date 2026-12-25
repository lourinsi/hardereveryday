import type { SupabaseClient } from '@supabase/supabase-js'
import { Mail } from 'lucide-react'
import { useState } from 'react'
import { formatInviteCode, pendingInvite } from '../lib/invite'
import { setForceDemo } from '../lib/supabase'
import { Mascot } from './Mascot'
import { ChunkyButton, Notice } from './ui'

export function AuthScreen({ client }: { client: SupabaseClient }) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [invite] = useState(pendingInvite)
  const [msg, setMsg] = useState<{ tone: 'sos' | 'mint'; text: string } | null>(null)

  const google = async () => {
    setBusy(true)
    const { error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } })
    if (error) setMsg({ tone: 'sos', text: error.message })
    setBusy(false)
  }

  const submit = async () => {
    setBusy(true)
    setMsg(null)
    const res =
      mode === 'signin'
        ? await client.auth.signInWithPassword({ email, password })
        : await client.auth.signUp({ email, password, options: { data: { display_name: name.trim() || email.split('@')[0] }, emailRedirectTo: window.location.origin } })
    if (res.error) setMsg({ tone: 'sos', text: res.error.message })
    else if (mode === 'signup' && !res.data.session) setMsg({ tone: 'mint', text: 'Check your email to confirm, then sign in.' })
    setBusy(false)
  }

  return (
    <div className="min-h-dvh bg-gradient-to-b from-sun via-sun-deep/40 to-cream px-4 py-10">
      <div className="mx-auto max-w-sm space-y-5">
        <div className="text-center">
          <Mascot className="mx-auto size-28 animate-bob" />
          <h1 className="font-display text-4xl font-bold">
            <span className="sticker text-coral">HARDER</span> <span className="sticker text-sky-pop">EVERYDAY!</span>
          </h1>
          <p className="mt-1 font-bold text-ink-soft">The 2027 friend-group challenge</p>
        </div>
        {invite && (
          <Notice tone="violet" icon={<span className="text-2xl">💌</span>} title="You're invited to a group!">
            Sign in or create an account and you can join with code {formatInviteCode(invite)}.
          </Notice>
        )}
        <section className="card space-y-3 p-5">
          <ChunkyButton tone="white" className="w-full" disabled={busy} onClick={() => void google()}>
            <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
              <path fill="#4285F4" d="M23 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.2a5.3 5.3 0 0 1-2.3 3.5v2.9h3.7c2.2-2 3.4-5 3.4-8.5z" />
              <path fill="#34A853" d="M12 24c3.1 0 5.7-1 7.6-2.8l-3.7-2.9c-1 .7-2.3 1.1-3.9 1.1-3 0-5.5-2-6.4-4.7H1.8v3A11.5 11.5 0 0 0 12 24z" />
              <path fill="#FBBC05" d="M5.6 14.7a6.9 6.9 0 0 1 0-4.4v-3H1.8a11.5 11.5 0 0 0 0 10.4z" />
              <path fill="#EA4335" d="M12 4.6c1.7 0 3.2.6 4.4 1.7l3.3-3.3A11.5 11.5 0 0 0 1.8 7.3l3.8 3C6.5 6.6 9 4.6 12 4.6z" />
            </svg>
            Continue with Google
          </ChunkyButton>
          <div className="flex items-center gap-2 text-xs font-extrabold text-ink-soft uppercase">
            <span className="h-0.5 flex-1 bg-line" /> or email <span className="h-0.5 flex-1 bg-line" />
          </div>
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
          >
            {mode === 'signup' && (
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Display name (e.g. Leo)" className="w-full rounded-xl border-2 border-line-strong bg-white px-3 py-2.5 font-semibold" />
            )}
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" className="w-full rounded-xl border-2 border-line-strong bg-white px-3 py-2.5 font-semibold" />
            <input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} className="w-full rounded-xl border-2 border-line-strong bg-white px-3 py-2.5 font-semibold" />
            <ChunkyButton type="submit" tone="coral" className="w-full" disabled={busy}>
              <Mail className="size-5" /> {mode === 'signin' ? 'Sign in' : 'Create account'}
            </ChunkyButton>
          </form>
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
          <button type="button" className="w-full text-sm font-extrabold text-sky-ink" onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')}>
            {mode === 'signin' ? 'New here? Create an account' : 'Have an account? Sign in'}
          </button>
        </section>
        <button
          type="button"
          className="mx-auto block text-sm font-extrabold text-ink-soft underline"
          onClick={() => {
            setForceDemo(true)
            window.location.reload()
          }}
        >
          Just looking? Open Local Demo Mode
        </button>
      </div>
    </div>
  )
}
