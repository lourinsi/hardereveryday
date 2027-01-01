import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { pendingInvite } from '../lib/invite'
import { UNFINISHED, UNTOUCHED } from '../lib/practice'
import { findLogIn, hasFullLoad, isBeforeStart, missionIn, workoutPatch } from '../lib/selectors'
import { isSupabaseConfigured } from '../lib/supabase'
import type { DailyLog } from '../lib/types'
import { readToured, storeToured, useApp, type AuthMode, type TabId } from '../state/appContext'
import { useOverlay } from '../state/overlays'
import { Mascot } from './Mascot'
import { ChunkyButton } from './ui'
import { WelcomeSheet } from './WelcomeSheet'

interface Step {
  /** The tab it is about, with its button lit up as well (but for `account`). The opening has none: it covers whatever page they came in on. */
  tab?: TabId
  /** What to light up on that page: the `data-tour` names. One that isn't there right now is left dark. */
  show?: string[]
  /** What they can try out in there, by `data-tour` name. Everything else stays locked. */
  tap?: string[]
  /** How the day looks when the step begins: with what they ticked so far, with a workout ready to finish, or with nothing on it. */
  day?: 'SO_FAR' | 'READY' | 'EMPTY'
  /** It has buttons to sign up and to sign in. */
  account?: boolean
  title: string
  text: ReactNode
}

/** What the steps go by. `signUp`: they have no account yet, and can make one. */
interface Visitor {
  inGroup: boolean
  canRest: boolean
  signUp: boolean
  /** They came in with a friend's invite. */
  invited: boolean
}

/** Keep it at 10 or fewer, and each of them short. The details are in the Rules tab. */
const stepsFor = ({ inGroup, canRest, signUp, invited }: Visitor): Step[] => [
  {
    title: '👋 Welcome to Harder Everyday!',
    text: 'One workout a day, a little harder every day.',
  },
  {
    tab: 'today',
    show: ['mission'],
    tap: ['mission'],
    day: 'SO_FAR',
    title: '🏆 This is your number',
    text: (
      <>
        It grows a little every day. Rather run? Tap <b>🏃 Cardio</b>.
      </>
    ),
  },
  {
    tab: 'today',
    show: ['workout'],
    tap: ['workout'],
    day: 'SO_FAR',
    title: '👉 Pick your workout',
    text: 'One is already picked. Tap another to mix, and the number is split for you.',
  },
  {
    tab: 'today',
    show: ['finish'],
    tap: ['finish'],
    day: 'READY',
    title: '🎉 Done? Tap FINISHED',
    text: (
      <>
        Your day <b>only counts once you tap it</b>.
      </>
    ),
  },
  {
    tab: 'today',
    // Without a day to rest on, the skips they have.
    ...(canRest ? { show: ['rest'], tap: ['rest-tap'] } : { show: ['skips', 'month-skips'] }),
    day: 'EMPTY',
    title: '😴 Tired? Use a skip',
    text: (
      <>
        You get <b>{E.EXPIRING_SKIPS_PER_MONTH} ⏳</b> every month, plus <b>{E.BANKED_SKIPS_PER_MONTH} 🪙</b> you can save up.
      </>
    ),
  },
  {
    tab: 'calendar',
    show: ['calendar'],
    tap: ['calendar'],
    title: '📅 Plan ahead',
    text: (
      <>
        <b>Tap</b> a day to open it, <b>double-tap</b> to skip it, <b>hold</b> it for more.
      </>
    ),
  },
  {
    tab: 'friends',
    show: ['friends'],
    tap: ['help'],
    title: inGroup ? '🤝 See who’s done' : '🤝 Better with friends',
    text: inGroup ? (
      <>
        Do a friend’s workout on top of yours: you save their day and earn <b>+{E.RESCUE_BONUS} 🪙</b>.
      </>
    ) : (
      'See who’s done, and save each other’s days.'
    ),
  },
  {
    tab: 'rules',
    show: ['replay'],
    title: '📜 Every rule is here',
    text: 'With your settings, and this tour.',
  },
  ...(signUp
    ? [
        {
          tab: 'today',
          show: ['account'],
          account: true,
          title: invited ? '💌 Join your friends' : '💾 Save your progress',
          text: invited ? 'Sign up to join their group. It saves your workouts too.' : 'Sign up, and your workouts are safe on any phone.',
        } satisfies Step,
      ]
    : []),
]

/** The calendar's step, once they have opened a day there. */
const DAY_OPEN: Pick<Step, 'show' | 'tap' | 'title' | 'text'> = {
  show: ['workout', 'rest'],
  tap: ['workout', 'rest-tap'],
  title: '📅 Plan this day',
  text: 'Pick a workout, or take a rest.',
}

interface Box {
  x: number
  y: number
  w: number
  h: number
  /** Taps go through to what is in it. */
  open: boolean
}

/** Room around what is lit up, and between it and the edges. */
const PAD = 6
const GAP = 16

const find = (name: string) => document.querySelector(`[data-tour="${name}"]`)

function boxOf(el: Element): Omit<Box, 'open'> {
  const r = el.getBoundingClientRect()
  return { x: r.left - PAD, y: r.top - PAD, w: r.width + 2 * PAD, h: r.height + 2 * PAD }
}

const same = (a: Box[], b: Box[]) => a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y && p.w === b[i].w && p.h === b[i].h && p.open === b[i].open)

/** Locks the page for taps, the keyboard and screen readers, but for these parts of it. */
function lockAllBut(el: Element | null, open: readonly Element[]) {
  if (!el || open.includes(el)) return unlock(el)
  if (!open.some((x) => el.contains(x))) {
    if (!el.hasAttribute('inert')) el.setAttribute('inert', '')
    return
  }
  el.removeAttribute('inert')
  for (const child of el.children) lockAllBut(child, open)
}

function unlock(part: Element | null) {
  part?.removeAttribute('inert')
  for (const el of part?.querySelectorAll('[inert]') ?? []) el.removeAttribute('inert')
}

/**
 * The guided tour: walks through the real tabs, darkens the page and lights up what each step is about. The card
 * stays at the bottom, so Next is always in the same place. What a step is about can be tried out right there; nothing else
 * underneath can be tapped, and nothing that is tried out is saved (see practice.ts).
 */
function TourOverlay({ onDone }: { onDone: () => void }) {
  const { snapshot, me, guest, activeGroup, tab, setTab, today, setSelectedDate, canPlan, practice, setPractice, dateView, closeDateView } = useApp()
  const [index, setIndex] = useState(0)
  const [boxes, setBoxes] = useState<Box[]>([])
  const card = useRef<HTMLDivElement>(null)
  const id = useId()
  /** There is something to try out in this step. Stays on once seen: using it can take it off the page. */
  const [hint, setHint] = useState(false)
  const day = E.clampToChallenge(today)
  const [invited] = useState(() => !!pendingInvite())
  const steps = stepsFor({ inGroup: !!activeGroup, canRest: canPlan(day) && !isBeforeStart(me, day), signUp: !!guest && isSupabaseConfigured, invited })
  /** They opened a day in the calendar's step. */
  const dayOpen = steps[index].tab === 'calendar' && tab === 'calendar' && !!dateView
  const step: Step = dayOpen ? { ...steps[index], ...DAY_OPEN } : steps[index]
  const last = index === steps.length - 1

  /** The day as a step begins with it, whatever is really on it. */
  const dayFor = (kind: NonNullable<Step['day']>): Partial<DailyLog> => {
    const soFar = { ...UNTOUCHED, ...practice?.[day], ...UNFINISHED }
    if (kind === 'EMPTY') return UNTOUCHED
    if (kind === 'SO_FAR' || (practice?.[day] && hasFullLoad(findLogIn(snapshot, me.id, day)))) return soFar
    // FINISHED only works with a whole workout: the one that is picked by default, also if they have just taken that away.
    const mission = missionIn(snapshot, me.id, day)
    return { ...soFar, ...workoutPatch(mission, E.autoFill(mission.exercises, [mission.exercises[0].key], mission.requiredUnits)) }
  }
  const goTo = (i: number) => {
    const { tab: next, day: kind } = steps[i]
    setPractice(next ? (kind ? { [day]: dayFor(kind) } : {}) : null)
    setHint(false)
    if (next === 'today') setSelectedDate(day)
    // In place of the page, so the tour leaves no trail of tabs behind for the Back button.
    if (next && next !== tab) setTab(next, 'replace')
    setIndex(i)
  }
  const close = () => {
    setPractice(null)
    // Once it has moved them around, it ends where the day starts. Skipped at once, they stay where they were.
    if (index > 0) {
      setSelectedDate(day)
      setTab('today', 'replace')
    }
    onDone()
  }
  const openAuth = (mode: AuthMode) => {
    close()
    guest?.openAuth(mode)
  }
  useOverlay(true, close)

  // The opening covers the page. After that it scrolls: what they try out can be longer than the room above the card.
  const opening = !step.tab
  useEffect(() => {
    if (!opening) return
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = overflow
    }
  }, [opening])
  useEffect(() => {
    const page = document.getElementById('root')
    const { overflowAnchor } = document.documentElement.style
    // It holds the page in place itself, below. The room at the end lets the last thing on a page scroll clear of the card.
    document.documentElement.style.overflowAnchor = 'none'
    if (page) page.style.paddingBottom = '40dvh'
    return () => {
      document.documentElement.style.overflowAnchor = overflowAnchor
      if (page) page.style.paddingBottom = ''
      unlock(page)
      setPractice(null)
    }
  }, [setPractice])

  useEffect(() => {
    card.current?.focus({ preventScroll: true })
  }, [index, dayOpen])

  // Follows what is lit up from frame to frame: the page can still be loading, scrolling or changing size.
  const targets = [...(step.show ?? []), step.tab && !step.account && `nav-${step.tab}`].filter(Boolean).join(' ')
  const taps = (step.tap ?? []).map((name) => `[data-tour="${name}"]`).join()
  useLayoutEffect(() => {
    const names = targets ? targets.split(' ') : []
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const page = document.getElementById('root')
    let settled = ''
    let frame = 0
    /** They have started using the page: from then on it only moves to keep what is lit up where it is, or to show what they opened in it. */
    let touched = false
    let seen: { at: number; top: number; height: number } | null = null
    const touch = (e: Event) => {
      if (!(e.target instanceof Node && card.current?.contains(e.target))) touched = true
    }
    const uses = ['pointerdown', 'wheel', 'keydown'] as const
    for (const type of uses) window.addEventListener(type, touch, { passive: true })
    const follow = () => {
      const found = names.flatMap((name) => find(name) ?? [])
      const isTab = (el: Element) => !!el.getAttribute('data-tour')?.startsWith('nav-')
      // A long page is lit down to the card, not behind the tabs: only one of those is meant.
      const cardBox = card.current?.getBoundingClientRect()
      const end = (cardBox?.bottom ?? window.innerHeight) + PAD
      const tappable = taps ? [...document.querySelectorAll(taps)] : []
      lockAllBut(page, tappable)
      if (tappable.some((el) => el.matches(':enabled') || el.querySelector('button:enabled'))) setHint(true)
      const next = found.flatMap((el) => {
        const box = { ...boxOf(el), open: !isTab(el) && tappable.some((t) => el.contains(t)) }
        if (isTab(el)) return box
        // Not lit yet while all of it is still behind the card.
        return cardBox && box.y > cardBox.top - PAD ? [] : { ...box, h: Math.max(0, Math.min(box.h, end - box.y)) }
      })
      setBoxes((prev) => (same(prev, next) ? prev : next))
      // The tab's button never scrolls, the rest is brought into the room above the card.
      const onPage = found.filter((el) => !isTab(el)).map(boxOf)
      if (onPage.length && card.current) {
        const top = Math.min(...onPage.map((b) => b.y))
        const height = Math.max(...onPage.map((b) => b.y + b.h)) - top
        const room = card.current.getBoundingClientRect().top
        const at = top + window.scrollY
        const place = [at, height, room].map(Math.round).join()
        if (touched) {
          const moved = seen && Math.abs(at - seen.at) > 1 ? top - seen.top : 0
          const grown = seen ? height - seen.height : 0
          const hidden = top - moved + height + GAP - room
          const shown = grown > 1 && hidden > 0 ? Math.min(grown, hidden, room / 2) : 0
          if (moved || shown) window.scrollBy({ top: moved + shown, behavior: 'instant' })
          seen = { at, top: top - moved - shown, height }
        } else if (place !== settled) {
          settled = place
          const above = Math.max(GAP, (room - height) / 2)
          window.scrollTo({ top: Math.max(0, top + window.scrollY - above), behavior: smooth ? 'smooth' : 'instant' })
        }
        if (!touched) seen = { at, top, height }
      }
      frame = requestAnimationFrame(follow)
    }
    follow()
    return () => {
      cancelAnimationFrame(frame)
      for (const type of uses) window.removeEventListener(type, touch)
    }
  }, [targets, taps])

  return createPortal(
    // Over the tabs, under the sheets and popovers (ui.tsx) that something they try out opens.
    <div role="dialog" aria-modal={!hint} aria-labelledby={`${id}-title`} aria-describedby={`${id}-text`} className="pointer-events-none fixed inset-0 z-[43]">
      <svg className="absolute inset-0 size-full" aria-hidden="true">
        <mask id={`${id}-mask`}>
          <rect width="100%" height="100%" fill="#fff" />
          {boxes.map((b, i) => (
            <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} rx={24} fill="#000" />
          ))}
        </mask>
        <rect width="100%" height="100%" className="fill-ink/65" mask={`url(#${id}-mask)`} />
        {boxes.map((b, i) => (
          <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} rx={24} fill="none" strokeWidth={4} className="stroke-sun" />
        ))}
        {/* Catches the taps everywhere but where there is something to try. */}
        <path
          fill="transparent"
          fillRule="evenodd"
          className="pointer-events-auto"
          d={['M0 0H9999V9999H0Z', ...boxes.filter((b) => b.open).map((b) => `M${b.x} ${b.y}h${b.w}v${b.h}h${-b.w}Z`)].join('')}
        />
      </svg>
      <div
        className={cx(
          'pointer-events-none absolute inset-x-0 flex justify-center px-3',
          // Clear of the tabs at the bottom, which light up too.
          step.tab ? 'bottom-[calc(6.25rem+env(safe-area-inset-bottom))]' : 'inset-y-0 items-center',
        )}
      >
        <div ref={card} tabIndex={-1} className="card pointer-events-auto w-full max-w-md animate-sheet p-4 outline-none">
          {!step.tab && <Mascot mood="party" className="mx-auto mb-2 size-28 animate-bob" />}
          <div className={cx('flex items-center gap-3', !step.tab && 'text-center')} aria-live="polite">
            {step.tab && <Mascot mood={last ? 'party' : 'happy'} className="size-14 shrink-0 max-[349px]:hidden" />}
            <div className="min-w-0 flex-1">
              <h2 id={`${id}-title`} className="font-display text-lg leading-tight font-semibold">
                {step.title}
              </h2>
              <p id={`${id}-text`} className="mt-1 text-sm font-semibold text-ink-soft">
                {step.text}
              </p>
              {hint && <p className="mt-1 text-[13px] font-extrabold text-mint-deep">👆 Try it! Nothing is saved.</p>}
            </div>
          </div>
          {step.account && (
            <div className="mt-3 flex gap-2">
              <ChunkyButton tone="white" className="flex-1" aria-haspopup="dialog" onClick={() => openAuth('signin')}>
                Sign in
              </ChunkyButton>
              <ChunkyButton tone="coral" className="flex-1" aria-haspopup="dialog" onClick={() => openAuth('signup')}>
                Sign up
              </ChunkyButton>
            </div>
          )}
          {step.tab ? (
            <div className="mt-3 flex items-center gap-2">
              <span className="flex flex-1 gap-0.5 min-[350px]:gap-1" role="img" aria-label={`Step ${index + 1} of ${steps.length}`}>
                {steps.map((s, i) => (
                  <span key={s.title} className={cx('h-2 rounded-full', i === index ? 'w-4 bg-coral' : i < index ? 'w-2 bg-coral/40' : 'w-2 bg-line-strong')} />
                ))}
              </span>
              <ChunkyButton tone="white" size="sm" className="whitespace-nowrap" onClick={() => (dayOpen ? closeDateView() : goTo(index - 1))}>
                {dayOpen ? '← Calendar' : 'Back'}
              </ChunkyButton>
              <ChunkyButton tone={step.account ? 'white' : 'coral'} size="sm" className="min-w-20 whitespace-nowrap" onClick={() => (last ? close() : goTo(index + 1))}>
                {step.account ? 'Later' : last ? 'Let’s go! 💪' : 'Next'}
              </ChunkyButton>
            </div>
          ) : (
            <ChunkyButton tone="coral" className="mt-4 w-full" onClick={() => goTo(1)}>
              Show me around
            </ChunkyButton>
          )}
          {!last && (
            <button type="button" onClick={close} className="mt-2 w-full py-1.5 text-center text-sm font-extrabold text-ink-soft underline underline-offset-2">
              Skip
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** The first time the app is opened on this device, signed in or not: the tour, then the word about emails. The Rules tab can start the tour again. */
export function FirstVisit() {
  const { me, demo, tourAgain, setTourAgain } = useApp()
  const [toured, setToured] = useState(() => readToured(me.id, !!demo))
  if (toured && !tourAgain) return <WelcomeSheet />
  return (
    <TourOverlay
      onDone={() => {
        storeToured(me.id, !!demo)
        setToured(true)
        setTourAgain(false)
      }}
    />
  )
}
