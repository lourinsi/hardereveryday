/**
 * What the bell shows. Things that happened are stored, one row per person told (see he_notify in
 * supabase/schema.sql). What only follows from the date is worked out here each time, so it needs no
 * server job and goes away by itself once it's done.
 */
import * as E from './harderEveryday'
import {
  badgeFor,
  cutoffPlan,
  daysWithoutVideo,
  declinedOffers,
  findLogIn,
  hasAllHelpers,
  hasFullLoad,
  helpersOf,
  isInvolved,
  isWaiting,
  lacksSkipsFor,
  missionOfLog,
  monthSkips,
  myGroups,
  owedDays,
  perfectMonth,
  personalSpace,
  rescueForTarget,
  rescuesReceived,
  savableDay,
  scheduledSkips,
  scopeToGroup,
  skipSpendText,
  skipsUsedText,
  stillIn,
  unitsOfLog,
  walletOf,
  workedOut,
} from './selectors'
import type { AppNotification, RescueRequest, Snapshot, World } from './types'

export interface BellItem {
  key: string
  /** TODO: stays on the badge until it's done. SOON: a reminder, until you've seen it. NEWS: something that happened. */
  section: 'TODO' | 'SOON' | 'NEWS'
  icon: string
  text: string
  /** Who it is about, for their avatar. */
  actorId?: string | null
  /** When it happened. Reminders have none. */
  at?: string
  unread: boolean
  /** The group it is about. Big days have none: they are the same in all of them. */
  groupId?: string
  /** Where tapping it goes. */
  tab: 'today' | 'friends'
  date?: E.ISODate
  /** An offer to answer right here, or one I answered and can still change my mind about. */
  offer?: RescueRequest
}

/** Special Events, Boss Days and the start ring the bell this many days before, and on the day itself. */
const EVENT_LEADS = [0, 1, 3, 7]
/** Verified days in a row worth a mention, the day before they are reached. */
const STREAK_MILESTONES = [7, 30, 50, 100, 200, 300, 365]
/** How many days ahead a scheduled rest day you can't pay for is brought up. */
const SHORT_SKIP_DAYS = 7

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** "Apr 11", "Apr 11 and Apr 12", "Apr 11, Apr 12 and 3 more". */
export function dayList(dates: readonly E.ISODate[]): string {
  const days = dates.map(E.formatShortDate)
  if (days.length > 3) return `${days.slice(0, 2).join(', ')} and ${days.length - 2} more`
  return days.length > 1 ? `${days.slice(0, -1).join(', ')} and ${days[days.length - 1]}` : days.join()
}

/** "today", "tomorrow", "yesterday", else "on Fri, Feb 12". */
export function dayPhrase(date: E.ISODate, today: E.ISODate): string {
  const near = new Map([
    [today, 'today'],
    [E.addDays(today, 1), 'tomorrow'],
    [E.addDays(today, -1), 'yesterday'],
  ])
  return near.get(date) ?? `on ${E.formatWeekdayDate(date)}`
}

/** "today", "tomorrow", else "in 5 days (Sat, Apr 10)". */
function countdown(date: E.ISODate, today: E.ISODate): string {
  const wait = E.diffDays(today, date)
  return wait > 1 ? `in ${wait} days (${E.formatWeekdayDate(date)})` : dayPhrase(date, today)
}

const monthName = (date: E.ISODate) => E.MONTH_NAMES[E.parseISODate(date).monthIndex]

export const namesOf = (s: Snapshot, ids: readonly string[]) =>
  ids.map((id) => s.profiles.find((p) => p.id === id)?.display_name ?? 'A friend').join(' and ')

/** The words for something that happened, or null for what the bell leaves out. `all` is everything in my bell. */
function newsOf(s: Snapshot, n: AppNotification, today: E.ISODate, all: readonly AppNotification[]): Pick<BellItem, 'icon' | 'text' | 'at' | 'offer'> & { tab?: BellItem['tab'] } | null {
  const who = namesOf(s, [n.actor_id ?? ''])
  const mine = n.actor_id === s.meId
  const date = n.log_date ?? today
  const day = dayPhrase(date, today)
  // Closed requests from a month that isn't loaded are missing: the words then do without them.
  const r = s.rescues.find((x) => x.id === n.request_id)
  const forMe = r?.target_user_id === s.meId
  switch (n.kind) {
    case 'HELP_OFFER':
      // While it waits for an answer it is on the to-do list, one I said no to has its own row (bellItems), and
      // one that came to nothing is left out.
      if (!r?.accepted_at) return null
      return {
        icon: '🤝',
        text: `You accepted ${who}'s help ${day}`,
        at: r.accepted_at,
        tab: 'today',
        // Not once they have stepped out: it would be someone else's help by then, or nobody's.
        offer: r.status === 'OPEN' && date >= today && helpersOf(r).some((id) => id === n.actor_id) ? r : undefined,
      }
    case 'HELP_ACCEPTED': {
      const saidNo = all.some((x) => x.request_id === n.request_id && x.id < n.id && (x.kind === 'HELP_DECLINED' || x.kind === 'HELP_CANCELLED'))
      return { icon: '🎉', text: `${who} ${saidNo ? 'changed their mind and ' : ''}accepted your help ${day}`, tab: 'today' }
    }
    case 'HELP_DECLINED':
      return { icon: '🙅', text: `${who} said no thanks to your help ${day}` }
    case 'HELP_ASKED':
      return { icon: '🙋', text: `${who} asked for help ${day}` }
    case 'HELP_JOINED':
      if (r?.late) return { icon: '🤝', text: `${who} did the other half of ${namesOf(s, [r.target_user_id])}'s missed ${E.formatShortDate(date)}`, tab: 'today' }
      if (forMe) return isWaiting(r) || r.status === 'CANCELLED' ? null : { icon: '🤝', text: `${who} is helping you ${day}`, tab: 'today' }
      return { icon: '🤝', text: `${who} joined in to help ${r ? namesOf(s, [r.target_user_id]) : 'your friend'} ${day}`, tab: 'today' }
    case 'HELP_LEFT':
      return { icon: '💨', text: `${who} can't help${forMe ? ' you' : ''} ${day} any more`, tab: 'today' }
    case 'HELP_CANCELLED':
      return { icon: '👌', text: `${who} doesn't need help ${day} any more` }
    case 'HELP_DONE':
      return { icon: '🎉', text: `${r ? namesOf(s, helpersOf(r)) : who} did your workout ${day}`, tab: 'today' }
    case 'HELP_EXPIRED':
      if (r?.late) return { icon: '⌛', text: `Nobody did the other half of ${who}'s missed ${E.formatShortDate(date)}, so it wasn't saved` }
      if (r && !r.accepted_at) return { icon: '⌛', text: `${who} didn't answer your offer to help ${day} in time` }
      return { icon: '⌛', text: `Your help for ${who} ${day} wasn't marked as helped by ${E.CUTOFF}, so it didn't count` }
    case 'HELP_SKIP':
      return { icon: '🪙', text: `${who} gave you the +${E.RESCUE_BONUS} reserved skip for helping ${day}`, tab: 'today' }
    case 'THANK_YOU':
      return { icon: '💙', text: `${who} posted a thank-you Story for your help ${day}`, tab: 'today' }
    case 'SPECIAL_CLEARED':
      return { icon: '🌟', text: `${who} did the Day ${E.dayOfYear(date)} Special Event and earned +${E.SPECIAL_EVENT_BONUS} reserved skips` }
    case 'PERFECT_MONTH':
      return {
        icon: '🏅',
        text: mine
          ? `Perfect ${monthName(date)}! You earned +${E.PERFECT_MONTH_BONUS} reserved skip`
          : `${who} had a perfect ${monthName(date)} and earned +${E.PERFECT_MONTH_BONUS} reserved skip`,
      }
    case 'AUTO_SKIP': {
      const { expiring = 0, reserved = 0 } = n.detail ?? {}
      const used = expiring + reserved > 0 ? skipsUsedText(expiring, reserved) : plural(E.skipCostOf(date), 'skip')
      return { icon: '😴', text: `Auto-skipped ${E.formatShortDate(date)} (${used} used, because it wasn't done by ${E.CUTOFF})`, tab: 'today' }
    }
    case 'GRACE_STARTED': {
      const until = n.detail?.deadline
      return { icon: '⏳', text: `You missed ${E.formatShortDate(date)}. Your ${E.GRACE_DAYS} grace days to clear it end ${until ? E.formatCutoff(until) : 'soon'}`, tab: 'today' }
    }
    case 'LAST_CHANCE': {
      const until = n.detail?.deadline
      return { icon: '🚨', text: `You missed ${E.formatShortDate(date)} with no grace left that month. Only a friend can save it${until ? `, before ${E.formatCutoff(until)}` : ''}`, tab: 'today' }
    }
    case 'SKIP_PULLED': {
      const sources = n.detail?.sources ?? []
      const [skips, are] = sources.length > 1 ? ['skips', 'are active workout days'] : ['skip', 'is an active workout day']
      const text = `Your scheduled ${skips} on ${dayList(sources)} went to your missed ${E.formatShortDate(date)}. ${dayList(sources)} ${are} again`
      return { icon: '🪝', text, tab: 'today' }
    }
    case 'RESCUED':
      return { icon: '🦸', text: `${r ? namesOf(s, helpersOf(r)) : who} saved your missed ${E.formatShortDate(date)}!`, tab: 'today' }
    case 'ELIMINATED':
      return { icon: '🍕', text: mine ? "You're out, and you owe the group libre food" : `${who} is out and owes the group libre food` }
    case 'REINSTATED':
      return { icon: '💪', text: mine ? "You're back in the game, as Revived!" : `${who} is back in the game, as Revived` }
    case 'MEMBER_JOINED':
      return { icon: '👋', text: `${who} joined the group` }
    case 'MEMBER_LEFT':
      return { icon: '🚪', text: `${n.detail?.name ?? 'A friend'} is no longer in the group` }
    case 'NEW_OWNER':
      return { icon: '👑', text: `${n.detail?.name ?? 'The owner'} left, so you own the group now: inviting, removing and bringing people back is up to you` }
  }
}

type Reminder = Omit<BellItem, 'groupId' | 'unread'>

/**
 * What needs me in one group: offers to answer, promises to keep, videos and thank-yous still owed, skips about to expire.
 * In the `evening` also what isn't done yet today. `doneIn` names another group where someone worked out today: that
 * counts here as well once the day closes.
 */
function remindersIn(s: Snapshot, today: E.ISODate, hasChat: boolean, evening: boolean, doneIn: (userId: string) => string | undefined): Reminder[] {
  const items: Reminder[] = []
  const add = (section: 'TODO' | 'SOON', x: Omit<Reminder, 'section' | 'tab'> & { tab?: BellItem['tab'] }) => items.push({ tab: 'today', ...x, section })
  const me = s.meId
  const tomorrow = E.addDays(today, 1)

  for (const r of s.rescues) {
    const { id, request_date: date, target_user_id: friend } = r
    const day = dayPhrase(date, today)
    const helpers = namesOf(s, helpersOf(r))
    if (r.status === 'OPEN' && date >= today) {
      if (isWaiting(r)) {
        if (friend !== me) continue
        const text = `${helpers} ${r.savior_2_id ? 'want' : 'wants'} to lend you a hand ${day}. Will you accept?`
        add('TODO', { key: `offer:${id}`, icon: '🤝', actorId: r.savior_1_id, at: r.created_at, text, date, offer: r })
      } else if (friend === me && !hasAllHelpers(r)) {
        if (date > today) continue
        const text = `Your workout today still needs ${r.savior_1_id ? 'a second helper' : 'a helper'}. If nobody steps in, it's yours to do before ${E.CUTOFF}`
        add('TODO', { key: `alone:${id}`, icon: '🙋', text, date })
      } else if (friend === me && date <= tomorrow) {
        add('SOON', { key: `helped:${id}:${day}`, icon: '🤝', actorId: r.savior_1_id, text: `${helpers} will do your workout ${day}. You still send a video`, date })
      } else if (helpersOf(r).includes(me) && date <= tomorrow) {
        const name = namesOf(s, [friend])
        if (!hasAllHelpers(r)) add('TODO', { key: `partner:${id}`, icon: '🙋', actorId: friend, text: `Your co-op for ${name} ${day} still needs a second helper`, date })
        else if (date === today) add('TODO', { key: `promise:${id}`, icon: '🦸', actorId: friend, text: `You're helping ${name} today. Do your load, then tap “Mark as helped” before ${E.CUTOFF}`, date })
        else add('SOON', { key: `promise:${id}`, icon: '🦸', actorId: friend, text: `You're helping ${name} tomorrow, on top of your own workout`, date })
      }
    } else if (r.status === 'COMPLETED' && friend === me) {
      if (r.mode === 'COOP' && !r.skip_recipient_id) {
        add('TODO', { key: `pick:${id}`, icon: '🪙', text: `Pick who gets the +${E.RESCUE_BONUS} skip for helping you ${day}: ${helpers}`, date })
      }
      const owed = [!r.fb_story_posted && 'Facebook', !r.ig_story_posted && 'Instagram'].filter(Boolean).join(' and ')
      if (owed) add('TODO', { key: `thanks:${id}`, icon: '💙', actorId: r.savior_1_id, text: `Post your thank-you Story for ${helpers} on ${owed}`, date })
    }
  }

  // Missed days: mine, and a friend's that I can still save.
  for (const p of s.profiles) {
    const owed = owedDays(s, p.id)
    const [first] = owed
    if (p.id === me && first && p.grace_start_date && p.grace_deadline_date) {
      const days = dayList(owed)
      const ends = E.formatCutoff(p.grace_deadline_date)
      const text =
        p.status === 'GRACE'
          ? `Grace day ${E.graceDay(today, p.grace_start_date)}/${E.GRACE_DAYS}: clear ${days} before ${ends}`
          : `Last chance: only a friend can save your missed ${days}, before ${ends}`
      add('TODO', { key: `owed:${first}`, icon: p.status === 'GRACE' ? '⏳' : '🚨', text: cutoffPlan(s, p, today) ? text : `${text}, or you're out`, date: today })
    }
    const missed = savableDay(s, p, today)
    const half = missed && rescueForTarget(s, p.id, missed)
    if (!missed || rescuesReceived(s, p.id, missed) >= E.MAX_RESCUES_PER_MONTH) continue
    const { family, target } = E.missionFor(missed)
    if (half && half.savior_1_id === me) {
      const text = `Your half of ${p.display_name}'s missed ${E.formatShortDate(missed)} is done. A second friend has to do the rest before ${E.CUTOFF}`
      add('SOON', { key: `half:${half.id}`, icon: '🙋', actorId: p.id, text, date: today, tab: 'friends' })
    } else {
      const text = half
        ? `${p.display_name}'s missed ${E.formatShortDate(missed)} still needs a second friend for the other half, before ${E.CUTOFF}`
        : `${p.display_name} missed ${E.formatShortDate(missed)} (${E.targetText(family, target)}). You can save it today, before ${E.CUTOFF}`
      add('SOON', { key: `save:${p.id}:${missed}:${half ? 'half' : 'all'}`, icon: '🛟', actorId: p.id, text, date: today, tab: 'friends' })
    }
  }

  const log = findLogIn(s, me, today)
  const settled = E.isSettledStatus(log?.status)
  const elsewhere = doneIn(me)
  const rests = scheduledSkips(s, me, today)
  for (const x of rests) {
    if (E.diffDays(today, x.date) > SHORT_SKIP_DAYS || (x.date === today && elsewhere)) continue
    if (x.affordable) {
      if (x.date === tomorrow) add('SOON', { key: `rest:${x.date}`, icon: '😴', text: `Rest day tomorrow, as you planned. It uses ${skipSpendText(x)}`, date: x.date })
    } else if (!hasFullLoad(findLogIn(s, me, x.date))) {
      const text = `You're ${plural(x.short, 'skip')} short for your rest day ${dayPhrase(x.date, today)}. Without ${x.short === 1 ? 'it' : 'them'} you have to work out`
      add('TODO', { key: `short:${x.date}`, icon: '⚠️', text, date: x.date })
    }
  }

  if (hasChat) {
    const older = daysWithoutVideo(s, today)
    if (older.length > 0) {
      add('TODO', { key: 'videos', icon: '📹', text: `No GC video yet for ${dayList(older)}. Send it and tick it off to keep your streak`, date: older[older.length - 1] })
    }
    const streak = (s.profiles.find((p) => p.id === me)?.videos.streak ?? 0) + 1
    if (E.isInChallenge(today) && !log?.video_posted && STREAK_MILESTONES.includes(streak)) {
      add('SOON', { key: `streak:${today}`, icon: '🔥', text: `Today's GC video makes it ${streak} verified days in a row`, date: today })
    }
    const wallet = walletOf(s, me, today)
    const open = !settled && log?.status !== 'MISSED' && !log?.skip_planned && !elsewhere && !workedOut(log)
    // In the evening the reminder to finish says so.
    if (!evening && E.isInChallenge(today) && open && wallet.hasWallet && !E.canAffordSkip(today, wallet) && !rescueForTarget(s, me, today)) {
      add('TODO', { key: `sos:${today}`, icon: '🆘', text: `You don't have the skips to rest today. Work out or ask for help before ${E.CUTOFF}`, date: today })
    }
  }
  if (evening && E.isInChallenge(today) && log?.status !== 'MISSED') {
    const resting = rests.some((x) => x.date === today && x.affordable)
    if (settled || (resting && !elsewhere)) {
      if (hasChat && !log?.video_posted) {
        add('TODO', { key: `video:${today}`, icon: '📹', text: `${settled ? 'Your day is done' : "You're resting today"}. Send your GC video before ${E.CUTOFF}`, date: today })
      }
    } else if (elsewhere) {
      if (hasChat) add('TODO', { key: `count:${today}`, icon: '📹', text: `You already worked out in ${elsewhere}. Count it here too, and send this group its own GC video`, date: today })
    } else if (!log?.skip_planned && !rescueForTarget(s, me, today)?.accepted_at) {
      add('TODO', { key: `finish:${today}`, icon: '⏰', text: unfinishedText(s, today, hasChat), date: today })
    }
    // Friends who would miss the day, with nobody on it yet.
    const atRisk = s.profiles.filter((p) => {
      const r = rescueForTarget(s, p.id, today)
      const covered = r && (hasAllHelpers(r) || isInvolved(r, me))
      return p.id !== me && badgeFor(s, p, today, today) === 'SOS' && !covered && !doneIn(p.id) && !workedOut(findLogIn(s, p.id, today))
    })
    if (atRisk.length > 0) {
      const ids = atRisk.map((p) => p.id)
      const [isnt, doesnt] = ids.length > 1 ? ["aren't", "don't"] : ["isn't", "doesn't"]
      const text = `${namesOf(s, ids)} ${isnt} done today and ${doesnt} have the skips to rest. Give them a nudge or a hand before ${E.CUTOFF}`
      add('SOON', { key: `nudge:${today}:${ids.join()}`, icon: '📣', actorId: ids[0], text, date: today, tab: 'friends' })
    }
  }

  // The last days of the month: what is about to pay off, or to run out. Rings once more on the very last one.
  if (E.isInChallenge(today)) {
    const left = E.monthDates(today).filter((d) => d >= today)
    const open = left.filter((d) => !E.isSettledStatus(findLogIn(s, me, d)?.status)).length
    const { free } = monthSkips(s, me, today, today)
    const stage = `${E.yearMonthOf(today)}:${left.length === 1 ? 'last' : 'soon'}`
    if (left.length <= 5 && open > 0) {
      if (perfectMonth(s, me, today, today) === 'ON_TRACK') {
        const text = `${plural(open, 'workout')} to go for a perfect ${monthName(today)}: +${E.PERFECT_MONTH_BONUS} reserved skip if you don't rest`
        add('SOON', { key: `perfect:${stage}`, icon: '🏅', text, date: today })
      } else if (free > 0) {
        const text = `${plural(free, 'expiring skip')} left. ${free === 1 ? 'It is' : 'They are'} gone after ${E.formatShortDate(left[left.length - 1])}`
        add('SOON', { key: `expiring:${stage}`, icon: '⏳', text, date: today })
      }
    }
  }
  return items
}

/** The evening's word on a workout that isn't finished: how far I am, and what it costs to leave it at that. */
function unfinishedText(s: Snapshot, today: E.ISODate, hasChat: boolean): string {
  const log = findLogIn(s, s.meId, today)
  if (workedOut(log)) return `You've logged all of today's workout. Tap FINISHED${hasChat ? ' and send your GC video' : ' to close your day'}`
  const mission = log ? missionOfLog(log) : E.missionFor(today)
  const units = log ? unitsOfLog(log) : 0
  const amount = (n: number) => E.formatUnits(mission.family, n)
  const soFar =
    units > 0
      ? `You're at ${amount(units)} of ${amount(E.finishNeed(mission, log?.rescue_carry_units ?? 0))} today`
      : `Today's workout isn't done yet: ${E.targetText(mission.family, mission.target)}`
  // This month's skips are still on their way.
  if (!walletOf(s, s.meId, today).hasWallet) return `${soFar}. Finish before ${E.CUTOFF}`
  if (!lacksSkipsFor(s, s.meId, today, today)) return `${soFar}. Finish before ${E.CUTOFF}, or it uses up ${plural(E.skipCostOf(today), 'skip')}`
  return `${soFar}. You don't have the free skips to rest: finish${hasChat ? ' or ask for help' : ''} before ${E.CUTOFF}, or it's a missed day`
}

/** Big days: a week, 3 days and a day ahead, and on the day itself. They are the same in every group, so they are listed once. */
function bigDays(s: Snapshot, today: E.ISODate): Reminder[] {
  const items: Reminder[] = []
  const isDone = (date: E.ISODate) => E.isSettledStatus(findLogIn(s, s.meId, date)?.status)
  /** Stays listed from the first notice on, and counts as new again at each of the next ones. */
  const add = (id: string, icon: string, date: E.ISODate, text: (when: string) => string) => {
    const wait = E.diffDays(today, date)
    const lead = EVENT_LEADS.find((n) => wait <= n)
    if (wait < 0 || lead === undefined || isDone(date)) return
    items.push({ section: 'SOON', key: `${id}:${lead}`, icon, text: text(countdown(date, today)), date, tab: 'today' })
  }
  const targetOn = (date: E.ISODate) => {
    const { family, target } = E.missionFor(date)
    return E.targetText(family, target)
  }

  add('start', '🚀', E.CHALLENGE_START, (when) => `The challenge starts ${when} with ${targetOn(E.CHALLENGE_START)}`)
  for (const doy of E.SPECIAL_EVENT_DAYS) {
    add(`special:${doy}`, '⭐', E.dateFromDayOfYear(doy), (when) => `Day ${doy} Special Event ${when}: ${doy} push-ups for +${E.SPECIAL_EVENT_BONUS} reserved skips`)
  }
  if (!E.isInChallenge(today)) return items

  // The next Boss Day I haven't done. The first of the two speaks for both.
  const bosses = E.monthDates(today).filter(E.isBossDay)
  const boss = bosses.find((d) => d >= today && !isDone(d))
  if (boss) {
    const name = boss >= E.addDays(E.CHALLENGE_END, -1) ? 'Final Boss Day' : 'Boss Day'
    const [, second] = bosses
    const both = boss !== second
    const loads = both ? `${targetOn(boss)}, then ${targetOn(second)}` : targetOn(boss)
    add(`boss:${boss}`, '🔒', boss, (when) => `${both ? `${name}s start` : name} ${when}: ${loads}. Resting costs ${E.BOSS_SKIP_COST} skips${both ? ' a day' : ''}`)
  }
  if (today.endsWith('-01') && today !== E.CHALLENGE_START && stillIn(s, s.meId)) {
    const text = `${monthName(today)} is here: ${E.EXPIRING_SKIPS_PER_MONTH} new expiring skips and +${E.BANKED_SKIPS_PER_MONTH} reserved. It starts with ${targetOn(today)}`
    items.push({ section: 'SOON', key: `month:${today}`, icon: '🗓️', text, date: today, tab: 'today' })
  }
  return items
}

/**
 * Everything in my bell: what needs me first, then what's coming up, then the news. `activeGroupId` is
 * the game on screen, and `seen` holds the keys of reminders I have already looked at. From 9:00 PM on (`evening`)
 * it also reminds me of what isn't done yet today.
 */
export function bellItems(w: World, today: E.ISODate, activeGroupId: string, seen: ReadonlySet<string>, evening: boolean): BellItem[] {
  const groups = myGroups(w)
  const games = groups.length > 0 ? groups : [personalSpace(w)].filter((g) => g !== undefined)
  const snapshots = new Map(games.map((g) => [g.id, scopeToGroup(w, g.id)]))
  const remind = (x: Reminder, groupId?: string): BellItem => {
    const key = groupId ? `${groupId}:${x.key}` : x.key
    return { ...x, key, groupId, unread: x.section === 'TODO' || !seen.has(key) }
  }
  const items: BellItem[] = []
  const worked = w.logs.filter((l) => l.log_date === today && workedOut(l))
  for (const g of games) {
    const s = snapshots.get(g.id)!
    const doneIn = (userId: string) => games.find((x) => x.id !== g.id && worked.some((l) => l.user_id === userId && l.group_id === x.id))?.name
    // Out of that game: nothing left to do in it.
    if (!stillIn(s, w.meId)) continue
    items.push(...remindersIn(s, today, !g.personal_of, evening, doneIn).map((x) => remind(x, g.id)))
    for (const r of declinedOffers(s, w.meId, today)) {
      items.push({
        key: `no:${r.id}`,
        section: 'NEWS',
        icon: '🙅',
        text: `You said no thanks to ${namesOf(s, helpersOf(r))}'s help ${dayPhrase(r.request_date, today)}`,
        actorId: r.savior_1_id,
        at: r.declined_at ?? undefined,
        unread: false,
        groupId: g.id,
        tab: 'today',
        date: r.request_date,
        offer: r,
      })
    }
  }
  const here = snapshots.get(activeGroupId)
  if (here) items.push(...bigDays(here, today).map((x) => remind(x)))
  for (const n of w.notifications) {
    const s = snapshots.get(n.group_id)
    const news = s && newsOf(s, n, today, w.notifications)
    if (!news) continue
    items.push({
      tab: 'friends',
      at: n.created_at,
      ...news,
      key: `n${n.id}`,
      section: 'NEWS',
      actorId: n.actor_id,
      // My own yes to an offer isn't news to me.
      unread: !n.read_at && n.kind !== 'HELP_OFFER',
      groupId: n.group_id,
      date: n.log_date ?? undefined,
    })
  }
  const order = { TODO: 0, SOON: 1, NEWS: 2 }
  const newestFirst = (a: BellItem, b: BellItem) => Date.parse(b.at ?? '') - Date.parse(a.at ?? '')
  return items.sort((a, b) => order[a.section] - order[b.section] || (a.section === 'NEWS' ? newestFirst(a, b) : 0))
}

/** "now", "5m", "3h", "2d", then the date. */
export function timeAgo(at: string, nowMs: number): string {
  const min = Math.floor((nowMs - Date.parse(at)) / 60_000)
  if (min < 1) return 'now'
  if (min < 60) return `${min}m`
  if (min < 24 * 60) return `${Math.floor(min / 60)}h`
  if (min < 7 * 24 * 60) return `${Math.floor(min / (24 * 60))}d`
  return E.formatShortDate(E.manilaDate(Date.parse(at)))
}
