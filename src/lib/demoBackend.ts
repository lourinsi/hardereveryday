/**
 * Local Demo Mode backend: two complete offline groups — Barkada (You, Leo, Mark, Bea, Kiko)
 * and Gym Bros (You, Mark, Dave, Sam). Everyone's workouts and skips are the same in all their groups, and each group says for itself
 * who is in or out. It lives in memory only: nothing is saved or sent anywhere, so every refresh starts from the same data. It runs on its own clock, which
 * Preview Date moves. Friends are simulated deterministically so every day has believable history, and all
 * rules run through the same code paths as the Postgres RPCs (see demoRules.ts).
 */
import * as E from './harderEveryday'
import * as R from './demoRules'
import { LocalBackend } from './localBackend'
import { newPlayer } from './selectors'
import { signOutDemo } from './supabase'
import {
  BackendError,
  BELL_SECTIONS,
  NOTIFICATION_ROWS,
  type Account,
  type Backend,
  type BellSection,
  type Group,
  type RescueRequest,
  type World,
} from './types'

/** The date the demo always opens on: January is finished, and every sample friend is in the middle of something (STORIES). */
export const DEMO_START_DATE: E.ISODate = '2027-02-10'
export const DEMO_ME = 'me'

const HOUR = 3_600_000
/** Days that go by in the demo are played in the evening, and close shortly after 4:00 AM. */
const eveningOf = (day: E.ISODate) => E.closesAt(day) - 9 * HOUR
const morningAfter = (day: E.ISODate) => E.closesAt(day) + HOUR / 12

type SpecialChoice = 'SPECIAL' | 'REGULAR' | 'SKIP'

interface Persona {
  /** Every other day is cardio for them. The others do push-ups every day, like you. */
  alternates?: boolean
  /** Their usual mix on a day shown as strength, and as cardio. */
  keys: Record<E.DayType, E.ExerciseKey[]>
  skipRate: number
  /** What they do on Days 100 / 200 / 300. */
  special: SpecialChoice
  /** Forgets the group chat video now and then. */
  forgetful?: boolean
  /** Gets to it late in the day, so there is someone to help. */
  late?: boolean
}

const PERSONAS: Record<string, Persona> = {
  leo: { keys: { STRENGTH: ['pushups'], CARDIO_CORE: ['distanceTenths'] }, skipRate: 0.05, special: 'SPECIAL' },
  mark: { alternates: true, keys: { STRENGTH: ['pushups', 'distanceTenths'], CARDIO_CORE: ['distanceTenths', 'plankSeconds'] }, skipRate: 0.04, special: 'SPECIAL' },
  bea: { alternates: true, keys: { STRENGTH: ['pushups', 'squats'], CARDIO_CORE: ['jumps'] }, skipRate: 0.1, special: 'REGULAR', late: true },
  kiko: { keys: { STRENGTH: ['squats'], CARDIO_CORE: ['distanceTenths'] }, skipRate: 0.1, special: 'REGULAR', forgetful: true },
  dave: { alternates: true, keys: { STRENGTH: ['pushups', 'squats'], CARDIO_CORE: ['distanceTenths', 'jumps'] }, skipRate: 0.2, special: 'SKIP', forgetful: true },
  sam: { keys: { STRENGTH: ['squats', 'jumps'], CARDIO_CORE: ['plankSeconds', 'jumps'] }, skipRate: 0.15, special: 'REGULAR', late: true },
}
const SAVIOR_PREFERENCE = ['mark', 'leo', 'bea', 'sam', 'dave', 'kiko']

/**
 * MISSED: the day closes unfinished, with no free skips left. CLEARED / savedBy: and the day after, they clear it themselves or that friend saves it.
 * IDLE: they just don't show up.
 */
type Twist = 'MISSED' | 'CLEARED' | 'IDLE' | { savedBy: string }

/**
 * What the sample friends are in the middle of when the demo opens, in days from that day. The rest days before it are
 * what they used their skips on.
 */
const STORIES: Record<string, { rested: readonly E.ISODate[]; days: Record<string, Twist> }> = {
  // Grace day 2 of 3. If she doesn't clear it, her next scheduled rest day pays for it at the cutoff.
  bea: {
    rested: ['2027-01-05', '2027-01-11', '2027-01-16', '2027-01-22', '2027-01-27', '2027-02-01', '2027-02-03', '2027-02-05'],
    days: { '-2': 'MISSED' },
  },
  // Out: he missed January's Boss Day, and February's skips can't pay for that. The owner (you) can bring him back.
  kiko: {
    rested: ['2027-01-04', '2027-01-09', '2027-01-15', '2027-01-20', '2027-01-25'],
    days: { '-10': 'MISSED', '-9': 'IDLE', '-8': 'IDLE', '-7': 'IDLE' },
  },
  // Last chance: his grace is used up, so only a friend can save yesterday, today.
  dave: {
    rested: ['2027-01-03', '2027-01-08', '2027-01-14', '2027-01-21', '2027-01-26', '2027-02-01', '2027-02-02', '2027-02-03', '2027-02-04', '2027-02-05'],
    days: { '-4': 'CLEARED', '-1': 'MISSED' },
  },
  // Last chance, and friends have saved him twice this month already: at the cutoff a scheduled rest day has to pay for it.
  sam: {
    rested: ['2027-01-06', '2027-01-12', '2027-01-17', '2027-01-23', '2027-01-28', '2027-02-01', '2027-02-02', '2027-02-03', '2027-02-04'],
    days: { '-5': { savedBy: 'mark' }, '-3': { savedBy: 'dave' }, '-1': 'MISSED' },
  },
}

/** Rest days the sample friends have scheduled, in days from the one the demo opens on (Dave can't afford his first one). */
const FRIEND_PLANS: Record<string, number[]> = { leo: [4, 17, 32], mark: [10, 25], bea: [5, 10], dave: [2, 23], sam: [11, 46, 53] }

/** What the sample friends wrote about their days, counted the same way. */
const FRIEND_COMMENTS: Record<string, Record<string, string>> = {
  leo: { '0': 'New PR: all of them without stopping 💪\nhttps://example.com/leo-workout', '-3': 'Slept 4 hours, did it anyway.' },
  mark: { '0': 'Did mine at 6am before work. Sore but happy.' },
  bea: { '-2': 'Fever since last night 🤒' },
  dave: { '-1': 'Double shift this week, legs are gone 😵' },
  sam: { '0': 'Knee feels weird, taking it easy.' },
}

/** Where a day is in the stories: how many days after the demo opened. */
const offsetOf = (db: R.DemoDB, date: E.ISODate) => String(E.diffDays(db.openedOn, date))

/** What a friend's story says about a day. There is none if the demo opened too early in the year for it. */
function twistOn(db: R.DemoDB, id: string, date: E.ISODate): Twist | undefined {
  const days = STORIES[id]?.days ?? {}
  const first = Math.min(...Object.keys(days).map(Number))
  return E.addDays(db.openedOn, Number.isFinite(first) ? first : 0) >= E.CHALLENGE_START ? days[offsetOf(db, date)] : undefined
}

/**
 * The two sample groups, plus your "Just me" space for when you leave both. Mark is in both groups.
 * You own Barkada (rename, rotate, kick, bring back); Mark owns Gym Bros (you're a plain member there).
 */
function seedGroups(db: R.DemoDB) {
  const samples = [
    { id: 'barkada', name: 'Barkada', emoji: '🌴', code: 'BARKADA2', members: [DEMO_ME, 'leo', 'mark', 'bea', 'kiko'] },
    { id: 'gym-bros', name: 'Gym Bros', emoji: '🏋️', code: 'GYMBUDS7', members: ['mark', DEMO_ME, 'dave', 'sam'] },
  ]
  // The first member owns the group; the rest joined one minute apart.
  const at = (day: number, minute: number) => Date.UTC(2026, 11, day, 0, minute)
  db.now = at(1, 0)
  const solo: Group = { id: 'just-me', name: 'Just me', emoji: '🙂', invite_code: 'me-', created_by: DEMO_ME, created_at: new Date(db.now).toISOString(), personal_of: DEMO_ME }
  db.groups.push(solo)
  db.groupMembers.push({ group_id: solo.id, user_id: DEMO_ME, role: 'owner', joined_at: solo.created_at })
  db.players.push(newPlayer(solo.id, DEMO_ME, solo.created_at))
  samples.forEach((g, i) => {
    db.groups.push({ id: g.id, name: g.name, emoji: g.emoji, invite_code: g.code, created_by: g.members[0], created_at: new Date(at(i + 1, 0)).toISOString(), personal_of: null })
    g.members.forEach((id, k) => {
      db.now = at(i + 1, k)
      R.enterGroup(db, g.id, id, k === 0 ? 'owner' : 'member')
    })
  })
}

function addFriendComment(db: R.DemoDB, id: string, date: E.ISODate) {
  const text = FRIEND_COMMENTS[id]?.[offsetOf(db, date)]
  if (text) R.setDayComment(db, R.GAME, id, date, text)
}

const FRIENDS = Object.keys(PERSONAS)
/** The game I am playing: my groups', or "Just me" without any. */
const myGame = (db: R.DemoDB) => (R.sharedGroup(db, DEMO_ME, DEMO_ME) === 'just-me' ? 'just-me' : R.GAME)

function seed(openedOn: E.ISODate): R.DemoDB {
  const p = (id: string, name: string, emoji: string, color: string, role: Account['role'] = 'member'): Account => ({
    id,
    display_name: name,
    avatar_emoji: emoji,
    avatar_color: color,
    role,
    day_plan: PERSONAS[id]?.alternates ? 'ALTERNATE' : 'STRENGTH',
    email_sections: BELL_SECTIONS,
    created_at: '2026-12-01T00:00:00.000Z',
  })
  const db: R.DemoDB = {
    accounts: [
      p(DEMO_ME, 'You', '🐶', '#FFE27A', 'admin'),
      p('leo', 'Leo', '🦁', '#FFD8A8'),
      p('mark', 'Mark', '🦊', '#FFC9A8'),
      p('bea', 'Bea', '🐰', '#FECACA'),
      p('kiko', 'Kiko', '🐸', '#BBF7D0'),
      p('dave', 'Dave', '🐼', '#E3E8FF'),
      p('sam', 'Sam', '🐨', '#E2E8F0'),
    ],
    groups: [],
    groupMembers: [],
    players: [],
    wallets: [],
    logs: [],
    rescues: [],
    transactions: [],
    standings: [],
    notifications: [],
    openedOn,
    simulatedThrough: null,
    now: E.LAUNCH_INSTANT_MS,
    nextTxId: 1,
    nextNotificationId: 1,
  }
  seedGroups(db)
  db.now = E.LAUNCH_INSTANT_MS
  for (const [id, days] of Object.entries(FRIEND_PLANS)) {
    for (const date of days.map((n) => E.addDays(openedOn, n))) if (E.isInChallenge(date)) R.setSkipPlanned(db, R.GAME, id, date, true)
  }
  return db
}

/** Deterministic 0..1 from strings (FNV-1a). */
function rand(...parts: string[]): number {
  let h = 0x811c9dc5
  for (const ch of parts.join('|')) {
    h ^= ch.charCodeAt(0)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0) / 4294967296
}

function safe(fn: () => void) {
  try {
    fn()
  } catch (err) {
    console.warn('[demo] simulation step skipped:', err)
  }
}

/** Take away the skips someone has free, expiring first. Rest days they have scheduled keep theirs. */
function drain(db: R.DemoDB, game: string, id: string, date: E.ISODate) {
  const p = R.playerOf(db, game, id)
  const wallet = R.walletsOf(db, p).find((w) => w.year_month === E.yearMonthOf(date))
  const used = { EXPIRING: 0, BANKED: 0 }
  while (R.freeSkips(db, p, date) > 0) {
    if (wallet && wallet.expiring_skips_left > 0) {
      wallet.expiring_skips_left--
      used.EXPIRING++
    } else {
      p.banked_skips--
      used.BANKED++
    }
  }
  for (const bucket of ['EXPIRING', 'BANKED'] as const) R.addTx(db, p, date, bucket, -used[bucket], 'DEMO_DRAIN')
}

function personaWorkout(db: R.DemoDB, id: string, date: E.ISODate, videoPosted = true, mode: E.DayMode = 'REGULAR') {
  const type = R.dayTypeOf(db, R.GAME, id, date)
  const mission = E.missionFor(date, type, mode)
  const existing = R.findLog(db, R.GAME, id, date)
  const carry = mode === 'REGULAR' ? (existing?.rescue_carry_units ?? 0) + R.reservedLoad(db, id, date) : 0
  const total = E.finishNeed(mission, carry)
  // A persona's usual mix, limited to what the mission counts (Special Event: push-ups only).
  const usual = (PERSONAS[id]?.keys[mission.family] ?? []).filter((k) => mission.exercises.some((d) => d.key === k))
  const values = E.autoFill(mission.exercises, usual.length ? usual : [mission.exercises[0].key], total)
  R.logWorkout(db, id, { groupId: R.GAME, date, type, mode, values, markFinished: true, videoPosted })
}

function restDay(db: R.DemoDB, game: string, id: string, date: E.ISODate) {
  R.takeRest(db, game, id, date)
  R.setVideoPosted(db, game, id, date, true)
}

/** Take a scheduled rest day, or drop it when they can't afford it (or are helping a friend). */
function takePlannedRest(db: R.DemoDB, game: string, id: string, date: E.ISODate): boolean {
  if (!R.isHelping(db, id, date) && E.canAffordSkip(date, R.walletState(db, game, id, date))) {
    restDay(db, game, id, date)
    return true
  }
  R.setSkipPlanned(db, game, id, date, false)
  return false
}

/** Help they said yes to (or asked for) that day, still to be done. */
const agreedHelp = (db: R.DemoDB, id: string, date: E.ISODate) =>
  db.rescues.find((r) => r.target_user_id === id && r.request_date === date && r.status === 'OPEN' && r.accepted_at)

/** Whose story has this friend saving their day before that one? It takes finishing your own workout first. */
const savesThen = (db: R.DemoDB, id: string, date: E.ISODate) =>
  Object.keys(STORIES).filter((x) => {
    const twist = twistOn(db, x, E.addDays(date, -1))
    return typeof twist === 'object' && twist.savedBy === id
  })

function simulateFriendPast(db: R.DemoDB, id: string, date: E.ISODate) {
  const persona = PERSONAS[id]
  const p = R.playerOf(db, R.GAME, id)
  if (R.isOutOfAll(db, p)) return
  const log = R.findLog(db, R.GAME, id, date)
  if (log && log.status !== 'PENDING') return
  const twist = twistOn(db, id, date)
  if (twist) return twist === 'IDLE' ? undefined : drain(db, R.GAME, id, date)
  if (log?.skip_planned && takePlannedRest(db, R.GAME, id, date)) return
  const info = E.getDayInfo(date)
  const busySaving = R.isHelping(db, id, date) || savesThen(db, id, date).length > 0
  // Until the demo opens, their stories say when they rested.
  const story = date < db.openedOn ? STORIES[id] : undefined
  if (story?.rested.includes(date) && E.canAffordSkip(date, R.walletState(db, R.GAME, id, date))) return restDay(db, R.GAME, id, date)
  const canRest = !busySaving && !story && R.freeSkips(db, p, date) >= info.skipCost
  if (info.isSpecialEvent && !busySaving) {
    if (persona.special === 'SPECIAL') return personaWorkout(db, id, date, true, 'SPECIAL_EVENT')
    if (persona.special === 'SKIP' && canRest) return restDay(db, R.GAME, id, date)
  }
  if (canRest && rand(id, date, 'skip') < persona.skipRate) return restDay(db, R.GAME, id, date)
  const forgot = !!persona.forgetful && rand(id, date, 'video') < 0.1
  personaWorkout(db, id, date, !forgot)
}

/** The day after a missed one, once everybody has worked out: they clear it with a note, or a friend saves it. */
function sortOutYesterday(db: R.DemoDB, date: E.ISODate) {
  const missed = E.addDays(date, -1)
  for (const id of FRIENDS) {
    const twist = twistOn(db, id, missed)
    if (twist === 'CLEARED') R.selfClearGraceDay(db, R.GAME, id, missed, 'Did it after midnight, too tired to log it')
    if (typeof twist === 'object') wrapUpHelp(db, R.rescueMissedDay(db, twist.savedBy, R.sharedGroup(db, twist.savedBy, id)!, id, missed))
  }
}

/** Today's live picture: most are done (or on the Special Event), and whoever tends to be late isn't yet. */
function simulateFriendToday(db: R.DemoDB, id: string, today: E.ISODate) {
  const persona = PERSONAS[id]
  if (R.isOutOfAll(db, R.playerOf(db, R.GAME, id))) return
  const log = R.findLog(db, R.GAME, id, today)
  if (log && log.status !== 'PENDING') return
  if (agreedHelp(db, id, today)) return
  if (log?.skip_planned && takePlannedRest(db, R.GAME, id, today)) return
  if (R.isHelping(db, id, today)) return personaWorkout(db, id, today)
  if (E.isSpecialEventDay(today) && persona.special === 'SPECIAL') return personaWorkout(db, id, today, true, 'SPECIAL_EVENT')
  if (!persona.late) personaWorkout(db, id, today)
}

/** What a friend who was helped does next: sends the video and thanks the helper. */
function wrapUpHelp(db: R.DemoDB, r: RescueRequest) {
  R.setVideoPosted(db, R.GAME, r.target_user_id, r.request_date, true)
  R.confirmThankYou(db, r.target_user_id, r.id, true, true)
}

/** Agreed help gets done, once everyone's workouts are in. On the day itself (`live`) your own part is up to you. */
function finishHelp(db: R.DemoDB, date: E.ISODate, live: boolean) {
  for (const r of db.rescues) {
    const helper = r.savior_1_id
    if (r.request_date !== date || r.status !== 'OPEN' || !r.accepted_at || !helper || (live && helper === DEMO_ME)) continue
    safe(() => {
      R.completeRescueSolo(db, helper, r.id)
      if (r.target_user_id !== DEMO_ME) wrapUpHelp(db, r)
      else if (!live) R.setVideoPosted(db, R.GAME, DEMO_ME, date, true)
    })
  }
}

/**
 * Days you jump over with Preview Date play out the way you planned them, so you stay in the game:
 * a scheduled rest is taken (when you can afford it), a saved plan is finished as planned (topped up
 * to a Regular 1× with the same exercises if it was short), and an untouched day is auto-cleared
 * (Regular, 1×, as strength or cardio: whichever the day is). Load you promised to a friend that day comes on top. Each one counts its GC video as posted.
 */
function autopilotMe(db: R.DemoDB, date: E.ISODate) {
  const groupId = myGame(db)
  if (R.isOutOfAll(db, R.playerOf(db, groupId, DEMO_ME))) return
  const log = R.findLog(db, groupId, DEMO_ME, date)
  if (log && log.status !== 'PENDING') return
  if (log?.skip_planned && takePlannedRest(db, groupId, DEMO_ME, date)) return
  const type = R.dayTypeOf(db, groupId, DEMO_ME, date)
  const carry = (log?.rescue_carry_units ?? 0) + R.reservedLoad(db, DEMO_ME, date)
  if (log && R.logUnits(log) > 0 && R.logUnits(log) >= E.finishNeed(R.logMission(log), carry)) {
    const note = log.note ?? '⏩ Done as planned (time travel)'
    const values = E.sanitizeWorkout(R.logMission(log), R.logValues(log))
    R.logWorkout(db, DEMO_ME, { groupId, date, type, mode: log.mode, values, markFinished: true, videoPosted: true, note })
    return
  }
  const mission = E.missionFor(date, type)
  const defs = mission.exercises
  const planned = log ? defs.filter((d) => R.logValues(log)[d.key] > 0).map((d) => d.key) : []
  const values = E.autoFill(defs, planned.length ? planned : [defs[0].key], E.finishNeed(mission, carry))
  R.logWorkout(db, DEMO_ME, { groupId, date, type, mode: 'REGULAR', values, markFinished: true, videoPosted: true, note: '⏩ Auto-filled (time travel)' })
}

/**
 * Let time pass until `to`. Every day on the way is played in the evening and closes at 4:00 AM, like the real thing.
 * Without `autopilot` your own days close the way you left them.
 */
function advance(db: R.DemoDB, to: number, autopilot: boolean) {
  const today = E.getEffectiveToday(to)
  let day = db.simulatedThrough ? E.addDays(db.simulatedThrough, 1) : E.CHALLENGE_START
  for (; day < today && day <= E.CHALLENGE_END; day = E.addDays(day, 1)) {
    const date = day
    db.now = Math.max(db.now, eveningOf(date))
    R.catchUp(db)
    // Whoever is getting help waits for it, and works out after all if it falls through.
    const play = (waiting: boolean) => {
      const ready = (id: string) => !waiting || !agreedHelp(db, id, date)?.savior_1_id
      for (const id of FRIENDS) if (ready(id)) safe(() => simulateFriendPast(db, id, date))
      if (autopilot && ready(DEMO_ME)) safe(() => autopilotMe(db, date))
    }
    play(true)
    finishHelp(db, date, !autopilot)
    play(false)
    safe(() => sortOutYesterday(db, date))
    for (const id of FRIENDS) addFriendComment(db, id, date)
    db.simulatedThrough = date
    db.now = morningAfter(date)
    R.catchUp(db)
  }
  db.now = to
  R.catchUp(db)
  if (!E.isInChallenge(today)) return
  for (const id of FRIENDS) {
    safe(() => simulateFriendToday(db, id, today))
    addFriendComment(db, id, today)
  }
  finishHelp(db, today, true)
}

/** The simulated day something happened. */
const dayOf = (at: string) => E.getEffectiveToday(Date.parse(at))

/** The same time of day on another challenge day. (Day 1 is 4 hours longer than the others.) */
const sameTimeOn = (day: E.ISODate, now: number) => E.closesAt(day) - Math.min(24 * HOUR, E.msUntilRollover(now))

/** A new demo at `now`: only today's news is unread, and Mark offers to do your workout in three days. */
function start(now: number): R.DemoDB {
  const today = E.getEffectiveToday(now)
  const db = seed(today)
  advance(db, now, true)
  for (const n of db.notifications) if (dayOf(n.created_at) < today) n.read_at = n.created_at
  const day = E.addDays(today, 3)
  if (E.isInChallenge(day)) safe(() => R.offerHelp(db, 'mark', DEMO_ME, day, 'barkada'))
  return db
}

export class DemoBackend extends LocalBackend implements Backend {
  protected readonly meId = DEMO_ME
  readonly mode = 'demo' as const
  private db: R.DemoDB
  /** How far the demo's clock is from the real one. */
  private shift: number
  private listeners = new Set<() => void>()

  constructor(today: E.ISODate = DEMO_START_DATE) {
    super()
    const now = sameTimeOn(today, Date.now())
    this.shift = now - Date.now()
    this.db = start(now)
  }

  private emit() {
    this.listeners.forEach((fn) => fn())
  }

  /** Copy-on-write: a failing rule leaves the state untouched. Days that are over by now close first, as on the server. */
  protected mutate<T>(fn: (db: R.DemoDB) => T): Promise<T> {
    const draft = structuredClone(this.db)
    const now = this.now()
    if (E.getEffectiveToday(now) > R.todayIn(draft)) advance(draft, now, false)
    else draft.now = now
    try {
      const out = fn(draft)
      this.db = draft
      this.emit()
      return Promise.resolve(out)
    } catch (err) {
      return Promise.reject(err)
    }
  }

  private rescueDate(id: string) {
    const r = this.db.rescues.find((x) => x.id === id)
    if (!r) throw new BackendError('Request not found')
    this.assertOpen(r.request_date)
    return r
  }

  // ---- demo-only controls -------------------------------------------------

  /** The demo's clock. */
  now() {
    return Date.now() + this.shift
  }

  private travel(to: number, autopilot: boolean) {
    const draft = structuredClone(this.db)
    advance(draft, to, autopilot)
    this.shift = to - Date.now()
    this.db = draft
    this.emit()
  }

  /** Preview Date: the same time of day on another day, or the real date and time. Days in between play out the way you planned them. */
  setToday(today: E.ISODate | null) {
    if (today !== this.getToday()) this.travel(today ? sameTimeOn(today, this.now()) : Date.now(), true)
  }

  /** 9:00 PM today, when the evening reminders start. */
  goToEvening() {
    this.travel(E.closesAt(this.getToday()) - E.EVENING_MS, false)
  }

  /** 2:00 AM tonight: the calendar has moved on, the challenge day hasn't. */
  goToLateNight() {
    this.travel(E.closesAt(this.getToday()) - 2 * HOUR, false)
  }

  /** 4:05 AM: today has just closed, the way you left it. */
  goToNextMorning() {
    this.travel(morningAfter(this.getToday()), false)
  }

  /** Reset Demo Data: fresh groups, re-simulated up to the current (preview) date. */
  reset() {
    this.db = start(this.now())
    this.emit()
  }

  /** Empty my own free skips, to try running out of them. */
  drainMySkips() {
    return this.mutate((db) => {
      this.assertToday(this.getToday())
      drain(db, myGame(db), DEMO_ME, this.getToday())
    })
  }

  /** Have a sample friend ask for help: today's workout or rest is undone (skips given back) and they ask in that group. */
  askForHelp(groupId: string, userId: string) {
    return this.mutate((db) => {
      const today = this.getToday()
      this.assertToday(today)
      const { display_name: name } = R.accountOf(db, userId)
      const p = R.playerOf(db, groupId, userId)
      const log = R.findLog(db, groupId, userId, today)
      if (db.rescues.some((r) => r.target_user_id === userId && r.request_date === today && r.status === 'COMPLETED')) throw new BackendError(`${name} was already helped today — pick someone else`)
      if ((log?.rescue_carry_units ?? 0) > 0 || R.isHelping(db, userId, today)) {
        throw new BackendError(`${name} is helping a friend today — pick someone else`)
      }
      if (log && log.status !== 'PENDING') {
        const undone = db.transactions.filter(
          (t) => t.group_id === p.group_id && t.user_id === userId && t.log_date === today && /^(SKIP_|SPECIAL_EVENT)/.test(t.reason),
        )
        const wallet = R.walletsOf(db, p).find((x) => x.year_month === E.yearMonthOf(today))
        for (const t of undone) {
          if (t.bucket === 'BANKED') p.banked_skips -= t.delta
          else if (wallet) wallet.expiring_skips_left -= t.delta
        }
        db.transactions = db.transactions.filter((t) => !undone.includes(t))
        db.logs = db.logs.filter((l) => l !== log)
      }
      R.requestRescue(db, userId, today, groupId)
    })
  }

  /** A sample friend saves the day I missed yesterday: in this group first, by someone who is only in this one if they can. Without any left there, in another. */
  saveMe(groupId: string) {
    return this.mutate((db) => {
      const today = this.getToday()
      let refusal: unknown = new BackendError('No friends left to help')
      const shared = (id: string) => db.groups.filter((g) => R.inGroup(db, g.id, id) && R.inGroup(db, g.id, DEMO_ME)).map((g) => g.id)
      const rank = (id: string) => (shared(id).includes(groupId) ? shared(id).length : 99)
      for (const id of SAVIOR_PREFERENCE.filter((x) => shared(x).length > 0).sort((a, b) => rank(a) - rank(b))) {
        if (R.playing(db, id).length === 0) continue
        try {
          // Their own workout of today goes first.
          if (E.isInChallenge(today) && !E.isSettledStatus(R.findLog(db, R.GAME, id, today)?.status)) personaWorkout(db, id, today)
          return void R.rescueMissedDay(db, id, shared(id)[0], DEMO_ME, E.addDays(today, -1))
        } catch (err) {
          refusal = err // Resting today, for one: ask the next one.
        }
      }
      throw refusal
    })
  }

  /** Sample friends who are helping someone today log the load for it (Regular track), once it's agreed. */
  private carryToday(db: R.DemoDB) {
    for (const r of db.rescues) {
      const helper = r.savior_1_id
      if (!E.isOpenDay(r.request_date, this.now()) || r.status !== 'OPEN' || !r.accepted_at || !helper || helper === DEMO_ME) continue
      const log = R.getOrCreateLog(db, R.GAME, helper, r.request_date)
      const mission = E.missionFor(r.request_date, log.day_type)
      const total = E.finishNeed(mission, log.rescue_carry_units + R.reservedLoad(db, helper, r.request_date))
      if (R.logUnits(log) >= total) continue
      const values = E.autoFill(mission.exercises, PERSONAS[helper].keys[mission.family], total)
      R.logWorkout(db, helper, { groupId: R.GAME, date: r.request_date, type: log.day_type, mode: 'REGULAR', values, markFinished: true, videoPosted: true })
    }
  }

  /** A sample friend's yes or no to an offer you made. */
  answerFor(requestId: string, accept: boolean) {
    return this.mutate((db) => {
      const r = db.rescues.find((x) => x.id === requestId)
      if (r) R.answerHelp(db, r.target_user_id, requestId, accept)
      this.carryToday(db)
    })
  }

  /** A sample friend offers to help with a request nobody has taken yet. */
  simulateHelper(requestId: string) {
    return this.mutate((db) => {
      const r = db.rescues.find((x) => x.id === requestId)
      if (!r || r.status !== 'OPEN' || r.savior_1_id) throw new BackendError('This request for help is closed')
      this.assertPlanDate(r.request_date)
      for (const id of SAVIOR_PREFERENCE) {
        const groupId = id !== r.target_user_id && R.sharedGroup(db, id, r.target_user_id)
        if (!groupId) continue
        try {
          R.offerHelp(db, id, r.target_user_id, r.request_date, groupId)
          return this.carryToday(db)
        } catch {
          // Resting, on the Special Event, out of the game or helped twice already: ask the next one.
        }
      }
      throw new BackendError('No friend is free to help that day')
    })
  }

  // ---- Backend interface ---------------------------------------------------

  load(): Promise<World> {
    const db = this.db
    const today = this.getToday()
    // The same rows Supabase's RLS would return.
    const rows = R.worldRows(db, DEMO_ME)
    return Promise.resolve({
      meId: DEMO_ME,
      ...rows,
      // Going back in time also takes back the news from after that day.
      notifications: rows.notifications
        .filter((n) => dayOf(n.created_at) <= today)
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
        .slice(0, NOTIFICATION_ROWS),
      pushKey: null,
      // To try the switches: nothing is ever sent.
      emails: { from: 'harder-everyday@example.com', to: 'you@example.com' },
      months: null,
    })
  }

  exportAll() {
    return Promise.resolve(structuredClone(this.db))
  }

  subscribe(onChange: () => void) {
    this.listeners.add(onChange)
    return () => void this.listeners.delete(onChange)
  }

  closeOverdueDays() {
    return this.mutate(R.catchUp)
  }

  askToSave(groupId: string, date: E.ISODate) {
    return this.mutate((db) => R.askToSave(db, groupId, DEMO_ME, date))
  }

  requestRescue(date: E.ISODate, groupId: string) {
    return this.mutate((db) => {
      this.assertPlanDate(date)
      const id = R.requestRescue(db, DEMO_ME, date, groupId)
      this.carryToday(db)
      return id
    })
  }

  offerHelp(targetUserId: string, date: E.ISODate, groupId: string) {
    return this.mutate((db) => {
      this.assertPlanDate(date)
      return R.offerHelp(db, DEMO_ME, targetUserId, date, groupId)
    })
  }

  answerHelp(requestId: string, accept: boolean) {
    return this.mutate((db) => {
      if (accept) this.assertPlanDate(db.rescues.find((r) => r.id === requestId)?.request_date ?? this.getToday())
      R.answerHelp(db, DEMO_ME, requestId, accept)
      this.carryToday(db)
    })
  }

  cancelRescue(requestId: string) {
    return this.mutate((db) => R.cancelRescue(db, DEMO_ME, requestId))
  }

  completeRescueSolo(requestId: string) {
    this.rescueDate(requestId)
    return this.mutate((db) => {
      const out = R.completeRescueSolo(db, DEMO_ME, requestId)
      const r = db.rescues.find((x) => x.id === requestId)
      if (r && r.target_user_id !== DEMO_ME) wrapUpHelp(db, r)
      return out
    })
  }

  rescueMissedDay(groupId: string, targetUserId: string, date: E.ISODate) {
    return this.mutate((db) => {
      const r = R.rescueMissedDay(db, DEMO_ME, groupId, targetUserId, date)
      wrapUpHelp(db, r)
      return r
    })
  }

  confirmThankYou(requestId: string, fb: boolean, ig: boolean) {
    return this.mutate((db) => R.confirmThankYou(db, DEMO_ME, requestId, fb, ig))
  }

  eliminateMember(groupId: string, userId: string) {
    return this.mutate((db) => R.eliminateMember(db, DEMO_ME, groupId, userId))
  }

  reinstateMember(groupId: string, userId: string) {
    return this.mutate((db) => R.reinstateMember(db, DEMO_ME, groupId, userId))
  }

  createGroup(name: string, emoji: string) {
    return this.mutate((db) => R.createGroup(db, DEMO_ME, name, emoji))
  }

  joinGroup(inviteCode: string) {
    return this.mutate((db) => R.joinGroupByCode(db, DEMO_ME, inviteCode))
  }

  leaveGroup(groupId: string) {
    return this.mutate((db) => R.leaveGroup(db, DEMO_ME, groupId))
  }

  renameGroup(groupId: string, name: string, emoji: string) {
    return this.mutate((db) => R.renameGroup(db, DEMO_ME, groupId, name, emoji))
  }

  regenerateInviteCode(groupId: string) {
    return this.mutate((db) => R.regenerateInviteCode(db, DEMO_ME, groupId))
  }

  removeGroupMember(groupId: string, userId: string) {
    return this.mutate((db) => R.removeGroupMember(db, DEMO_ME, groupId, userId))
  }

  // No server, so nothing to send phone notifications (pushKey is null).
  savePushSubscription() {
    return Promise.resolve()
  }

  removePushSubscription() {
    return Promise.resolve()
  }

  setEmailSections(sections: readonly BellSection[]) {
    return this.mutate((db) => {
      R.accountOf(db, DEMO_ME).email_sections = sections
    })
  }

  importGuestHistory() {
    return Promise.reject(new BackendError('Not available in Demo Mode'))
  }

  signOut() {
    signOutDemo()
    return Promise.resolve()
  }
}
