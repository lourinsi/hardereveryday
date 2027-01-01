/**
 * What the bell shows. Things that happened are stored, one row per person told (see he_notify in
 * supabase/schema.sql). What only follows from the date is worked out here each time, so it needs no
 * server job and goes away by itself once it's done.
 */
import * as E from './harderEveryday'
import {
  askableIn,
  asksForHelp,
  badgeFor,
  canBeSaved,
  cutoffPlan,
  // PICTURE/VIDEO OFF: daysWithoutVideo,
  declinedOffers,
  endingOf,
  findLogIn,
  fundsFor,
  dayTypeIn,
  groupDays,
  groupNames,
  groupsWith,
  helpGroups,
  inGroups,
  isBeforeStart,
  helpWillCount,
  isInvolved,
  isOpenLate,
  isWaiting,
  lateDays,
  missionIn,
  monthSkips,
  myGroups,
  outOf,
  owedDays,
  owedWhere,
  perfectMonth,
  personIn,
  playingIn,
  rescuesFor,
  reservedLoadOf,
  savableDay,
  scheduledSkips,
  scopeToMates,
  skipSpendText,
  skipsUsedText,
  stillIn,
  uncoveredIn,
  unitsOfLog,
  whyNoMoreHelping,
} from './selectors'
import type { AppNotification, BellSection, RescueRequest, Snapshot, World } from './types'

export interface BellItem {
  /** The same for as long as it says the same. Lists of days or people go last, with commas: emails tell those apart (emailKeys). */
  key: string
  section: BellSection
  icon: string
  text: string
  /** Who it is about, for their avatar. */
  actorId?: string | null
  /** When it happened. Reminders have none. */
  at?: string
  unread: boolean
  /**
   * The groups it counts for: those I'm still in for my own workouts, or those a friend is in with me. Big days have none: they are the same for
   * everyone.
   */
  groupIds: string[]
  /** Where tapping it goes. */
  tab: 'today' | 'friends'
  date?: E.ISODate
  /** An offer to answer right here, or one I answered and can still change my mind about. */
  offer?: RescueRequest
}

/** Special Events, Boss Days and the start ring the bell this many days before, and on the day itself. */
const EVENT_LEADS = [0, 1, 3, 7]
// PICTURE/VIDEO OFF
// /** Verified days in a row worth a mention, the day before they are reached. */
// const STREAK_MILESTONES = [7, 30, 50, 100, 200, 300, 365]
/** How many days ahead a scheduled rest day you can't pay for is brought up. */
const SHORT_SKIP_DAYS = 7

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** To start a sentence with. */
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** "a", "a or b", "a, b or c". */
export const orList = (parts: readonly string[]) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} or ${parts[parts.length - 1]}` : parts.join())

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

export const namesOf = (s: Snapshot, ids: readonly (string | null)[]) => ids.map((id) => personIn(s, id)?.display_name ?? 'A friend').join(' and ')

export const { dayList, nameList } = E

/** The words for something that happened, or null for what the bell leaves out. `all` is everything in my bell. */
function newsOf(s: Snapshot, n: AppNotification, today: E.ISODate, all: readonly AppNotification[]): Pick<BellItem, 'icon' | 'text' | 'at' | 'offer'> & { tab?: BellItem['tab']; key?: string } | null {
  const who = namesOf(s, [n.actor_id])
  const mineAll = groupsWith(s.world, s.meId)
  /** The groups it is about, by name, when I'm in more than one. */
  const named = mineAll.length > 1 ? groupNames(s, n.detail?.groups ?? []) : ''
  /** " in Barkada", when it doesn't count in all of mine. */
  const there = named && !mineAll.every((g) => n.detail!.groups!.includes(g.id)) ? ` in ${named}` : ''
  const mine = n.actor_id === s.meId
  const date = n.log_date ?? today
  const day = dayPhrase(date, today)
  const short = E.formatShortDate(date)
  // Closed requests from a month that isn't loaded are missing: the words then do without them.
  const r = s.rescues.find((x) => x.id === n.request_id)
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
        offer: r.status === 'OPEN' && date >= today && r.savior_1_id === n.actor_id ? r : undefined,
      }
    case 'HELP_ACCEPTED': {
      const saidNo = all.some((x) => x.request_id === n.request_id && x.id < n.id && (x.kind === 'HELP_DECLINED' || x.kind === 'HELP_CANCELLED'))
      return { icon: '🎉', text: `${who} ${saidNo ? 'changed their mind and ' : ''}accepted your help ${day}`, tab: 'today' }
    }
    case 'HELP_DECLINED':
      return { icon: '🙅', text: `${who} said no thanks to your help ${day}` }
    case 'HELP_ASKED': {
      // While I can still help, it is among the reminders: those stay, however much news comes after them. It keeps that
      // one's key, so it isn't emailed again as news once it is over.
      if (n.request_id) return r && asksForHelp(s, r, today) ? null : { key: `asked:${n.request_id}`, icon: '🙋', text: `${who} asked for help ${day}` }
      // To save a missed day: the same.
      const friend = personIn(s, n.actor_id)
      if (friend && savableDay(s, friend, today) === date && canBeSaved(s, friend.id, date, today)) return null
      return { key: `save:${n.actor_id}:${date}:asked`, icon: '🛟', text: `${who} asked you to save their missed ${short}` }
    }
    case 'HELP_JOINED':
      return r?.status === 'CANCELLED' ? null : { icon: '🤝', text: `${who} is helping you ${day}${there}`, tab: 'today' }
    case 'HELP_LEFT':
      return { icon: '💨', text: `${who} can't help you ${day} any more`, tab: 'today' }
    case 'HELP_CANCELLED':
      return { icon: '👌', text: `${who} doesn't need help ${day} any more` }
    case 'HELP_DONE':
      return { icon: '🎉', text: `${who} did your workout ${day}${there && `. It counts${there}`}`, tab: 'today' }
    case 'HELP_EXPIRED':
      if (r && !r.accepted_at) return { icon: '⌛', text: `${who} didn't answer your offer to help ${day} in time` }
      return { icon: '⌛', text: `Your help for ${who} ${day} wasn't finished by ${E.CUTOFF}, so it didn't count` }
    case 'HELP_FAILED':
      return { icon: '⌛', text: `The help ${who} promised you ${day} wasn't finished by ${E.CUTOFF}, so it didn't count`, tab: 'today' }
    case 'HELP_SKIP':
      return { icon: '🪙', text: `Your help for ${who} ${day} counted: ${E.rescueRewardText(date)}`, tab: 'today' }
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
    // PICTURE/VIDEO OFF
    // case 'VIDEO_MONTH':
    //   return {
    //     icon: '🎬',
    //     text: `${mine ? 'You' : who} sent a picture/video every day of ${monthName(date)} and earned +${E.VIDEO_MONTH_BONUS} reserved skip`,
    //   }
    case 'AUTO_SKIP': {
      const { expiring = 0, reserved = 0 } = n.detail ?? {}
      const used = expiring + reserved > 0 ? skipsUsedText(expiring, reserved) : plural(E.skipCostOf(date), 'skip')
      const log = findLogIn(s, s.meId, date)
      if (isOpenLate(log, today)) return null // on the to-do list
      if (log?.resolved_via === 'grace_self') return { icon: '🪙', text: `You logged ${short} late, so you got ${used} back`, tab: 'today' }
      return { icon: '😴', text: `Auto-skipped ${short} (${used} used, because it wasn't done by ${E.CUTOFF})`, tab: 'today' }
    }
    case 'GRACE_STARTED':
    case 'LAST_CHANCE': {
      if (owedDays(s, s.meId).includes(date)) return null // on the to-do list
      const until = n.detail?.deadline ? `until ${E.formatCutoff(n.detail.deadline)}` : 'a few days'
      const how = n.kind === 'LAST_CHANCE' ? ', with no grace period left that month,' : ''
      return { icon: n.kind === 'LAST_CHANCE' ? '🚨' : '⏳', text: `You missed ${short}${how} and had ${until} to sort it out`, tab: 'today' }
    }
    case 'SKIP_PULLED': {
      const { sources = [], expiring = 0, reserved = 0 } = n.detail ?? {}
      if (sources.length === 0) return { icon: '😴', text: `The time to sort out your missed ${short} was up, so ${skipsUsedText(expiring, reserved)} paid for it`, tab: 'today' }
      const ahead = sources.filter((d) => d >= today)
      const active = ahead.length > 0 ? `. ${dayList(ahead)} ${ahead.length > 1 ? 'are active workout days' : 'is an active workout day'} again` : ''
      return { icon: '🪝', text: `Your skip${sources.length > 1 ? 's' : ''} on ${dayList(sources)} went to your missed ${short}${active}`, tab: 'today' }
    }
    case 'RESCUED': {
      const open = owedWhere(s, s.meId, date)
      return { icon: '🦸', text: `${who} saved your missed ${short}${there}!${open.length > 0 && there ? ` You still need saving${inGroups(s, open)}` : ''}`, tab: 'today' }
    }
    case 'ELIMINATED':
      if (named) return { icon: '🍕', text: mine ? `You're out of ${named}, and you owe them libre food` : `${who} is out of ${named} and owes everyone there libre food` }
      return { icon: '🍕', text: mine ? "You're out, and you owe your friends libre food" : `${who} is out and owes everyone libre food` }
    case 'REINSTATED':
      return { icon: '💪', text: mine ? `You're back in ${named || 'the game'}, as Revived!` : `${who} is back in ${named || 'the game'}, as Revived` }
    case 'MEMBER_JOINED':
      return { icon: '👋', text: `${who} joined the group` }
    case 'MEMBER_LEFT':
      return { icon: '🚪', text: `${n.detail?.name ?? 'A friend'} is no longer in the group` }
    case 'REMOVED':
      return { icon: '🚪', text: `You were removed from ${n.detail?.name ?? 'a group'} by its owner` }
    case 'NEW_OWNER':
      return { icon: '👑', text: `${n.detail?.name ?? 'The owner'} left, so you own the group now: inviting, removing and bringing people back is up to you` }
  }
}

/** `about`: the friends it is about, where that isn't just `actorId`. `groups`: where it counts, if that isn't everywhere I see them. */
type Reminder = Omit<BellItem, 'groupIds' | 'unread'> & { about?: string[]; groups?: readonly string[] }

/**
 * What needs me: days I missed, offers to answer, friends who ask for help, promises to keep and
 * thank-yous still owed, skips about to expire. In the `evening` also what isn't done yet today, by how the day would end
 * (endingOf). `s` is everyone in my groups.
 */
function remindersIn(s: Snapshot, today: E.ISODate, hasChat: boolean, evening: boolean): Reminder[] {
  const items: Reminder[] = []
  const add = (section: 'TODO' | 'SOON', x: Omit<Reminder, 'section' | 'tab'> & { tab?: BellItem['tab'] }) => items.push({ tab: 'today', ...x, section })
  const me = s.meId
  const tomorrow = E.addDays(today, 1)
  /** Where missed days are sorted out: today's page, or in January 2028 the last one. */
  const page = E.clampToChallenge(today)
  const log = findLogIn(s, me, today)
  const settled = E.isSettledStatus(log?.status)
  const self = personIn(s, me)
  /** Whoever joins after 9:00 PM starts when the next day opens: the one about to close asks nothing of them. */
  const started = !!self && !isBeforeStart(self, today)
  const ending = started && E.isInChallenge(today) ? endingOf(s, self, today) : null
  const playing = playingIn(s, me)
  /** " in Barkada", when that isn't everywhere I play. */
  const onlyIn = (groups: readonly string[]) => (groups.length < playing.length ? inGroups(s, groups) : '')
  /** Where nobody has agreed to do today for me. */
  const uncovered = uncoveredIn(s, me, today)
  /** What it comes to if today stays as it is, for the end of a sentence. */
  const orElseIn = (groups: readonly string[]) =>
    ending === 'SKIP' ? `, or it uses up ${plural(E.skipCostOf(today), 'skip')}` : ending === 'MISSED' ? `, or it's a missed day${onlyIn(groups)}` : ''
  const orElse = orElseIn(uncovered)
  // My workout today, with the load I promised friends on top.
  const promised = reservedLoadOf(s, me, today)
  const mission = missionIn(s, me, today)
  const units = log ? unitsOfLog(log) : 0
  const need = E.finishNeed(mission, (log?.rescue_carry_units ?? 0) + promised)
  const amount = (n: number) => E.formatUnits(mission.family, n)
  /** The evening's word on an unfinished workout covers the friends I promised to help too. */
  const finishing = evening && !settled

  for (const r of s.rescues) {
    const { id, request_date: date, target_user_id: friend } = r
    const day = dayPhrase(date, today)
    const helper = namesOf(s, [r.savior_1_id])
    if (r.status === 'OPEN' && date >= today) {
      if (isWaiting(r)) {
        if (friend !== me) continue
        const text = `${helper} wants to lend you a hand ${day}${onlyIn(r.group_ids)}. Will you accept?`
        add('TODO', { key: `offer:${id}`, icon: '🤝', actorId: r.savior_1_id, at: r.created_at, text, date, offer: r, groups: r.group_ids })
      } else if (friend === me && !r.savior_1_id) {
        if (date > today) continue
        add('TODO', { key: `alone:${id}`, icon: '🙋', text: `Your workout today still needs a helper${onlyIn(r.group_ids)}. If nobody steps in, it's yours to do before ${E.CUTOFF}${orElse}`, date, groups: r.group_ids })
      } else if (friend === me && date <= tomorrow) {
        const done = date === today && helpWillCount(s, r)
        if (finishing && date === today && !done) {
          const text = `${helper} hasn't done your workout yet. Do it yourself before ${E.CUTOFF}${orElseIn(r.group_ids)}`
          add('TODO', { key: `undone:${id}`, icon: '⏰', actorId: r.savior_1_id, text, date, groups: r.group_ids })
        } else {
          const text = done
            ? `${helper} did your workout today. It counts once one of you taps “Mark as helped”, or by itself at ${E.CUTOFF}`
            : `${helper} will do your workout ${day}${onlyIn(r.group_ids)}`
          add('SOON', { key: `helped:${id}:${done ? 'done' : day}`, icon: '🤝', actorId: r.savior_1_id, text, date, groups: r.group_ids })
        }
      } else if (r.savior_1_id === me && date <= tomorrow) {
        const name = namesOf(s, [friend])
        if (date === tomorrow) add('SOON', { key: `promise:${id}`, icon: '🦸', actorId: friend, text: `You're helping ${name} tomorrow, on top of your own workout`, date })
        else if (units >= need && settled) {
          add('SOON', { key: `promise:${id}:done`, icon: '🦸', actorId: friend, text: `You did ${name}'s workout too. Tap “Mark as helped”, or it counts by itself at ${E.CUTOFF}`, date })
        } else if (!finishing) {
          const soFar = units > 0 ? `you're at ${amount(units)} of ${amount(need)} with their workout` : `that makes it ${amount(need)} for you`
          add('TODO', { key: `promise:${id}:today`, icon: '🦸', actorId: friend, text: `You're helping ${name} today: ${soFar}. Finish before ${E.CUTOFF}, or your help doesn't count`, date })
        }
      } else if (asksForHelp(s, r, today)) {
        add('SOON', { key: `asked:${id}`, icon: '🙋', actorId: friend, at: r.created_at, text: `${namesOf(s, [friend])} asked for help ${day}`, date, tab: 'friends', groups: r.group_ids })
      }
    } else if (r.status === 'COMPLETED' && friend === me) {
      const owed = [!r.fb_story_posted && 'Facebook', !r.ig_story_posted && 'Instagram'].filter(Boolean).join(' and ')
      if (owed) add('TODO', { key: `thanks:${id}`, icon: '💙', actorId: r.savior_1_id, text: `Post your thank-you Story for ${helper} on ${owed}`, date })
    }
  }

  // Days that closed without my workout: a skip covers it for now, or it is missed.
  const late = lateDays(s, me, today)
  if (late.length > 0) {
    const ends = E.formatCutoff(E.lateUntil(late[0]))
    const text =
      late.length === 1
        ? `Forgot to log ${dayList(late)}, or did you rest? ${E.skipCostOf(late[0]) === 1 ? 'A skip covers' : 'Your skips cover'} it for now. Log it before ${ends} to get ${E.skipCostOf(late[0]) === 1 ? 'it' : 'them'} back`
        : `Forgot to log ${dayList(late)}, or did you rest? Your skips cover them for now. Log them late to get those back, ${E.formatShortDate(late[0])} before ${ends}`
    add('TODO', { key: `late:${late.join()}`, icon: '👀', text, date: page })
  }
  const owed = owedDays(s, me)
  if (self && owed.length > 0 && self.grace_deadline_date) {
    const [days, it] = [dayList(owed), owed.length > 1 ? 'them' : 'it']
    const yesterday = E.addDays(today, -1)
    const ways = waysOut(s, today, hasChat)
    const grace = self.status === 'GRACE'
    /** The groups that still wait for them: another one can have them saved already. */
    const waiting = playing.filter((g) => owed.some((d) => owedWhere(s, me, d).includes(g)))
    const asking = askableIn(s, yesterday, true)
    const from = playing.length < 2 ? '' : asking.length > 1 ? ' from each group' : ` from ${groupNames(s, asking)}`
    const friend = ways.friend && `${findLogIn(s, me, yesterday)?.save_asked_at ? 'wait for' : 'ask'} a friend${from} to save ${owed.length > 1 ? E.formatShortDate(yesterday) : 'it'}`
    const options = [grace && `log ${it} late if you did ${it}`, ways.skips && 'use a skip', friend].filter((x) => typeof x === 'string')
    const what = orList(options)
    const still = onlyIn(waiting)
    const missed = `You missed ${days}${still && `, and still need saving${still}`}${grace ? '' : `${still ? '. That' : ', and that'} month has no grace period left`}`
    const { out } = cutoffPlan(s, self, today)
    const gone = `you're out${playing.length > 1 && out.length > 0 ? ` of ${groupNames(s, out)}` : ''}`
    const text = what
      ? `${missed}. ${capital(what)}, before ${E.formatCutoff(self.grace_deadline_date)}${out.length > 0 ? `, or ${gone}` : ''}`
      : `${missed}, nor skips or rescues to save it: ${gone} on ${E.formatCutoff(self.grace_deadline_date)}`
    // Another key on the last day, so that it goes out by email once more.
    const lastDay = self.grace_deadline_date <= tomorrow ? 'last:' : ''
    add('TODO', { key: `owed:${lastDay}${owed.join()}`, icon: grace ? '⏳' : '🚨', text, date: page, groups: waiting })
  }

  // A friend's that I can still save.
  for (const p of s.profiles) {
    const missed = savableDay(s, p, today)
    if (!missed || !canBeSaved(s, p.id, missed, today) || whyNoMoreHelping(s, missed)) continue
    const { family, target } = E.missionFor(missed, dayTypeIn(s, p.id, missed))
    const asked = findLogIn(s, p.id, missed)?.save_asked_at
    const what = `missed ${E.formatShortDate(missed)} (${E.targetText(family, target)})`
    const text = asked ? `${p.display_name} asks you to save their ${what} today, before ${E.CUTOFF}` : `${p.display_name} ${what}. You can save it today, before ${E.CUTOFF}`
    add('SOON', { key: `save:${p.id}:${missed}:${asked ? 'asked' : 'all'}`, icon: '🛟', actorId: p.id, text, date: page, tab: 'friends', groups: helpGroups(s, p.id, me, missed, true) })
  }

  const rests = scheduledSkips(s, me, today)
  for (const x of rests) {
    if (E.diffDays(today, x.date) > SHORT_SKIP_DAYS) continue
    // Friends do that day's workout for me, in every group: that comes before the rest.
    if (uncoveredIn(s, me, x.date).length === 0) continue
    if (x.affordable) {
      if (x.date === tomorrow) add('SOON', { key: `rest:${x.date}`, icon: '😴', text: `Rest day tomorrow, as you planned. It uses ${skipSpendText(x)}`, date: x.date })
    } else {
      const text = `You're ${plural(x.short, 'skip')} short for your rest day ${dayPhrase(x.date, today)}. Without ${x.short === 1 ? 'it' : 'them'} you have to work out`
      add('TODO', { key: `short:${x.date}`, icon: '⚠️', text, date: x.date })
    }
  }

  // PICTURE/VIDEO OFF: earlier days without one, and a streak about to reach a milestone.
  // if (hasChat) {
  //   const older = daysWithoutVideo(s, today)
  //   if (older.length > 0) {
  //     add('TODO', { key: `videos:${older.join()}`, icon: '📹', text: `No GC picture/video yet for ${dayList(older)}. Send it and tick it off to keep your streak`, date: older[older.length - 1] })
  //   }
  //   const streak = (s.profiles.find((p) => p.id === me)?.videos.streak ?? 0) + 1
  //   if (E.isInChallenge(today) && !log?.video_posted && STREAK_MILESTONES.includes(streak)) {
  //     add('SOON', { key: `streak:${today}`, icon: '🔥', text: `Today's GC picture/video makes it ${streak} verified days in a row`, date: today })
  //   }
  // }
  // A rest day I'm short for has its own reminder.
  const short = rests.some((x) => x.date === today && !x.affordable)
  const pulled = log?.skip_planned && !short && (ending === 'MISSED' || ending === 'OUT') // it pays for a missed day tonight
  const open = started && !settled && log?.status !== 'MISSED' && !short
  const standing = groupDays(s, me, today)
  const nobodyIn = standing.filter((x) => x.state === 'OPEN').map((x) => x.group.id)
  // In the evening the reminder to finish says so.
  if (hasChat && !evening && ending === 'MISSED' && open && nobodyIn.length > 0) {
    const why = pulled
      ? 'Your rest day today goes to a day you missed, so today would be missed too'
      : rests.some((x) => x.affordable)
        ? 'Your skips are set aside for rest days, so none covers today'
        : 'You have no skips left to cover today'
    add('TODO', { key: `sos:${today}`, icon: '🆘', text: `${why}. Work out or ask for help${onlyIn(nobodyIn)} before ${E.CUTOFF}`, date: today, groups: nobodyIn })
  }
  if (evening && E.isInChallenge(today) && log?.status !== 'MISSED') {
    if (settled || ending === 'REST') {
      // PICTURE/VIDEO OFF: today's.
      // if (hasChat && !log?.video_posted) {
      //   add('TODO', { key: `video:${today}`, icon: '📹', text: `${settled ? 'Your day is done' : "You're resting today"}. You can still send your GC picture/video before ${E.CUTOFF}`, date: today })
      // }
    } else if (open && (!hasChat || standing.some((x) => x.state === 'OPEN' || x.state === 'OFFER'))) {
      const covered = standing.filter((x) => x.state === 'HELPER' || x.state === 'SAVED').map((x) => x.group.id)
      const friends = promised > 0 ? namesOf(s, s.rescues.filter((r) => r.status === 'OPEN' && r.accepted_at && r.request_date === today && r.savior_1_id === me).map((r) => r.target_user_id)) : ''
      const soFar =
        units > 0
          ? `You're at ${amount(units)} of ${amount(need)} today${friends && `, with the workout of ${friends}`}`
          : pulled
            ? `Your rest day today goes to a day you missed, so there is a workout to do: ${E.targetText(mission.family, mission.target)}`
            : `Today's workout isn't done yet: ${E.targetText(mission.family, mission.target)}`
      // Ticked is not done: it takes FINISHED.
      const text =
        units >= need && !log?.skip_planned
          ? `You've ticked all of today's workout. Done it? Tap FINISHED before ${E.CUTOFF}${orElse}`
          : `${covered.length > 0 ? `A friend's help counts only${inGroups(s, covered)}. ` : ''}${soFar}. Finish${hasChat && ending === 'MISSED' && !friends ? ' or ask for help' : ''} before ${E.CUTOFF}${orElse}${friends && (orElse ? ', and your help doesn\'t count' : ', or your help doesn\'t count')}`
      add('TODO', { key: `finish:${today}`, icon: '⏰', text, date: today })
    }
    // Friends who would miss the day, with nobody on it yet.
    const atRisk = s.profiles.filter((p) => {
      if (p.id === me || badgeFor(s, p, today, today) !== 'SOS') return false
      // Where somebody could still step in.
      const open = groupDays(s, p.id, today).filter((x) => x.state === 'OPEN' || x.state === 'ASKED')
      return open.length > 0 && !rescuesFor(s, p.id, today).some((r) => isInvolved(r, me))
    })
    if (atRisk.length > 0) {
      const ids = atRisk.map((p) => p.id)
      const [isnt, has] = ids.length > 1 ? ["aren't", 'have'] : ["isn't", 'has']
      const text = `${namesOf(s, ids)} ${isnt} done today and ${has} no free skips to cover it. Give them a nudge or a hand before ${E.CUTOFF}`
      add('SOON', { key: `nudge:${today}:${ids.join()}`, icon: '📣', actorId: ids[0], about: ids, text, date: today, tab: 'friends' })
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

/** What can still save my missed days besides logging them late: enough skips for one of them (all rest days counted), and a friend. */
export function waysOut(s: Snapshot, today: E.ISODate, hasChat: boolean): { skips: boolean; friend: boolean } {
  const owed = owedDays(s, s.meId)
  const yesterday = E.addDays(today, -1)
  return {
    skips: owed.some((d) => {
      const funds = fundsFor(s, s.meId, today, d)
      return E.payForMissed(funds, funds.rests.map((x) => x.date)).affordable
    }),
    friend: hasChat && owed.includes(yesterday) && canBeSaved(s, s.meId, yesterday, today),
  }
}

/** Big days: a week, 3 days and a day ahead, and on the day itself. */
function bigDays(s: Snapshot, today: E.ISODate, hasFriends: boolean): Reminder[] {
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
    const { family, target } = missionIn(s, s.meId, date)
    return E.targetText(family, target)
  }

  add('start', '🚀', E.CHALLENGE_START, (when) => `The challenge starts ${when} with ${targetOn(E.CHALLENGE_START)}`)
  for (const doy of E.SPECIAL_EVENT_DAYS) {
    add(`special:${doy}`, '⭐', E.dateFromDayOfYear(doy), (when) => `Day ${doy} Special Event ${when}: ${doy} push-ups for +${E.SPECIAL_EVENT_BONUS} reserved skips`)
  }
  if (today > E.CHALLENGE_END && hasFriends && today < E.addDays(E.RESULTS_FINAL, 14)) {
    const final = today >= E.RESULTS_FINAL
    const text = final
      ? 'The results are final. Congratulations to the winners! See who came in first'
      : `The challenge is over! See who won. The last days can still be logged late until ${E.formatCutoff(E.RESULTS_FINAL)}`
    items.push({ section: 'SOON', key: `results:${final ? 'final' : 'first'}`, icon: '🏁', text, tab: 'today' })
  }
  if (!E.isInChallenge(today)) return items

  for (const boss of E.monthDates(today).filter(E.isBossDay)) {
    const name = boss === E.CHALLENGE_END ? 'Final Boss Day' : 'Boss Day'
    add(`boss:${boss}`, '🔒', boss, (when) => `${name} ${when}: ${targetOn(boss)}. Resting costs ${E.BOSS_SKIP_COST} skips`)
  }
  if (today.endsWith('-01') && today !== E.CHALLENGE_START && stillIn(s, s.meId)) {
    // There is no reserved one for whoever joined on the 1st, but too late to start on it.
    const wallet = s.wallets.find((x) => x.user_id === s.meId && x.year_month === E.yearMonthOf(today))
    const reserved = wallet && !wallet.banked_granted ? '' : ` and +${E.BANKED_SKIPS_PER_MONTH} reserved`
    const text = `${monthName(today)} is here: ${E.EXPIRING_SKIPS_PER_MONTH} new expiring skips${reserved}. It starts with ${targetOn(today)}`
    items.push({ section: 'SOON', key: `month:${today}`, icon: '🗓️', text, date: today, tab: 'today' })
  }
  return items
}

/** News about who is in a group, which is about that group only. */
const GROUP_NEWS = new Set<AppNotification['kind']>(['MEMBER_JOINED', 'MEMBER_LEFT', 'NEW_OWNER'])

/**
 * Everything in my bell: what needs me first, then what's coming up, then the news. My workouts are the same in all my groups, so everything is in here once,
 * with the groups it counts for. `seen` holds the keys of reminders I have already looked at. From 9:00 PM on (`evening`)
 * it also reminds me of what isn't done yet today.
 */
export function bellItems(w: World, today: E.ISODate, seen: ReadonlySet<string>, evening: boolean): BellItem[] {
  const s = scopeToMates(w)
  if (!s) return []
  const groups = myGroups(w)
  const mine = groups.map((g) => g.id)
  const groupsOf = (ids: readonly (string | null | undefined)[]) => {
    const friends = ids.filter((id) => id && id !== w.meId)
    return friends.length === 0 ? mine : mine.filter((g) => friends.some((id) => groupsWith(w, id!).some((x) => x.id === g)))
  }
  // What is only about me counts where I am still in.
  const gone = new Set(outOf(s).map((g) => g.id))
  const remind = ({ about, groups: where, ...x }: Reminder, groupIds = where ? mine.filter((g) => where.includes(g)) : groupsOf(about ?? [x.actorId]).filter((g) => x.actorId || !gone.has(g))): BellItem => ({ ...x, groupIds, unread: x.section === 'TODO' || !seen.has(x.key) })
  const items: BellItem[] = []
  // Out of every group: nothing left to do.
  if (stillIn(s, w.meId)) {
    items.push(...remindersIn(s, today, groups.length > 0, evening).map((x) => remind(x)))
    for (const r of declinedOffers(s, w.meId, today)) {
      items.push({
        key: `no:${r.id}`,
        section: 'NEWS',
        icon: '🙅',
        text: `You said no thanks to ${namesOf(s, [r.savior_1_id])}'s help ${dayPhrase(r.request_date, today)}`,
        actorId: r.savior_1_id,
        at: r.declined_at ?? undefined,
        unread: false,
        groupIds: groupsOf([r.savior_1_id]),
        tab: 'today',
        date: r.request_date,
        offer: r,
      })
    }
  }
  items.push(...bigDays(s, today, groups.length > 0).map((x) => remind(x, [])))
  for (const n of w.notifications) {
    const news = newsOf(s, n, today, w.notifications)
    if (!news) continue
    items.push({
      tab: 'friends',
      at: n.created_at,
      key: `n${n.id}`,
      ...news,
      section: 'NEWS',
      actorId: n.actor_id,
      // My own yes to an offer isn't news to me.
      unread: !n.read_at && n.kind !== 'HELP_OFFER',
      groupIds: n.kind === 'REMOVED' ? [] : GROUP_NEWS.has(n.kind) ? mine.filter((g) => g === n.group_id) : n.detail?.groups ? mine.filter((g) => n.detail!.groups!.includes(g)) : groupsOf([n.actor_id]),
      date: n.log_date ?? undefined,
    })
  }
  const order = { TODO: 0, SOON: 1, NEWS: 2 }
  const newestFirst = (a: BellItem, b: BellItem) => Date.parse(b.at ?? '') - Date.parse(a.at ?? '')
  return items.sort((a, b) => order[a.section] - order[b.section] || (a.section === 'NEWS' ? newestFirst(a, b) : 0))
}

/** The groups an item counts for, in words, when I am in more than one. */
export const itemGroups = (x: BellItem, groups: World['groups']): string =>
  groups.length > 1 ? nameList(groups.filter((g) => x.groupIds.includes(g.id)).map((g) => `${g.emoji} ${g.name}`)) : ''

/** "now", "5m", "3h", "2d", then the date. */
export function timeAgo(at: string, nowMs: number): string {
  const min = Math.floor((nowMs - Date.parse(at)) / 60_000)
  if (min < 1) return 'now'
  if (min < 60) return `${min}m`
  if (min < 24 * 60) return `${Math.floor(min / 60)}h`
  if (min < 7 * 24 * 60) return `${Math.floor(min / (24 * 60))}d`
  return E.formatShortDate(E.manilaDate(Date.parse(at)))
}
