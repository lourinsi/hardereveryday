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
    <Sheet open onClose={done} title="📬 You get emails too">
      <div className="space-y-4">
        <ul className="space-y-2.5">
          <Tip icon="🔔" title="What’s new, in your inbox">
            To <b className="break-words text-ink">{emails.to}</b>, from <b className="break-words text-ink">{emails.from}</b>.
          </Tip>
          <Tip icon="🚫" title="Nothing there? Look in Spam">
            Mark it <b className="text-ink">Not spam</b>, and the next ones reach your inbox.
          </Tip>
          <Tip icon="⚙️" title="Too many?">
            Turn them off in <b className="text-ink">Rules → Settings</b>.
          </Tip>
        </ul>
        <ChunkyButton tone="coral" className="w-full" onClick={done}>
          Got it, let’s go! 💪
        </ChunkyButton>
      </div>
    </Sheet>
  )
}
