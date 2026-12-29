/**
 * Local Demo Mode backend: two complete offline groups — Barkada (You, Leo, Mark, Bea, Kiko)
 * and Gym Bros (You, Mark, Dave, Sam), each its own game. It lives in memory only: nothing is
 * saved or sent anywhere, so every refresh starts from the same data. It runs on its own clock, which
 * Preview Date moves. Friends are simulated deterministically so every day has believable history, and all
 * rules run through the same code paths as the Postgres RPCs (see demoRules.ts).
 */
import * as E from './harderEveryday'
import * as R from './demoRules'
import { isInvolved, newPlayer } from './selectors'
import { signOutDemo } from './supabase'
import {
  BackendError,
  BELL_SECTIONS,
  NOTIFICATION_ROWS,
  type ActionResult,
  type Account,
  type Backend,
  type BellSection,
  type Group,
  type GroupMember,
  type LogWorkoutInput,
  type ProfilePatch,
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

/** MISSED: the day closes unfinished, with no free skips left. CLEARED / SAVED: and the day after, they clear it themselves or Mark saves it. IDLE: they just don't show up. */
type Twist = 'MISSED' | 'CLEARED' | 'SAVED' | 'IDLE'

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
  // Last chance with both rescues of the month used: at the cutoff a scheduled rest day has to pay for it.
  sam: {
    rested: ['2027-01-06', '2027-01-12', '2027-01-17', '2027-01-23', '2027-01-28', '2027-02-01', '2027-02-02', '2027-02-03', '2027-02-04'],
    days: { '-5': 'SAVED', '-3': 'SAVED', '-1': 'MISSED' },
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
function seedGroups(): Pick<R.DemoDB, 'groups' | 'groupMembers' | 'players'> {
  const samples = [
    { id: 'barkada', name: 'Barkada', emoji: '🌴', code: 'BARKADA2', members: [DEMO_ME, 'leo', 'mark', 'bea', 'kiko'] },
    { id: 'gym-bros', name: 'Gym Bros', emoji: '🏋️', code: 'GYMBUDS7', members: ['mark', DEMO_ME, 'dave', 'sam'] },
  ]
  // The first member owns the group; the rest joined one minute apart.
  const at = (day: number, minute: number) => new Date(Date.UTC(2026, 11, day, 0, minute)).toISOString()
  const groups: Group[] = samples.map((g, i) => ({
    id: g.id,
    name: g.name,
    emoji: g.emoji,
    invite_code: g.code,
    created_by: g.members[0],
    created_at: at(i + 1, 0),
    personal_of: null,
  }))
  groups.push({ id: 'just-me', name: 'Just me', emoji: '🙂', invite_code: 'me-', created_by: DEMO_ME, created_at: at(1, 0), personal_of: DEMO_ME })
  const groupMembers: GroupMember[] = samples.flatMap((g, i) =>
    g.members.map((user_id, k) => ({ group_id: g.id, user_id, role: k === 0 ? ('owner' as const) : ('member' as const), joined_at: at(i + 1, k) })),
  )
  groupMembers.push({ group_id: 'just-me', user_id: DEMO_ME, role: 'owner', joined_at: at(1, 0) })
  return { groups, groupMembers, players: groupMembers.map((m) => newPlayer(m.group_id, m.user_id, m.joined_at)) }
}

function addFriendComment(db: R.DemoDB, groupId: string, id: string, date: E.ISODate) {
  const text = FRIEND_COMMENTS[id]?.[offsetOf(db, date)]
  if (text) R.setDayComment(db, groupId, id, date, text)
}

/** Each sample friend in each of their groups. */
const friendGames = (db: R.DemoDB) => db.groupMembers.filter((m) => m.user_id in PERSONAS)

/** The games you are playing: your groups, or "Just me" without any. */
const myGames = (db: R.DemoDB) => db.groupMembers.filter((m) => m.user_id === DEMO_ME && R.inPlay(db, m.group_id, DEMO_ME)).map((m) => m.group_id)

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
    ...seedGroups(),
    wallets: [],
    logs: [],
    rescues: [],
    transactions: [],
    notifications: [],
    openedOn,
    simulatedThrough: null,
    now: E.LAUNCH_INSTANT_MS,
    nextTxId: 1,
    nextNotificationId: 1,
  }
  for (const m of friendGames(db)) {
    for (const date of (FRIEND_PLANS[m.user_id] ?? []).map((n) => E.addDays(openedOn, n))) {
      if (E.isInChallenge(date)) R.setSkipPlanned(db, m.group_id, m.user_id, date, true)
    }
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
function drain(db: R.DemoDB, groupId: string, id: string, date: E.ISODate) {
  const p = R.playerOf(db, groupId, id)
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
  for (const bucket of ['EXPIRING', 'BANKED'] as const) R.addTx(db, groupId, id, date, bucket, -used[bucket], 'DEMO_DRAIN')
}

function personaWorkout(db: R.DemoDB, groupId: string, id: string, date: E.ISODate, videoPosted = true, mode: E.DayMode = 'REGULAR') {
  const type = R.dayTypeOf(db, groupId, id, date)
  const mission = E.missionFor(date, type, mode)
  const existing = R.findLog(db, groupId, id, date)
  const carry = mode === 'REGULAR' ? (existing?.rescue_carry_units ?? 0) + R.reservedLoad(db, groupId, id, date) : 0
  const total = E.finishNeed(mission, carry)
  // A persona's usual mix, limited to what the mission counts (Special Event: push-ups only).
  const usual = (PERSONAS[id]?.keys[mission.family] ?? []).filter((k) => mission.exercises.some((d) => d.key === k))
  const values = E.autoFill(mission.exercises, usual.length ? usual : [mission.exercises[0].key], total)
  R.logWorkout(db, id, { groupId, date, type, mode, values, markFinished: true, videoPosted })
}

function restDay(db: R.DemoDB, groupId: string, id: string, date: E.ISODate) {
  R.takeRest(db, groupId, id, date)
  R.setVideoPosted(db, groupId, id, date, true)
}

/** Take a scheduled rest day, or drop it when they can't afford it (or are helping a friend). */
function takePlannedRest(db: R.DemoDB, groupId: string, id: string, date: E.ISODate): boolean {
  if (!R.isHelping(db, groupId, id, date) && E.canAffordSkip(date, R.walletState(db, groupId, id, date))) {
    restDay(db, groupId, id, date)
    return true
  }
  R.setSkipPlanned(db, groupId, id, date, false)
  return false
}

/** Help they said yes to (or asked for) that day, still to be done. */
const agreedHelp = (db: R.DemoDB, groupId: string, id: string, date: E.ISODate) =>
  db.rescues.find((r) => r.group_id === groupId && r.target_user_id === id && r.request_date === date && r.status === 'OPEN' && r.accepted_at)

/** As many helpers as it takes: one, or two for a co-op. */
const hasHelpers = (r: RescueRequest | undefined) => !!r?.savior_1_id && (r.mode === 'SOLO' || !!r.savior_2_id)

/** Has someone's story put Mark on duty that day? Saving a friend's missed day takes finishing your own workout first. */
const markSaves = (db: R.DemoDB, date: E.ISODate) => Object.keys(STORIES).filter((id) => twistOn(db, id, E.addDays(date, -1)) === 'SAVED')

function simulateFriendPast(db: R.DemoDB, groupId: string, id: string, date: E.ISODate) {
  const persona = PERSONAS[id]
  const p = R.playerOf(db, groupId, id)
  if (E.isOut(p.status)) return
  const log = R.findLog(db, groupId, id, date)
  if (log && log.status !== 'PENDING') return
  const twist = twistOn(db, id, date)
  if (twist) return twist === 'IDLE' ? undefined : drain(db, groupId, id, date)
  if (log?.skip_planned && takePlannedRest(db, groupId, id, date)) return
  const info = E.getDayInfo(date)
  const busySaving = R.isHelping(db, groupId, id, date) || (id === 'mark' && markSaves(db, date).length > 0)
  // Until the demo opens, their stories say when they rested.
  const story = date < db.openedOn ? STORIES[id] : undefined
  if (story?.rested.includes(date) && E.canAffordSkip(date, R.walletState(db, groupId, id, date))) return restDay(db, groupId, id, date)
  const canRest = !busySaving && !story && R.freeSkips(db, p, date) >= info.skipCost
  if (info.isSpecialEvent && !busySaving) {
    if (persona.special === 'SPECIAL') return personaWorkout(db, groupId, id, date, true, 'SPECIAL_EVENT')
    if (persona.special === 'SKIP' && canRest) return restDay(db, groupId, id, date)
  }
  if (canRest && rand(id, date, 'skip') < persona.skipRate) return restDay(db, groupId, id, date)
  const forgot = !!persona.forgetful && rand(id, date, 'video') < 0.1
  personaWorkout(db, groupId, id, date, !forgot)
}

/** The day after a missed one, once everybody has worked out: they clear it with a note, or Mark saves it. */
function sortOutYesterday(db: R.DemoDB, date: E.ISODate) {
  const missed = E.addDays(date, -1)
  for (const { group_id, user_id } of friendGames(db)) {
    const twist = twistOn(db, user_id, missed)
    if (twist === 'CLEARED') R.selfClearGraceDay(db, group_id, user_id, missed, 'Did it after midnight, too tired to log it', false)
    if (twist === 'SAVED') wrapUpHelp(db, R.rescueMissedDay(db, 'mark', group_id, user_id, missed, 'SOLO'))
  }
}

/** Today's live picture: most are done (or on the Special Event), and whoever tends to be late isn't yet. */
function simulateFriendToday(db: R.DemoDB, groupId: string, id: string, today: E.ISODate) {
  const persona = PERSONAS[id]
  if (E.isOut(R.playerOf(db, groupId, id).status)) return
  const log = R.findLog(db, groupId, id, today)
  if (log && log.status !== 'PENDING') return
  if (agreedHelp(db, groupId, id, today)) return
  if (log?.skip_planned && takePlannedRest(db, groupId, id, today)) return
  if (R.isHelping(db, groupId, id, today)) return personaWorkout(db, groupId, id, today)
  if (E.isSpecialEventDay(today) && persona.special === 'SPECIAL') return personaWorkout(db, groupId, id, today, true, 'SPECIAL_EVENT')
  if (!persona.late) personaWorkout(db, groupId, id, today)
}

/** What a friend who was helped does next: sends the video and thanks the helpers. */
function wrapUpHelp(db: R.DemoDB, r: RescueRequest) {
  R.setVideoPosted(db, r.group_id, r.target_user_id, r.request_date, true)
  R.confirmThankYou(db, r.target_user_id, r.id, true, true)
}

/** Agreed help gets done, once everyone's workouts are in. On the day itself (`live`) your own part is up to you. */
function finishHelp(db: R.DemoDB, date: E.ISODate, live: boolean) {
  for (const r of db.rescues) {
    if (r.request_date !== date || r.status !== 'OPEN' || !r.accepted_at || !r.savior_1_id || !hasHelpers(r)) continue
    const first = r.savior_1_id
    const mine = first === DEMO_ME || r.savior_2_id === DEMO_ME
    if (live && mine) continue
    safe(() => {
      if (r.mode === 'SOLO') R.completeRescueSolo(db, first, r.id)
      else R.completeRescueCoop(db, first, r.id)
      if (r.target_user_id !== DEMO_ME) {
        wrapUpHelp(db, r)
        if (r.mode === 'COOP') R.awardCoopSkip(db, r.target_user_id, r.id, mine ? DEMO_ME : first, false)
      } else if (!live) R.setVideoPosted(db, r.group_id, DEMO_ME, date, true)
    })
  }
}

/**
 * Days you jump over with Preview Date play out the way you planned them, so you stay in the game:
 * a scheduled rest is taken (when you can afford it), a saved plan is finished as planned (topped up
 * to a Regular 1× with the same exercises if it was short), and an untouched day is auto-cleared
 * (Regular, 1×, as strength or cardio: whichever the day is). Load you promised to a friend that day comes on top. Each one counts its GC video as posted.
 */
function autopilotMe(db: R.DemoDB, groupId: string, date: E.ISODate) {
  if (E.isOut(R.playerOf(db, groupId, DEMO_ME).status)) return
  const log = R.findLog(db, groupId, DEMO_ME, date)
  if (log && log.status !== 'PENDING') return
  if (log?.skip_planned && takePlannedRest(db, groupId, DEMO_ME, date)) return
  const type = R.dayTypeOf(db, groupId, DEMO_ME, date)
  const carry = (log?.rescue_carry_units ?? 0) + R.reservedLoad(db, groupId, DEMO_ME, date)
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
      const ready = (groupId: string, id: string) => !waiting || !hasHelpers(agreedHelp(db, groupId, id, date))
      for (const m of friendGames(db)) if (ready(m.group_id, m.user_id)) safe(() => simulateFriendPast(db, m.group_id, m.user_id, date))
      if (autopilot) for (const g of myGames(db)) if (ready(g, DEMO_ME)) safe(() => autopilotMe(db, g, date))
    }
    play(true)
    finishHelp(db, date, !autopilot)
    play(false)
    safe(() => sortOutYesterday(db, date))
    for (const m of friendGames(db)) addFriendComment(db, m.group_id, m.user_id, date)
    db.simulatedThrough = date
    db.now = morningAfter(date)
    R.catchUp(db)
  }
  db.now = to
  R.catchUp(db)
  if (!E.isInChallenge(today)) return
  for (const m of friendGames(db)) {
    safe(() => simulateFriendToday(db, m.group_id, m.user_id, today))
    addFriendComment(db, m.group_id, m.user_id, today)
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
  if (E.isInChallenge(day)) safe(() => R.offerHelp(db, 'mark', DEMO_ME, day, 'barkada', 'SOLO'))
  return db
}

export class DemoBackend implements Backend {
  readonly mode = 'demo' as const
  private db: R.DemoDB
  /** How far the demo's clock is from the real one. */
  private shift: number
  private listeners = new Set<() => void>()

  constructor(today: E.ISODate = DEMO_START_DATE) {
    const now = sameTimeOn(today, Date.now())
    this.shift = now - Date.now()
    this.db = start(now)
  }

  private emit() {
    this.listeners.forEach((fn) => fn())
  }

  /** Copy-on-write: a failing rule leaves the state untouched. Days that are over by now close first, as on the server. */
  private mutate<T>(fn: (db: R.DemoDB) => T): Promise<T> {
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

  private assertToday(date: E.ISODate) {
    const today = this.getToday()
    if (!E.isInChallenge(today)) throw new BackendError('The challenge starts Jan 1, 2027 — use Preview Date to test now')
    if (date !== today) throw new BackendError(`You can only log today (${E.formatShortDate(today)})`)
  }

  private assertOpen(date: E.ISODate) {
    if (!E.isOpenDay(date, this.now())) this.assertToday(date)
  }

  private assertPlanDate(date: E.ISODate) {
    if (!E.isInChallenge(date) || date < this.getToday()) throw new BackendError('Pick today or a later challenge day')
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

  getToday() {
    return E.getEffectiveToday(this.now())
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

  /** Empty my own free skips in one group, to try running out of them. */
  drainMySkips(groupId: string) {
    return this.mutate((db) => {
      this.assertToday(this.getToday())
      drain(db, groupId, DEMO_ME, this.getToday())
    })
  }

  /** Have a sample friend ask for help: today's workout or rest is undone (skips given back) and they ask in that group. */
  askForHelp(groupId: string, userId: string) {
    return this.mutate((db) => {
      const today = this.getToday()
      this.assertToday(today)
      const { display_name: name } = R.accountOf(db, userId)
      const log = R.findLog(db, groupId, userId, today)
      if (log?.status === 'SAVED') throw new BackendError(`${name} was already helped today — pick someone else`)
      if ((log?.rescue_carry_units ?? 0) > 0 || R.isHelping(db, groupId, userId, today)) {
        throw new BackendError(`${name} is helping a friend today — pick someone else`)
      }
      if (log && log.status !== 'PENDING') {
        const undone = db.transactions.filter(
          (t) => t.group_id === groupId && t.user_id === userId && t.log_date === today && /^(SKIP_|SPECIAL_EVENT)/.test(t.reason),
        )
        const wallet = db.wallets.find((x) => x.group_id === groupId && x.user_id === userId && x.year_month === E.yearMonthOf(today))
        for (const t of undone) {
          if (t.bucket === 'BANKED') R.playerOf(db, groupId, userId).banked_skips -= t.delta
          else if (wallet) wallet.expiring_skips_left -= t.delta
        }
        db.transactions = db.transactions.filter((t) => !undone.includes(t))
        db.logs = db.logs.filter((l) => l !== log)
      }
      R.requestRescue(db, userId, today, groupId)
    })
  }

  /** Sample friends save the day I missed yesterday: one of them, or two as a co-op. */
  saveMe(groupId: string, mode: E.RescueMode) {
    return this.mutate((db) => this.lateHelpers(db, groupId, DEMO_ME, mode))
  }

  /** Sample friends do (what is left of) somebody's missed day, today's own workout first. */
  private lateHelpers(db: R.DemoDB, groupId: string, targetId: string, mode: E.RescueMode) {
    const today = this.getToday()
    let refusal: unknown = new BackendError('No friends left in this group to help')
    for (const id of SAVIOR_PREFERENCE) {
      if (id === targetId || !R.inGroup(db, groupId, id) || E.isOut(R.playerOf(db, groupId, id).status)) continue
      try {
        if (E.isInChallenge(today) && !E.isSettledStatus(R.findLog(db, groupId, id, today)?.status)) personaWorkout(db, groupId, id, today)
        if (R.rescueMissedDay(db, id, groupId, targetId, E.addDays(today, -1), mode).status === 'COMPLETED') return
      } catch (err) {
        refusal = err // Resting today, for one: ask the next one.
      }
    }
    throw refusal
  }

  /** Sample friends who are helping someone today log the load for it (Regular track), once it's agreed. */
  private carryToday(db: R.DemoDB) {
    for (const r of db.rescues) {
      if (!E.isOpenDay(r.request_date, this.now()) || r.status !== 'OPEN' || !r.accepted_at) continue
      for (const sid of [r.savior_1_id, r.savior_2_id]) {
        if (!sid || sid === DEMO_ME) continue
        const log = R.getOrCreateLog(db, r.group_id, sid, r.request_date)
        const mission = E.missionFor(r.request_date, log.day_type)
        const total = E.finishNeed(mission, log.rescue_carry_units + R.reservedLoad(db, r.group_id, sid, r.request_date))
        if (R.logUnits(log) >= total) continue
        const values = E.autoFill(mission.exercises, PERSONAS[sid].keys[mission.family], total)
        R.logWorkout(db, sid, { groupId: r.group_id, date: r.request_date, type: log.day_type, mode: 'REGULAR', values, markFinished: true, videoPosted: true })
      }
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

  /** Simulated friends take the empty savior slot(s). */
  simulateSaviors(requestId: string, mode: E.RescueMode) {
    return this.mutate((db) => {
      const r = db.rescues.find((x) => x.id === requestId)
      if (!r || r.status !== 'OPEN') throw new BackendError('This request for help is closed')
      if (r.late) return this.lateHelpers(db, r.group_id, r.target_user_id, 'COOP')
      this.assertPlanDate(r.request_date)
      const join = (as: E.RescueMode) => {
        for (const id of SAVIOR_PREFERENCE) {
          if (isInvolved(r, id) || !R.inGroup(db, r.group_id, id)) continue
          try {
            return void R.offerHelp(db, id, r.target_user_id, r.request_date, r.group_id, as)
          } catch {
            // Resting, on the Special Event, or out of the game: ask the next one.
          }
        }
        throw new BackendError('No free friends left in this group to help that day')
      }
      if (!r.savior_1_id) join(mode)
      if ((mode === 'COOP' || r.mode === 'COOP') && !r.savior_2_id) join('COOP')
      this.carryToday(db)
    })
  }

  // ---- Backend interface ---------------------------------------------------

  load(): Promise<World> {
    const db = this.db
    const today = this.getToday()
    // The same rows Supabase's RLS would return: my groups, who is in them, and what happened there.
    const mine = (x: { group_id: string }) => R.inGroup(db, x.group_id, DEMO_ME)
    return Promise.resolve({
      meId: DEMO_ME,
      groups: db.groups.filter((g) => R.inGroup(db, g.id, DEMO_ME)),
      groupMembers: db.groupMembers.filter(mine),
      players: db.players.filter(mine),
      accounts: db.accounts.filter((p) => R.sharesGroup(db, DEMO_ME, p.id)),
      wallets: db.wallets.filter(mine),
      logs: db.logs.filter(mine),
      rescues: db.rescues.filter(mine),
      transactions: db.transactions.filter((t) => t.user_id === DEMO_ME && mine(t)),
      // Going back in time also takes back the news from after that day.
      notifications: db.notifications
        .filter((n) => n.user_id === DEMO_ME && mine(n) && dayOf(n.created_at) <= today)
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
        .slice(0, NOTIFICATION_ROWS),
      videos: R.videoStats(db, today).filter(mine),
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

  logWorkout(input: LogWorkoutInput): Promise<ActionResult> {
    return this.mutate((db) => {
      this.assertPlanDate(input.date)
      if (input.date > this.getToday() && !E.isOpenDay(input.date, this.now()) && (input.markFinished || input.videoPosted !== undefined)) {
        throw new BackendError('Future days can only have workout progress planned')
      }
      return R.logWorkout(db, DEMO_ME, input)
    })
  }

  copyWorkout(date: E.ISODate, fromGroupId: string, toGroupId: string) {
    return this.mutate((db) => {
      this.assertOpen(date)
      if (!R.copyWorkout(db, DEMO_ME, date, fromGroupId, toGroupId)) {
        throw new BackendError("That workout can't be counted here — log it instead")
      }
    })
  }

  spendSkip(groupId: string, date: E.ISODate) {
    return this.mutate((db) => {
      this.assertToday(date)
      return R.takeRest(db, groupId, DEMO_ME, date)
    })
  }

  setSkipPlanned(groupId: string, date: E.ISODate, planned: boolean) {
    return this.mutate((db) => {
      this.assertPlanDate(date)
      R.setSkipPlanned(db, groupId, DEMO_ME, date, planned)
    })
  }

  setDayType(groupId: string, date: E.ISODate, type: E.DayType) {
    return this.mutate((db) => {
      this.assertPlanDate(date)
      R.setDayType(db, groupId, DEMO_ME, date, type)
    })
  }

  setDayPlan(plan: E.DayPlan) {
    return this.mutate((db) => R.setDayPlan(db, DEMO_ME, plan))
  }

  setVideoPosted(groupId: string, date: E.ISODate, posted: boolean) {
    return this.mutate((db) => R.setVideoPosted(db, groupId, DEMO_ME, date, posted))
  }

  selfClearGraceDay(groupId: string, date: E.ISODate, note: string, proofPosted: boolean) {
    return this.mutate((db) => R.selfClearGraceDay(db, groupId, DEMO_ME, date, note, proofPosted))
  }

  keepAutoSkip(groupId: string, date: E.ISODate) {
    return this.mutate((db) => R.keepAutoSkip(db, groupId, DEMO_ME, date))
  }

  payMissedDay(groupId: string, date: E.ISODate, cancel: readonly E.ISODate[]) {
    return this.mutate((db) => R.payMissedDay(db, groupId, DEMO_ME, date, cancel))
  }

  askToSave(groupId: string, date: E.ISODate) {
    return this.mutate((db) => R.askToSave(db, groupId, DEMO_ME, date))
  }

  setDayComment(groupId: string, date: E.ISODate, text: string) {
    return this.mutate((db) => R.setDayComment(db, groupId, DEMO_ME, date, text))
  }

  requestRescue(date: E.ISODate, groupId: string) {
    return this.mutate((db) => {
      this.assertPlanDate(date)
      const id = R.requestRescue(db, DEMO_ME, date, groupId)
      this.carryToday(db)
      return id
    })
  }

  offerHelp(targetUserId: string, date: E.ISODate, groupId: string, mode: E.RescueMode) {
    return this.mutate((db) => {
      this.assertPlanDate(date)
      return R.offerHelp(db, DEMO_ME, targetUserId, date, groupId, mode)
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

  private afterRescue(db: R.DemoDB, requestId: string) {
    const r = db.rescues.find((x) => x.id === requestId)
    if (r && r.target_user_id !== DEMO_ME) wrapUpHelp(db, r)
  }

  completeRescueSolo(requestId: string) {
    this.rescueDate(requestId)
    return this.mutate((db) => {
      const out = R.completeRescueSolo(db, DEMO_ME, requestId)
      this.afterRescue(db, requestId)
      return out
    })
  }

  completeRescueCoop(requestId: string) {
    this.rescueDate(requestId)
    return this.mutate((db) => {
      const out = R.completeRescueCoop(db, DEMO_ME, requestId)
      this.afterRescue(db, requestId)
      return out
    })
  }

  rescueMissedDay(groupId: string, targetUserId: string, date: E.ISODate, mode: E.RescueMode) {
    return this.mutate((db) => {
      const r = R.rescueMissedDay(db, DEMO_ME, groupId, targetUserId, date, mode)
      if (r.status === 'COMPLETED') wrapUpHelp(db, r)
      return r
    })
  }

  awardCoopSkip(requestId: string, recipientId: string) {
    return this.mutate((db) => {
      const r = db.rescues.find((x) => x.id === requestId)
      R.awardCoopSkip(db, DEMO_ME, requestId, recipientId, !!r && r.target_user_id !== DEMO_ME)
    })
  }

  confirmThankYou(requestId: string, fb: boolean, ig: boolean) {
    return this.mutate((db) => R.confirmThankYou(db, DEMO_ME, requestId, fb, ig))
  }

  markNotificationsRead(upToId: number) {
    return this.mutate((db) => R.markNotificationsRead(db, DEMO_ME, upToId))
  }

  updateProfile(patch: ProfilePatch) {
    return this.mutate((db) => {
      const me = R.accountOf(db, DEMO_ME)
      if (patch.display_name !== undefined) {
        const name = patch.display_name.trim().slice(0, 40)
        if (!name) throw new BackendError('Name cannot be empty')
        me.display_name = name
      }
      if (patch.avatar_emoji) me.avatar_emoji = patch.avatar_emoji
      if (patch.avatar_color) me.avatar_color = patch.avatar_color
    })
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

  signOut() {
    signOutDemo()
    return Promise.resolve()
  }
}
