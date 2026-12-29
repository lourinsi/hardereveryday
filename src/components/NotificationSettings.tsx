import { useEffect, useRef } from 'react'
import { NOTIFICATIONS_HASH } from '../lib/emails'
import { BELL_SECTIONS, type BellSection } from '../lib/types'
import { useApp } from '../state/appContext'
import { PhoneNotifications } from './PhoneNotifications'
import { SectionTitle, Toggle } from './ui'

const CHOICES: Record<BellSection, { title: string; text: string }> = {
  TODO: { title: 'Needs you', text: 'Missed days, offers to help you, your workout and video at 9 PM' },
  SOON: { title: 'Coming up', text: 'Boss Days, Special Events, rest days, friends you can save' },
  NEWS: { title: 'Latest', text: 'What happened in your groups: help, skips, who is in or out' },
}

function EmailNotifications({ from, to }: { from: string; to: string }) {
  const { me, demo, backend, run, busy } = useApp()
  const wanted = me.email_sections
  const on = wanted.length > 0
  const save = (sections: readonly BellSection[], message: string) => void run(() => backend.setEmailSections(sections), message)
  return (
    <section aria-label="Email notifications" className="space-y-2.5">
      <Toggle
        checked={on}
        disabled={busy}
        onChange={(next) => save(next ? BELL_SECTIONS : [], next ? 'Emails are on 📧' : 'Emails are off')}
        label="📧 Email"
      />
      <p className="text-xs font-bold text-ink-soft">
        {on ? 'What’s new in your 🔔 also goes to ' : 'Get what’s new in your 🔔 at '}
        <b className="break-all text-ink">{to}</b>, even while the app is closed.
        {demo ? ' The demo sends nothing.' : on && ` Nothing there? Look in Spam for ${from}.`}
      </p>
      {on && (
        <ul className="space-y-2.5 rounded-2xl bg-cream p-3">
          {BELL_SECTIONS.map((id) => {
            const { title, text } = CHOICES[id]
            const checked = wanted.includes(id)
            return (
              <li key={id}>
                <Toggle
                  tone="sky"
                  checked={checked}
                  disabled={busy}
                  onChange={(next) =>
                    save(
                      BELL_SECTIONS.filter((x) => (x === id ? next : wanted.includes(x))),
                      next ? `You get “${title}” by email` : `No more emails about “${title}”`,
                    )
                  }
                  label={
                    <>
                      {title}
                      <span className="block font-sans text-xs font-bold text-ink-soft">{text}</span>
                    </>
                  }
                />
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** In the settings: where the bell's notifications go besides the bell itself. Only what the server is set up for. */
export function NotificationSettings() {
  const { world } = useApp()
  const { emails, pushKey } = world
  const card = useRef<HTMLElement>(null)
  // From the link in an email.
  useEffect(() => {
    if (window.location.hash === NOTIFICATIONS_HASH) card.current?.scrollIntoView()
  }, [])
  if (!emails && !pushKey) return null
  return (
    <section ref={card} id="notification-settings" className="card scroll-mt-4 p-4">
      <SectionTitle icon="🔔" className="mb-3">
        Notifications
      </SectionTitle>
      {emails && <EmailNotifications {...emails} />}
      {pushKey && <PhoneNotifications publicKey={pushKey} />}
    </section>
  )
}
