import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { useEffect, useMemo, useState } from 'react'
import { AuthScreen } from './components/AuthScreen'
import { Shell } from './components/Shell'
import { Splash } from './components/Splash'
import { DemoBackend } from './lib/demoBackend'
import { manilaToday } from './lib/harderEveryday'
import { isDemoSignedIn, supabase } from './lib/supabase'
import { SupabaseBackend } from './lib/supabaseBackend'
import { AppProvider } from './state/AppProvider'
import { readStoredPreview } from './state/appContext'

function DemoRoot() {
  const [backend] = useState(() => new DemoBackend(readStoredPreview('demo') ?? manilaToday()))
  return (
    <AppProvider backend={backend} demo={backend}>
      <Shell />
    </AppProvider>
  )
}

function LiveRoot({ client }: { client: SupabaseClient }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  useEffect(() => {
    void client.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = client.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [client])
  const userId = session?.user.id
  const backend = useMemo(() => (userId ? new SupabaseBackend(client, userId) : null), [client, userId])
  if (session === undefined) return <Splash message="Checking your session…" />
  if (!backend) return <AuthScreen client={client} />
  return (
    <AppProvider key={userId} backend={backend} demo={null}>
      <Shell />
    </AppProvider>
  )
}

export default function App() {
  if (isDemoSignedIn) return <DemoRoot />
  return supabase ? <LiveRoot client={supabase} /> : <AuthScreen client={null} />
}
