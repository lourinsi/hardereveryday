import { Download, X } from 'lucide-react'
import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { askToInstall, chromeLink, installState, isAndroid, isInAppBrowser, isIOS, onInstallChange, readInstallHidden, storeInstallHidden } from '../lib/install'
import { useApp } from '../state/appContext'
import { ChunkyButton, Notice, SectionTitle } from './ui'

function Steps({ children }: { children: ReactNode }) {
  return <ol className="list-decimal space-y-1 pl-5 text-sm font-semibold marker:font-extrabold marker:text-coral">{children}</ol>
}

function OpenInBrowser() {
  return isAndroid() ? (
    <>
      <a href={chromeLink()} className="font-extrabold underline underline-offset-2">
        Open it in Chrome
      </a>
      , or use this browser’s menu.
    </>
  ) : (
    <>
      Open this browser’s menu (••• or the Share button) and choose <b>Open in Safari</b> or <b>Open in external browser</b>.
    </>
  )
}

/** How to get it on this phone. */
function HowToInstall() {
  const state = useSyncExternalStore(onInstallChange, installState)
  switch (state) {
    case 'INSTALLED':
      return <p className="text-sm font-semibold text-ink-soft">You’re using it right now. ✅</p>
    case 'ADDED':
      return <p className="text-sm font-semibold text-ink-soft">Done! ✅ Open Harder Everyday from your Home Screen from now on.</p>
    case 'IN_APP':
      return (
        <p className="text-sm font-semibold text-ink-soft">
          This browser is part of another app and can’t install anything. <OpenInBrowser />
        </p>
      )
    case 'PROMPT':
      return (
        <ChunkyButton tone="coral" className="w-full" onClick={() => void askToInstall()}>
          <Download className="size-5" /> Install the app
        </ChunkyButton>
      )
    case 'IPHONE':
      return (
        <Steps>
          <li>
            In Safari, tap <b>Share</b>. Don’t see it? Tap <b>•••</b> first.
          </li>
          <li>
            Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>. Leave <b>Open as Web App</b> on if it asks.
          </li>
          <li>Open it from your Home Screen. You may have to sign in once more.</li>
        </Steps>
      )
    case 'ANDROID':
      return (
        <Steps>
          <li>
            In Chrome, tap <b>⋮</b> at the top right.
          </li>
          <li>
            Tap <b>Add to Home screen</b>, then <b>Install</b>.
          </li>
          <li>Open it from your Home Screen.</li>
        </Steps>
      )
    case 'UNAVAILABLE':
      return <p className="text-sm font-semibold text-ink-soft">Open this site on your phone, in Chrome on Android or Safari on an iPhone, and the steps are here.</p>
  }
}

/** On the Today tab, on a phone that doesn't have it yet, until it is closed. */
export function InstallCard() {
  const { demo } = useApp()
  const [hidden, setHidden] = useState(readInstallHidden)
  const state = useSyncExternalStore(onInstallChange, installState)
  if (hidden || demo || state === 'INSTALLED' || !(isIOS() || isAndroid())) return null
  return (
    <section aria-label="Install the app" className="card space-y-3 p-4">
      <div className="flex items-start gap-3">
        <span className="text-2xl leading-none" aria-hidden="true">
          📲
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-lg leading-tight font-semibold">Get it on your phone</h2>
          <p className="text-sm font-semibold text-ink-soft">Its own icon, the full screen, and reminders if you want them.</p>
        </div>
        <button
          type="button"
          aria-label="Close"
          className="grid size-9 shrink-0 place-items-center rounded-full bg-cream-deep text-ink-soft"
          onClick={() => {
            storeInstallHidden()
            setHidden(true)
          }}
        >
          <X className="size-5" />
        </button>
      </div>
      <HowToInstall />
    </section>
  )
}

/** In the settings, always. */
export function InstallSetting() {
  return (
    <section className="card space-y-3 p-4">
      <SectionTitle icon="📲">App on your phone</SectionTitle>
      <HowToInstall />
    </section>
  )
}

/** On the sign-in screen: better to leave a browser like Messenger's before signing in than after. */
export function InAppBrowserNotice() {
  if (!isInAppBrowser()) return null
  return (
    <Notice tone="amber" icon={<span className="text-2xl">🧭</span>} title="Open this in your real browser">
      You’re in another app’s browser, where Google sign-in and installing don’t work. <OpenInBrowser />
    </Notice>
  )
}
