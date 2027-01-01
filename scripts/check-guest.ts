/// <reference lib="dom" />

/** npm run test:guest — isolated browser storage and a fixed Manila clock, with no Supabase client. */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { GuestBackend } from '../src/lib/guestBackend.ts'
import { executeGuestImport, guestFingerprint, hasGuestProgress, planGuestImport } from '../src/lib/guestImport.ts'
import { groupDays, isOutIn, myGroups, newLog, newPlayer, personIn, personalSpace, scopeToGroup, scopeToMates, winnersOf } from '../src/lib/selectors.ts'
import { BackendError, OfflineError, type Backend, type GuestHistoryEntry, type LogWorkoutInput, type World } from '../src/lib/types.ts'

const today = '2027-04-10'
const tomorrow = '2027-04-11'
let now: number
const stored = new Map<string, string>()
let writes: number
let full: boolean

beforeEach(() => {
  now = Date.parse(today + 'T10:00:00+08:00')
  stored.clear()
  writes = 0
  full = false
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem(key: string, value: string) {
        if (full) throw new Error('Quota exceeded')
        writes++
        stored.set(key, value)
      },
      removeItem(key: string) {
        stored.delete(key)
      },
    },
  })
})

function open(): GuestBackend {
  const backend = new GuestBackend()
  backend.now = () => now
  return backend
}

async function workout(backend: GuestBackend): Promise<LogWorkoutInput> {
  const world = await backend.load()
  return {
    groupId: personalSpace(world)!.id,
    date: today,
    type: 'STRENGTH',
    mode: 'REGULAR',
    values: { pushups: 5, pullups: 0, squats: 0, distanceTenths: 0, plankSeconds: 0, jumps: 0 },
    markFinished: false,
  }
}

test('a clean solo game starts today and requires an account for shared features', async () => {
  const guest: Backend = open()
  await guest.closeOverdueDays()
  const world = await guest.load([], today)
  assert.equal(world.guestTemporary, false)
  assert.deepEqual(myGroups(world), [])
  const solo = scopeToGroup(world, personalSpace(world)!.id)
  assert.equal(solo.profiles.length, 1)
  assert.equal(solo.profiles[0].settled_through, '2027-04-09')
  assert.equal(solo.logs.length, 0)
  assert.equal(world.emails, null)
  assert.equal(world.pushKey, null)
  await assert.rejects(guest.createGroup('Friends', '🐶'), /Sign in/)
  await assert.rejects(guest.joinGroup('ABCD2345'), /Sign in/)
  await assert.rejects(guest.requestRescue(today, solo.groupId), /Sign in/)
  assert.equal(writes, 1)
})

test('drafts, completed workouts, comments and profile changes survive refresh and other tabs', async () => {
  const tab = open()
  const other = open()
  const input = await workout(tab)
  await other.load()
  await tab.logWorkout(input)
  assert.equal((await open().load()).logs[0].pushups, 5)
  await other.setDayComment(input.groupId, today, 'Personal best')
  await tab.updateProfile({ display_name: 'Runner' })
  await tab.setDayPlan('ALTERNATE')
  await assert.rejects(tab.logWorkout({ ...input, markFinished: true }), /Not enough/)
  assert.equal((await open().load()).logs[0].status, 'PENDING')
  const finished = { ...input, values: { ...input.values, pushups: 100 }, markFinished: true }
  await tab.logWorkout(finished)
  const saved = await open().load()
  assert.equal(saved.logs[0].status, 'CLEARED')
  assert.equal(saved.logs[0].comment, 'Personal best')
  assert.equal(saved.accounts[0].display_name, 'Runner')
  assert.equal(saved.accounts[0].day_plan, 'ALTERNATE')
  assert.equal((await other.exportAll()).logs[0].pushups, 100)
  await assert.rejects(tab.logWorkout({ ...finished, date: tomorrow }), /Future days/)
  await tab.setDayType(input.groupId, tomorrow, 'CARDIO_CORE')
  await tab.setSkipPlanned(input.groupId, tomorrow, true)
  const planned = (await open().load()).logs[1]
  assert.equal(planned.skip_planned, true)
  assert.equal(planned.day_type, 'CARDIO_CORE')
})

test('a save from before each group had its own in or out still opens', async () => {
  const input = await workout(open())
  await open().logWorkout(input)
  const [key, raw] = [...stored.entries()][0]
  const old = JSON.parse(raw)
  delete old.standings
  delete old.players[0].counts_from
  stored.set(key, JSON.stringify(old))
  const world = await open().load()
  assert.equal(world.guestTemporary, false)
  assert.equal(world.logs[0].pushups, 5)
  assert.equal(world.players[0].counts_from, today)
})

test('days from before joining can be logged at any time, and earn and cost no skips', async () => {
  const tab = open()
  const input = await workout(tab)
  const skips = async () => {
    const w = await tab.load()
    return [w.players[0].banked_skips, w.wallets.map((x) => x.expiring_skips_left), w.transactions.length]
  }
  const logOn = async (date: string) => (await tab.load()).logs.find((l) => l.log_date === date)
  const before = await skips()
  const old = { ...input, date: '2027-01-31' }
  await tab.setDayType(input.groupId, old.date, 'CARDIO_CORE')
  assert.equal((await logOn(old.date))?.day_type, 'CARDIO_CORE')
  await tab.logWorkout(old)
  assert.equal((await logOn(old.date))?.status, 'PENDING')
  await assert.rejects(tab.logWorkout({ ...old, markFinished: true }), /Not enough/)
  await tab.logWorkout({ ...old, values: { ...old.values, pushups: 31 }, markFinished: true })
  assert.equal((await logOn(old.date))?.status, 'CLEARED')
  // It can be undone for free, and done again.
  await tab.undoWorkout(input.groupId, old.date)
  assert.equal((await logOn(old.date))?.status, 'PENDING')
  await tab.logWorkout({ ...old, values: { ...old.values, pushups: 31 }, markFinished: true })
  // A whole month of them is no perfect one, and there is no rest on them.
  for (let d = 1; d <= 30; d++) {
    await tab.logWorkout({ ...old, date: `2027-01-${String(d).padStart(2, '0')}`, values: { ...old.values, pushups: 31 }, markFinished: true })
  }
  await assert.rejects(tab.setSkipPlanned(input.groupId, '2027-02-01', true), /Pick today/)
  await assert.rejects(tab.logWorkout({ ...old, date: '2026-12-31' }))
  assert.deepEqual(await skips(), before)
  // Weeks later as well, but not for a day they were there for. Nor is the Special Event still on.
  now = Date.parse('2027-06-01T10:00:00+08:00')
  await tab.closeOverdueDays()
  await tab.logWorkout({ ...old, date: '2027-04-09', values: { ...old.values, pushups: 39 }, markFinished: true })
  assert.equal((await logOn('2027-04-09'))?.status, 'CLEARED')
  await assert.rejects(tab.logWorkout({ ...old, date: today, values: { ...old.values, pushups: 100 }, markFinished: true }), /Pick today/)
  const world = await tab.load()
  assert.equal(world.logs.filter((l) => l.status === 'CLEARED').length, 32)
})

test('the Special Event of a day from before joining is over', async () => {
  now = Date.parse('2027-05-02T10:00:00+08:00')
  const tab = open()
  const input = { ...(await workout(tab)), markFinished: true, values: { pushups: 100, pullups: 0, squats: 0, distanceTenths: 0, plankSeconds: 0, jumps: 0 } }
  await assert.rejects(tab.logWorkout({ ...input, mode: 'SPECIAL_EVENT' }), /before you joined/)
  await tab.logWorkout(input)
  const world = await tab.load()
  assert.equal(world.logs.find((l) => l.log_date === today)?.status, 'CLEARED')
  assert.equal(world.players[0].banked_skips, 0)
})

test('midnight opens tomorrow and the 4 AM cutoff closes today only once', async () => {
  const tab = open()
  const input = await workout(tab)
  now = Date.parse(tomorrow + 'T03:59:59+08:00')
  await tab.logWorkout({ ...input, date: tomorrow, markFinished: true, values: { ...input.values, pushups: 100 } })
  assert.equal((await tab.load()).logs.length, 1)
  now += 1000
  const rolled = await open().load()
  assert.equal(rolled.logs.find((l) => l.log_date === today)?.resolved_via, 'auto_skip')
  assert.equal(rolled.notifications.length, 1)
  const before = writes
  await tab.closeOverdueDays()
  await tab.load()
  assert.equal(writes, before)
  await assert.rejects(tab.logWorkout(input), /today or a later/)
  await tab.selfClearGraceDay(input.groupId, today, 'Forgot to tap finish')
  assert.equal((await open().load()).logs.find((l) => l.log_date === today)?.status, 'CLEARED')
})

test('blocked, full or corrupt storage keeps a usable tab without overwriting the last save', async () => {
  const guest = open()
  const input = await workout(guest)
  const [key, previous] = [...stored.entries()][0]
  full = true
  await guest.logWorkout(input)
  assert.equal((await guest.load()).guestTemporary, true)
  assert.equal((await guest.exportAll()).logs[0].pushups, 5)
  assert.equal(stored.get(key), previous)
  full = false
  for (const invalid of ['{', '{}', '{"players":[null]}']) {
    stored.set(key, invalid)
    const tab = open()
    await tab.logWorkout(input)
    assert.equal((await tab.load()).guestTemporary, true)
    assert.equal(stored.get(key), invalid)
  }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('Blocked') } })
  const blocked = open()
  await blocked.logWorkout(input)
  assert.equal((await blocked.load()).guestTemporary, true)
  assert.equal((await blocked.load()).logs[0].pushups, 5)
})

function emptyAccountWorld(groupId = 'acct-solo', personal = true, date = today): World {
  const at = `${date}T00:00:00+08:00`
  const meId = 'acct-1'
  return {
    meId,
    groups: [
      { id: 'acct-solo', name: 'Just me', emoji: '🙂', invite_code: 'me-acct-1', created_by: meId, created_at: at, personal_of: meId },
      ...(personal
        ? []
        : [{ id: groupId, name: 'Barkada', emoji: '🌴', invite_code: 'BARKADA2', created_by: meId, created_at: at, personal_of: null }]),
    ],
    groupMembers: [
      { group_id: 'acct-solo', user_id: meId, role: 'owner', joined_at: at },
      ...(personal ? [] : [{ group_id: groupId, user_id: meId, role: 'owner' as const, joined_at: at }]),
    ],
    players: [
      newPlayer('acct-solo', meId, at),
      ...(personal ? [] : [newPlayer(groupId, meId, at)]),
    ],
    accounts: [
      { id: meId, display_name: 'Leo', avatar_emoji: '🦁', avatar_color: '#FFE27A', role: 'member', day_plan: 'STRENGTH', email_sections: ['TODO', 'SOON', 'NEWS'], created_at: at },
    ],
    wallets: [{ group_id: groupId, user_id: meId, year_month: date.slice(0, 7), expiring_skips_left: 4, banked_granted: true, grace_used: false, rescues_received: 0, rescues_given: 0, created_at: at }],
    logs: [],
    rescues: [],
    transactions: [],
    notifications: [],
    videos: [],
    results: null,
    pushKey: null,
    emails: null,
    months: null,
  }
}

test('the winners of a group go by what was done there, not by "Just me"', () => {
  const world = emptyAccountWorld('barkada', false)
  const year = { workouts: 1, rests: 0, saved: 0, missed: 0 }
  world.results = [
    { group_id: 'acct-solo', user_id: 'acct-1', points: 1, ...year },
    { group_id: 'barkada', user_id: 'acct-1', points: 365, ...year },
  ]
  const list = winnersOf(scopeToGroup(world, 'barkada'), world.results)
  assert.deepEqual(list.winners.map((p) => [p.place, p.points]), [[1, 365]])
  world.players = world.players.map((p) => ({ ...p, status: 'ELIMINATED' as const }))
  const out = winnersOf(scopeToGroup({ ...world }, 'barkada'), world.results)
  assert.deepEqual([out.winners.length, out.out.map((p) => p.points)], [0, [365]])
})

test('saved in one group and out of the other: each group shows its own, and the game goes on', () => {
  const world = emptyAccountWorld('barkada', false)
  const at = `${today}T00:00:00+08:00`
  world.groups.push({ id: 'gym', name: 'Gym Bros', emoji: '💪', invite_code: 'GYMBUDS7', created_by: 'acct-1', created_at: at, personal_of: null })
  world.groupMembers.push({ group_id: 'gym', user_id: 'acct-1', role: 'owner', joined_at: at })
  world.players.push({ ...newPlayer('gym', 'acct-1', at), status: 'ELIMINATED' })
  world.logs.push(
    { ...newLog('barkada', 'acct-1', today, 'STRENGTH'), status: 'SAVED' },
    { ...newLog('gym', 'acct-1', today, 'STRENGTH'), status: 'MISSED' },
  )
  const s = scopeToMates(world)!
  assert.deepEqual([isOutIn(s, 'barkada', 'acct-1'), isOutIn(s, 'gym', 'acct-1')], [false, true])
  assert.equal(personIn(s, 'acct-1')!.status, 'ACTIVE')
  assert.deepEqual(groupDays(s, 'acct-1', today).map((x) => [x.group.id, x.state]).filter(([, state]) => state === 'OUT'), [['gym', 'OUT']])
  assert.equal(scopeToGroup(world, 'gym').profiles[0].status, 'ELIMINATED')
  assert.equal(scopeToGroup(world, 'barkada').profiles[0].status, 'ACTIVE')
})

test('peek does not write storage, ignores auto-skips, and clear removes guest progress', async () => {
  const guest = open()
  assert.equal(guest.peek(), null)
  assert.equal(writes, 0)
  assert.equal(hasGuestProgress(guest.peek()), false)

  // Opening and letting a day auto-skip without user activity is not meaningful progress.
  await guest.load()
  assert.equal(hasGuestProgress(guest.peek()), false)
  now = Date.parse(tomorrow + 'T10:00:00+08:00')
  await guest.load()
  assert.equal(hasGuestProgress(guest.peek()), false)

  // Logging a workout creates meaningful progress and changes the fingerprint.
  const input = await workout(guest)
  await guest.logWorkout({ ...input, date: tomorrow, values: { ...input.values, pushups: 12 } })
  const peeked = guest.peek()!
  assert.equal(hasGuestProgress(peeked), true)
  const fp1 = guestFingerprint(peeked)
  await guest.setDayComment(input.groupId, tomorrow, 'Felt good')
  const fp2 = guestFingerprint(guest.peek()!)
  assert.notEqual(fp1, fp2)

  guest.clear()
  assert.equal(guest.peek(), null)
  assert.equal(stored.size, 0)
})

test('planGuestImport plans past, today, future, comments and day_plan for a new account without overwriting conflicts', async () => {
  const guest = open()
  const input = await workout(guest)
  // Day 1 (today = Apr 10): finish workout + comment + switch plan to ALTERNATE
  await guest.setDayPlan('ALTERNATE')
  await guest.logWorkout({ ...input, values: { ...input.values, pushups: 100 }, markFinished: true })
  await guest.setDayComment(input.groupId, today, 'Day 100 done')

  // Advance to Apr 11: draft today + plan Apr 12 skip + switch Apr 13 to cardio
  now = Date.parse(tomorrow + 'T10:00:00+08:00')
  await guest.load()
  await guest.logWorkout({ ...input, date: tomorrow, values: { ...input.values, pushups: 10 }, markFinished: false })
  await guest.setSkipPlanned(input.groupId, '2027-04-12', true)
  await guest.setDayType(input.groupId, '2027-04-13', 'CARDIO_CORE')

  const db = guest.peek()!
  const freshWorld = emptyAccountWorld('acct-solo', true, tomorrow)
  const plan = planGuestImport(db, freshWorld, 'acct-solo', now)
  assert.equal(plan.dayPlan, 'ALTERNATE')
  assert.equal(plan.pastLogs.length, 1)
  assert.equal(plan.pastLogs[0].log_date, today)
  assert.equal(plan.pastLogs[0].comment, 'Day 100 done')
  assert.equal(plan.openWorkouts.length, 1)
  assert.equal(plan.openWorkouts[0].date, tomorrow)
  assert.equal(plan.openWorkouts[0].markFinished, false)
  assert.deepEqual(plan.plannedSkips, ['2027-04-12'])
  assert.deepEqual(plan.dayTypes, [{ date: '2027-04-13', type: 'CARDIO_CORE' }])
  assert.equal(plan.comments.length, 0) // carried inside pastLogs[0].comment
  assert.equal(plan.canClearGuestAfter, true)
  assert.equal(plan.hasFinishedWorkout, true)

  // Into a friend group, past guest days cannot be back-filled, and existing settled days are not overwritten.
  const groupWorld = emptyAccountWorld('barkada', false, tomorrow)
  groupWorld.logs.push({ ...newLog('barkada', 'acct-1', tomorrow, 'STRENGTH'), status: 'CLEARED', pushups: 100 })
  const groupPlan = planGuestImport(db, groupWorld, 'barkada', now)
  assert.equal(groupPlan.pastLogs.length, 0)
  assert.equal(groupPlan.unimportablePastCount, 1)
  assert.equal(groupPlan.canClearGuestAfter, false)
  assert.equal(groupPlan.openWorkouts.length, 0)
  assert.equal(groupPlan.conflicts, 1)
  assert.deepEqual(groupPlan.plannedSkips, ['2027-04-12'])
  assert.deepEqual(groupPlan.comments, [{ date: today, text: 'Day 100 done' }])
})

test('executeGuestImport sends calls in order, handles missing schema RPC gracefully, and re-throws OfflineError', async () => {
  const guest = open()
  const input = await workout(guest)
  await guest.setDayPlan('ALTERNATE')
  await guest.logWorkout({ ...input, values: { ...input.values, pushups: 100 }, markFinished: true })
  await guest.setDayComment(input.groupId, today, 'Great start')
  now = Date.parse(tomorrow + 'T10:00:00+08:00')
  await guest.load()
  await guest.logWorkout({ ...input, date: tomorrow, values: { ...input.values, pushups: 50 }, markFinished: true })
  const plan = planGuestImport(guest.peek()!, emptyAccountWorld('acct-solo', true, tomorrow), 'acct-solo', now)

  const calls: string[] = []
  const fake = (opts: { schemaMissing?: boolean; offline?: boolean } = {}) =>
    ({
      setDayPlan: async (p: string) => void calls.push(`plan:${p}`),
      importGuestHistory: async (entries: readonly GuestHistoryEntry[]) => {
        if (opts.schemaMissing) throw new BackendError('the database needs an update — re-run supabase/schema.sql')
        calls.push(`past:${entries.length}`)
        return { imported: entries.length, skipped: 0 }
      },
      setDayType: async (_g: string, d: string, t: string) => void calls.push(`type:${d}:${t}`),
      logWorkout: async (x: LogWorkoutInput) => {
        if (opts.offline) throw new OfflineError('no connection')
        calls.push(`log:${x.date}:${x.markFinished}`)
        return {}
      },
      spendSkip: async (_g: string, d: string) => {
        calls.push(`rest:${d}`)
        return {}
      },
      setSkipPlanned: async (_g: string, d: string, p: boolean) => void calls.push(`skip:${d}:${p}`),
      setDayComment: async (_g: string, d: string, text: string) => void calls.push(`comment:${d}:${text}`),
    }) as unknown as Backend

  const ok = await executeGuestImport(fake(), plan)
  assert.equal(ok.pastNeedsSchemaUpdate, false)
  assert.equal(ok.saved, 3)
  assert.deepEqual(calls, ['plan:ALTERNATE', 'past:1', `log:${tomorrow}:true`])

  // Older DB without import_guest_history still saves today + past comments and flags schema update.
  calls.length = 0
  const fallback = await executeGuestImport(fake({ schemaMissing: true }), plan)
  assert.equal(fallback.pastNeedsSchemaUpdate, true)
  assert.equal(fallback.saved, 3)
  assert.deepEqual(calls, ['plan:ALTERNATE', `comment:${today}:Great start`, `log:${tomorrow}:true`])

  // Network drop aborts so caller keeps local guest data for retry.
  await assert.rejects(executeGuestImport(fake({ offline: true }), plan), OfflineError)
})
