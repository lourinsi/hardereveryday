import { isAuthRetryableFetchError, type AuthError, type SupabaseClient } from '@supabase/supabase-js'
import { Mail } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { isMeaningfulGuestLog } from '../lib/guestImport'
import { formatInviteCode, pendingInvite } from '../lib/invite'
import { isDemoUsername, signInDemo } from '../lib/supabase'
import { useApp, type AuthMode } from '../state/appContext'
import { InAppBrowserNotice } from './InstallApp'
import { Mascot } from './Mascot'
import { ConnectSupabaseForm, SupabaseSetupSteps } from './SupabaseSetup'
import { ChunkyButton, Notice, Segmented, Sheet } from './ui'

const FIELD = 'w-full rounded-xl border-2 border-line-strong bg-white px-3 py-2.5 font-semibold'

/** "Failed to fetch" helps nobody. */
const problemOf = (error: AuthError) => (isAuthRetryableFetchError(error) ? "Can't reach the server. Are you online?" : error.message)
/** Most problems are returned, but some are thrown. */
const thrown = (err: unknown) => `That didn't work: ${err instanceof Error ? err.message : String(err)}`

function Page({ children }: { children: ReactNode }) {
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
        {children}
      </div>
    </div>
  )
}

/** They came in through the link of a forgotten password, so they are signed in: time to pick a new one. */
export function NewPasswordScreen({ client, onDone }: { client: SupabaseClient; onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const save = async () => {
    setBusy(true)
    try {
      const { error } = await client.auth.updateUser({ password })
      if (error) setProblem(problemOf(error))
      else onDone()
    } catch (err) {
      setProblem(thrown(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Page>
      <section className="card space-y-3 p-5">
        <h2 className="font-display text-xl font-semibold">Pick a new password</h2>
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-label="New password"
            placeholder="New password"
            autoComplete="new-password"
            className={FIELD}
          />
          <ChunkyButton type="submit" tone="coral" className="w-full" disabled={busy}>
            Save and open the app
          </ChunkyButton>
        </form>
        {problem && <Notice tone="sos">{problem}</Notice>}
        <button type="button" className="w-full text-sm font-extrabold text-sky-ink" onClick={onDone}>
          Not now, open the app
        </button>
      </section>
    </Page>
  )
}

const SUBMIT = { signin: 'Sign in', signup: 'Sign up', forgot: 'Send me a link' }

/** Leave the current workout mounted while someone signs in or checks out account options. */
export function AuthSheet({ client, initialMode, onClose }: { client: SupabaseClient | null; initialMode: AuthMode; onClose: () => void }) {
  const { guest, world } = useApp()
  const guestPlan = world.accounts[0]?.day_plan ?? 'STRENGTH'
  const hasGuestLogs = !!guest && world.logs.some((l) => isMeaningfulGuestLog(l, guestPlan))
  const [mode, setMode] = useState<keyof typeof SUBMIT>(client ? initialMode : 'signin')
  const [typed, setTyped] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [invite] = useState(pendingInvite)
  const [msg, setMsg] = useState<{ tone: 'sos' | 'mint'; text: string } | null>(null)

  // Sheet moves focus into its portal first. Unlock the app before it returns focus to the opener.
  useEffect(() => {
    const root = document.getElementById('root')
    if (!root || root.inert) return
    root.inert = true
    return () => {
      root.inert = false
    }
  }, [])

  const google = async () => {
    if (!client) return
    setBusy(true)
    try {
      const { error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } })
      if (error) setMsg({ tone: 'sos', text: problemOf(error) })
    } catch (err) {
      setMsg({ tone: 'sos', text: thrown(err) })
    } finally {
      setBusy(false)
    }
  }

  const submit = async () => {
    // Phone keyboards like to add a space after a suggestion.
    const email = typed.trim()
    setMsg(null)
    if (mode === 'signin') {
      if (signInDemo(email, password)) return setBusy(true)
      if (isDemoUsername(email)) return setMsg({ tone: 'sos', text: 'Wrong username or password.' })
      if (!email.includes('@')) return setMsg({ tone: 'sos', text: 'Enter the email address you signed up with.' })
    }
    if (!client) return setMsg({ tone: 'sos', text: 'Accounts need a Supabase project. Only the demo login works for now.' })
    setBusy(true)
    try {
      if (mode === 'forgot') {
        const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
        const sent = `If ${email} has an account here, a link is on its way. Open it on this device to pick a new password.`
        return setMsg(error ? { tone: 'sos', text: problemOf(error) } : { tone: 'mint', text: sent })
      }
      const res =
        mode === 'signin'
          ? await client.auth.signInWithPassword({ email, password })
          : await client.auth.signUp({ email, password, options: { data: { display_name: name.trim() || email.split('@')[0] }, emailRedirectTo: window.location.origin } })
      if (res.error) setMsg({ tone: 'sos', text: problemOf(res.error) })
      // Who has an account already gets the same answer, but no email.
      else if (mode === 'signup' && !res.data.session) setMsg({ tone: 'mint', text: 'Check your email to confirm, then sign in. No email? You may have an account already: try signing in.' })
    } catch (err) {
      setMsg({ tone: 'sos', text: thrown(err) })
    } finally {
      setBusy(false)
    }
  }

  const show = (to: typeof mode) => {
    setMsg(null)
    setMode(to)
  }
  const link = (to: typeof mode, label: string) => (
    <button
      type="button"
      disabled={busy}
      className="w-full py-1 text-sm font-extrabold text-sky-ink"
      onClick={() => show(to)}
    >
      {label}
    </button>
  )

  return (
    <Sheet open onClose={onClose} title={mode === 'forgot' ? 'Reset password' : '💾 Save your progress'} className="max-w-md!">
      <div className="space-y-3">
        {client && mode !== 'forgot' && (
          <Segmented
            label="Sign in or sign up"
            value={mode}
            options={[
              { id: 'signin', label: SUBMIT.signin },
              { id: 'signup', label: SUBMIT.signup },
            ]}
            onChange={show}
            disabled={busy}
            className="bg-cream-deep"
          />
        )}
        <InAppBrowserNotice />
        {invite && (
          <Notice tone="violet" icon={<span className="text-2xl">💌</span>} title="You're invited!">
            After this you can join <b className="inline-block w-max max-w-full wrap-anywhere">{formatInviteCode(invite)}</b>.
          </Notice>
        )}
        {!client && (
          <Notice tone="sky" title="Not connected yet">
            Accounts need a Supabase project. You can keep logging as a guest or sign in to the demo.
          </Notice>
        )}
        {guest?.temporary ? (
          <Notice tone="sos" title="This browser can’t save">
            {hasGuestLogs
              ? 'Use your email here, and your workouts come along. Google reloads the page, so export a backup first (Rules).'
              : 'With an account your workouts are kept.'}
          </Notice>
        ) : (
          hasGuestLogs && mode !== 'forgot' && <p className="text-center text-sm font-bold text-ink-soft">💪 The workouts you did here can come along.</p>
        )}
        {mode === 'forgot' ? (
          <p className="text-sm font-bold text-ink-soft">We’ll email you a link to pick a new one.</p>
        ) : (
          client && (
            <>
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
            </>
          )
        )}
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          {mode === 'signup' && <input aria-label="Display name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" className={FIELD} />}
          <input
            type={mode === 'signin' ? 'text' : 'email'}
            inputMode="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            aria-label={mode === 'signin' ? 'Email or username' : 'Email'}
            placeholder={mode === 'signin' ? 'Email or username' : 'you@example.com'}
            autoComplete={mode === 'signin' ? 'username' : 'email'}
            className={FIELD}
          />
          {mode !== 'forgot' && (
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-label="Password"
              placeholder="Password"
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              className={FIELD}
            />
          )}
          <ChunkyButton type="submit" tone="coral" className="w-full" disabled={busy}>
            <Mail className="size-5" /> {SUBMIT[mode]}
          </ChunkyButton>
        </form>
        {msg && (
          <div role="status">
            <Notice tone={msg.tone}>{msg.text}</Notice>
          </div>
        )}
        {client && mode === 'signin' && link('forgot', 'Forgot your password?')}
        {client && mode === 'forgot' && link('signin', 'Back')}
      </div>
      {!client && (
        <details className="mt-4 rounded-2xl bg-cream p-4">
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
      <button type="button" className="mt-3 min-h-10 w-full font-display text-sm font-semibold text-ink-soft" onClick={onClose}>
        Not now
      </button>
    </Sheet>
  )
}
