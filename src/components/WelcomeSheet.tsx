import { useState, type ReactNode } from 'react'
import { readWelcomed, storeWelcomed, useApp } from '../state/appContext'
import { ChunkyButton, Sheet } from './ui'

function Tip({ icon, title, children }: { icon: string; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3 rounded-2xl bg-cream p-3">
      <span className="text-2xl leading-none" aria-hidden="true">
        {icon}
      </span>
      <div className="min-w-0">
        <div className="font-display font-semibold">{title}</div>
        <p className="text-sm font-semibold text-ink-soft">{children}</p>
      </div>
    </li>
  )
}

/** The first time someone is signed in here, after the tour: the app emails them, and those emails shouldn't end up in Spam. */
export function WelcomeSheet() {
  const { world, me, demo } = useApp()
  const [seen, setSeen] = useState(() => readWelcomed(me.id))
  const { emails } = world
  // Nothing to say without emails: the demo and a server without a sender send none, and some have turned them off.
  if (seen || demo || !emails || me.email_sections.length === 0) return null
  const done = () => {
    storeWelcomed(me.id)
    setSeen(true)
  }
  return (
    <Sheet open onClose={done} title="📬 One more thing: your email">
      <div className="space-y-4">
        <p className="text-sm font-semibold text-ink-soft">What’s new in your 🔔 also comes to your email, so you don’t miss a thing.</p>
        <ul className="space-y-2.5">
          <Tip icon="📬" title="Check your email">
            They go to <b className="break-words text-ink">{emails.to}</b>, from <b className="break-words text-ink">{emails.from}</b>. The first one comes
            when there’s something new for you.
          </Tip>
          <Tip icon="🚫" title="Don’t mark them as spam">
            Look in Spam too. If one landed there, mark it <b className="text-ink">Not spam</b>, so the next ones reach your inbox.
          </Tip>
          <Tip icon="⚙️" title="You’re in control">
            Choose which emails you get, or turn them off: <b className="text-ink">Rules tab → Notifications</b>.
          </Tip>
        </ul>
        <ChunkyButton tone="coral" className="w-full" onClick={done}>
          Got it, let’s go! 💪
        </ChunkyButton>
      </div>
    </Sheet>
  )
}
