import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cx } from '../lib/cx'
import * as E from '../lib/harderEveryday'
import { readToured, storeToured, useApp, type TabId } from '../state/appContext'
import { useOverlay } from '../state/overlays'
import { Mascot } from './Mascot'
import { ChunkyButton } from './ui'
import { WelcomeSheet } from './WelcomeSheet'

interface Step {
  /** The tab it is about, with its button lit up as well. The opening has none: it covers whatever page they came in on. */
  tab?: TabId
  /** What to light up on that page: the `data-tour` names. One that isn't there right now is left dark. */
  show?: string[]
  title: string
  text: ReactNode
}

/** Keep it at 10 or fewer. The details are in the Rules tab. */
const stepsFor = (inGroup: boolean): Step[] => [
  {
    title: '👋 Welcome to Harder Everyday!',
    text: 'One workout a day, a little harder every day. First time here? Let me show you around, it’s quick.',
  },
  {
    tab: 'today',
    show: ['mission'],
    title: '🏆 This is your number',
    text: (
      <>
        Most days it’s one push-up more than the day before. The last day of each month is a <b>🔒 Boss Day</b>. December’s is {E.dayNumber(E.CHALLENGE_END)}!
      </>
    ),
  },
  {
    tab: 'today',
    show: ['workout'],
    title: '👉 Tick your workout',
    text: 'Push-ups, squats, a run: you pick. Tick more than one and the number is split between them. It saves by itself.',
  },
  {
    tab: 'today',
    show: ['finish'],
    title: '🎉 Done? Tap FINISHED',
    text: (
      <>
        Your day <b>only counts once you tap it</b>, by {E.CUTOFF} the next morning.{inGroup && ' Then send your video to the group chat and switch this on.'}
      </>
    ),
  },
  {
    tab: 'today',
    show: ['skips', 'month-skips'],
    title: '😴 Need a rest? Use a skip',
    text: (
      <>
        Each month brings <b>{E.EXPIRING_SKIPS_PER_MONTH} ⏳ expiring</b> skips and <b>{E.BANKED_SKIPS_PER_MONTH} 🪙 reserved</b> one you can save up. A rest day costs 1, a Boss
        Day {E.BOSS_SKIP_COST}.
      </>
    ),
  },
  {
    tab: 'calendar',
    show: ['calendar'],
    title: '📅 See what’s coming',
    text: 'Tap any coming day to plan its workout or schedule a skip.',
  },
  {
    tab: 'friends',
    show: ['friends'],
    title: inGroup ? '🤝 See who’s done' : '🤝 Better with friends',
    text: inGroup ? (
      <>
        A friend can’t work out? Do their workout on top of yours: you save their day and earn <b>+{E.RESCUE_BONUS} 🪙 reserved skip</b>.
      </>
    ) : (
      'Create a group, or join one with an invite code. Then you see who’s done, and can save each other’s days.'
    ),
  },
  {
    tab: 'rules',
    show: ['replay'],
    title: '📜 Forgot something?',
    text: 'All the rules and your settings are here, and so is this tour. That’s it, you’re ready!',
  },
]

interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** Room around what is lit up, and between it and the edges. */
const PAD = 6
const GAP = 16

const find = (name: string) => document.querySelector(`[data-tour="${name}"]`)

function boxOf(el: Element): Box {
  const r = el.getBoundingClientRect()
  return { x: r.left - PAD, y: r.top - PAD, w: r.width + 2 * PAD, h: r.height + 2 * PAD }
}

const same = (a: Box[], b: Box[]) => a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y && p.w === b[i].w && p.h === b[i].h)

/**
 * The guided tour: walks through the real tabs, darkens the page and lights up what each step is about. The card
 * stays at the bottom, so Next is always in the same place. Nothing underneath can be tapped while it's open.
 */
function TourOverlay({ onDone }: { onDone: () => void }) {
  const { activeGroup, tab, setTab, today, setSelectedDate } = useApp()
  const [index, setIndex] = useState(0)
  const [boxes, setBoxes] = useState<Box[]>([])
  const card = useRef<HTMLDivElement>(null)
  const id = useId()
  const steps = stepsFor(!!activeGroup)
  const step = steps[index]
  const last = index === steps.length - 1

  const goTo = (i: number) => {
    const next = steps[i].tab
    if (next === 'today') setSelectedDate(E.clampToChallenge(today))
    // In place of the page, so the tour leaves no trail of tabs behind for the Back button.
    if (next && next !== tab) setTab(next, 'replace')
    setIndex(i)
  }
  const close = () => {
    // Once it has moved them around, it ends where the day starts. Skipped at once, they stay where they were.
    if (index > 0) {
      setSelectedDate(E.clampToChallenge(today))
      setTab('today', 'replace')
    }
    onDone()
  }
  useOverlay(true, close)

  useEffect(() => {
    const page = document.getElementById('root')
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    page?.setAttribute('inert', '')
    return () => {
      document.body.style.overflow = overflow
      page?.removeAttribute('inert')
    }
  }, [])

  useEffect(() => {
    card.current?.focus({ preventScroll: true })
  }, [index])

  // Follows what is lit up from frame to frame: the page can still be loading, scrolling or changing size.
  const targets = [...(step.show ?? []), step.tab && `nav-${step.tab}`].filter(Boolean).join(' ')
  useLayoutEffect(() => {
    const names = targets ? targets.split(' ') : []
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let settled = ''
    let frame = 0
    const follow = () => {
      const found = names.flatMap((name) => find(name) ?? [])
      const isTab = (el: Element) => !!el.getAttribute('data-tour')?.startsWith('nav-')
      // A long page is lit down to the card, not behind the tabs: only one of those is meant.
      const end = (card.current?.getBoundingClientRect().bottom ?? window.innerHeight) + PAD
      const next = found.map((el) => {
        const box = boxOf(el)
        return isTab(el) ? box : { ...box, h: Math.max(0, Math.min(box.h, end - box.y)) }
      })
      setBoxes((prev) => (same(prev, next) ? prev : next))
      // The tab's button never scrolls, the rest is brought into the room above the card.
      const onPage = found.filter((el) => !isTab(el)).map(boxOf)
      if (onPage.length && card.current) {
        const top = Math.min(...onPage.map((b) => b.y))
        const height = Math.max(...onPage.map((b) => b.y + b.h)) - top
        const room = card.current.getBoundingClientRect().top
        const place = [top + window.scrollY, height, room].map(Math.round).join()
        if (place !== settled) {
          settled = place
          const above = Math.max(GAP, (room - height) / 2)
          window.scrollTo({ top: Math.max(0, top + window.scrollY - above), behavior: smooth ? 'smooth' : 'instant' })
        }
      }
      frame = requestAnimationFrame(follow)
    }
    follow()
    return () => cancelAnimationFrame(frame)
  }, [targets])

  return createPortal(
    <div role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={`${id}-text`} className="fixed inset-0 z-[55]">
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
            </div>
          </div>
          {step.tab ? (
            <div className="mt-3 flex items-center gap-2">
              <span className="flex flex-1 gap-0.5 min-[350px]:gap-1" role="img" aria-label={`Step ${index + 1} of ${steps.length}`}>
                {steps.map((s, i) => (
                  <span key={s.title} className={cx('h-2 rounded-full', i === index ? 'w-4 bg-coral' : i < index ? 'w-2 bg-coral/40' : 'w-2 bg-line-strong')} />
                ))}
              </span>
              <ChunkyButton tone="white" size="sm" onClick={() => goTo(index - 1)}>
                Back
              </ChunkyButton>
              <ChunkyButton tone="coral" size="sm" className="min-w-20 whitespace-nowrap" onClick={() => (last ? close() : goTo(index + 1))}>
                {last ? 'Let’s go! 💪' : 'Next'}
              </ChunkyButton>
            </div>
          ) : (
            <ChunkyButton tone="coral" className="mt-4 w-full" onClick={() => goTo(1)}>
              Show me around
            </ChunkyButton>
          )}
          {!last && (
            <button type="button" onClick={close} className="mt-2 w-full py-1.5 text-center text-sm font-extrabold text-ink-soft underline underline-offset-2">
              I know what I’m doing
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** The first time someone is in the app on this device: the tour, then the word about emails. The Rules tab can start the tour again. */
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
