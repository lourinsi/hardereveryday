import { isAuthRetryableFetchError, type Session, type SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AuthSheet, NewPasswordScreen } from './components/AuthScreen'
import { Shell } from './components/Shell'
import { Splash } from './components/Splash'
import { DemoBackend } from './lib/demoBackend'
import { guestBackend } from './lib/guestBackend'
import { isDemoSignedIn, renewLoginAgain, supabase } from './lib/supabase'
import { SupabaseBackend } from './lib/supabaseBackend'
import { AppProvider } from './state/AppProvider'
import type { AuthMode } from './state/appContext'

function GuestRoot() {
  const [auth, openAuth] = useState<AuthMode | null>(null)
  return (
    <AppProvider backend={guestBackend} demo={null} openAuth={openAuth}>
      <Shell />
      {auth && <AuthSheet client={supabase} initialMode={auth} onClose={() => openAuth(null)} />}
    </AppProvider>
  )
}

function DemoRoot() {
  const [backend] = useState(() => new DemoBackend())
  return (
    <AppProvider backend={backend} demo={backend}>
      <Shell />
    </AppProvider>
  )
}

function LiveRoot({ client }: { client: SupabaseClient }) {
  /** Undefined until it's known whether someone is signed in here. */
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  /** The login here has to be renewed first, and the server can't be reached for that. It may well still be good. */
  const [offline, setOffline] = useState(!navigator.onLine)
  /** They came in through the link of a forgotten password. */
  const [recovering, setRecovering] = useState(false)
  const check = useCallback(
    () =>
      client.auth.getSession().then(({ data, error }) => {
        const unknown = isAuthRetryableFetchError(error)
        setOffline(unknown)
        if (!unknown) setSession(data.session)
      }),
    [client],
  )
  const retry = useCallback(() => {
    setOffline(!navigator.onLine)
    renewLoginAgain()
    void check()
  }, [check])
  useEffect(() => {
    void check()
    const { data } = client.auth.onAuthStateChange((event, next) => {
      // The first one says nothing about why there is no session: check() does.
      if (event === 'INITIAL_SESSION') return
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      if (!next) setRecovering(false)
      setSession(next)
    })
    window.addEventListener('online', retry)
    return () => {
      data.subscription.unsubscribe()
      window.removeEventListener('online', retry)
    }
  }, [client, check, retry])
  const userId = session?.user.id
  const email = session?.user.email
  const backend = useMemo(() => (userId ? new SupabaseBackend(client, userId, email) : null), [client, userId, email])
  if (session === undefined) {
    return <Splash message={offline ? "Can't reach the server. Are you online?" : 'Checking your session…'} onRetry={offline ? retry : undefined} />
  }
  if (!backend) return <GuestRoot />
  if (recovering) return <NewPasswordScreen client={client} onDone={() => setRecovering(false)} />
  return (
    <AppProvider key={userId} backend={backend} demo={null}>
      <Shell />
    </AppProvider>
  )
}

export default function App() {
  if (isDemoSignedIn) return <DemoRoot />
  return supabase ? <LiveRoot client={supabase} /> : <GuestRoot />
}
