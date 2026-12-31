/**
 * What the bell shows. Things that happened are stored, one row per person told (see he_notify in
 * supabase/schema.sql). What only follows from the date is worked out here each time, so it needs no
 * server job and goes away by itself once it's done.
 */
import * as E from './harderEveryday'
import {
  asksForHelp,
  badgeFor,
  canBeSaved,
  cutoffPlan,
  // PICTURE/VIDEO OFF: daysWithoutVideo,
  declinedOffers,
  endingOf,
  findLogIn,
  fundsFor,
  hasAllHelpers,
  dayTypeIn,
  isBeforeStart,
  helpWillCount,
  helpersOf,
  isInvolved,
  isOpenLate,
  isWaiting,
  lateDays,
  missionIn,
  missionOfLog,
  monthSkips,
  myGroups,
  owedDays,
  perfectMonth,
  personalSpace,
  rescueForTarget,
  reservedLoadOf,
  savableDay,
  scheduledSkips,
  scopeToGroup,
  skipSpendText,
  skipsUsedText,
  stillIn,
  unitsOfLog,
  workedOut,
} from './selectors'
import type { AppNotification, BellSection, DailyLog, RescueRequest, Snapshot, World } from './types'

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

/** "Apr 11", "Apr 11 and Apr 12", "Apr 11, Apr 12 and 3 more". Twin of he_day_list. */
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
function newsOf(s: Snapshot, n: AppNotification, today: E.ISODate, all: readonly AppNotification[]): Pick<BellItem, 'icon' | 'text' | 'at' | 'offer'> & { tab?: BellItem['tab']; key?: string } | null {
  const who = namesOf(s, [n.actor_id ?? ''])
  const mine = n.actor_id === s.meId
  const date = n.log_date ?? today
  const day = dayPhrase(date, today)
  const short = E.formatShortDate(date)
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
    case 'HELP_ASKED': {
      // While I can still help, it is among the reminders: those stay, however much news comes after them. It keeps that
      // one's key, so it isn't emailed again as news once it is over.
      if (n.request_id) return r && asksForHelp(s, r, today) ? null : { key: `${n.group_id}:asked:${n.request_id}`, icon: '🙋', text: `${who} asked for help ${day}` }
      // To save a missed day: the same.
      const friend = s.profiles.find((p) => p.id === n.actor_id)
      if (friend && savableDay(s, friend, today) === date && canBeSaved(s, friend.id, date, today)) return null
      return { key: `${n.group_id}:save:${n.actor_id}:${date}:asked`, icon: '🛟', text: `${who} asked you to save their missed ${short}` }
    }
    case 'HELP_JOINED':
      if (r?.late) return { icon: '🤝', text: `${who} did the other half of ${namesOf(s, [r.target_user_id])}'s missed ${short}`, tab: 'today' }
      if (forMe) return isWaiting(r) || r.status === 'CANCELLED' ? null : { icon: '🤝', text: `${who} is helping you ${day}`, tab: 'today' }
      return { icon: '🤝', text: `${who} joined in to help ${r ? namesOf(s, [r.target_user_id]) : 'your friend'} ${day}`, tab: 'today' }
    case 'HELP_LEFT':
      return { icon: '💨', text: `${who} can't help${forMe ? ' you' : ''} ${day} any more`, tab: 'today' }
    case 'HELP_CANCELLED':
      return { icon: '👌', text: `${who} doesn't need help ${day} any more` }
    case 'HELP_DONE':
      return { icon: '🎉', text: `${r ? namesOf(s, helpersOf(r)) : who} did your workout ${day}`, tab: 'today' }
    case 'HELP_COUNTED':
      return { icon: '🎉', text: `Your co-op for ${who} ${day} counted. They pick who gets the ${E.rescueRewardText(date)}` }
    case 'HELP_EXPIRED':
      if (r?.late) return { icon: '⌛', text: `Nobody did the other half of ${who}'s missed ${short}, so it wasn't saved` }
      if (r && !r.accepted_at) return { icon: '⌛', text: `${who} didn't answer your offer to help ${day} in time` }
      return { icon: '⌛', text: `Your help for ${who} ${day} wasn't finished by ${E.CUTOFF}, so it didn't count` }
    case 'HELP_FAILED':
      return { icon: '⌛', text: `The help ${r ? namesOf(s, helpersOf(r)) : who} promised you ${day} wasn't finished by ${E.CUTOFF}, so it didn't count`, tab: 'today' }
    case 'HELP_SKIP':
      return {
        icon: '🪙',
        text:
          r?.mode === 'SOLO'
            ? `Your help for ${who} ${day} counted: ${E.rescueRewardText(date)}`
            : `${who} gave you the ${E.rescueRewardText(date)} for helping ${day}`,
        tab: 'today',
      }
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
    case 'RESCUED':
      return { icon: '🦸', text: `${r ? namesOf(s, helpersOf(r)) : who} saved your missed ${short}!`, tab: 'today' }
    case 'ELIMINATED':
      return { icon: '🍕', text: mine ? "You're out, and you owe the group libre food" : `${who} is out and owes the group libre food` }
    case 'REINSTATED':
      return { icon: '💪', text: mine ? "You're back in the game, as Revived!" : `${who} is back in the game, as Revived` }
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

type Reminder = Omit<BellItem, 'groupId' | 'unread'>

/** Another group where someone worked out today: that counts here as well once the day closes. */
type DoneIn = (userId: string) => { name: string; log: DailyLog } | undefined

/**
 * What needs me in one group: days I missed, offers to answer, friends who ask for help, promises to keep and
 * thank-yous still owed, skips about to expire. In the `evening` also what isn't done yet today, by how the day would end
 * (endingOf).
 */
function remindersIn(s: Snapshot, today: E.ISODate, hasChat: boolean, evening: boolean, doneIn: DoneIn): Reminder[] {
  const items: Reminder[] = []
  const add = (section: 'TODO' | 'SOON', x: Omit<Reminder, 'section' | 'tab'> & { tab?: BellItem['tab'] }) => items.push({ tab: 'today', ...x, section })
  const me = s.meId
  const tomorrow = E.addDays(today, 1)
  /** Where missed days are sorted out: today's page, or in January 2028 the last one. */
  const page = E.clampToChallenge(today)
  const log = findLogIn(s, me, today)
  const settled = E.isSettledStatus(log?.status)
  const elsewhere = doneIn(me)
  const self = s.profiles.find((p) => p.id === me)
  /** Whoever joins after 9:00 PM starts when the next day opens: the one about to close asks nothing of them. */
  const started = !!self && !isBeforeStart(self, today)
  const ending = started && E.isInChallenge(today) ? endingOf(s, self, today) : null
  /** What it comes to if today stays as it is, for the end of a sentence. */
  const orElse = ending === 'SKIP' ? `, or it uses up ${plural(E.skipCostOf(today), 'skip')}` : ending === 'MISSED' ? ", or it's a missed day" : ''
  // My workout today, here or in the other group, with the load I promised friends on top.
  const promised = reservedLoadOf(s, me, today)
  const work = elsewhere?.log ?? log
  const mission = work ? missionOfLog(work) : missionIn(s, me, today)
  const units = work ? unitsOfLog(work) : 0
  const need = E.finishNeed(mission, (log?.rescue_carry_units ?? 0) + promised)
  const amount = (n: number) => E.formatUnits(mission.family, n)
  /** The evening's word on an unfinished workout covers the friends I promised to help too. */
  const finishing = evening && !settled && !elsewhere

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
        if (date > today || elsewhere) continue
        const text = `Your workout today still needs ${r.savior_1_id ? 'a second helper' : 'a helper'}. If nobody steps in, it's yours to do before ${E.CUTOFF}${orElse}`
        add('TODO', { key: `alone:${id}`, icon: '🙋', text, date })
      } else if (friend === me && date <= tomorrow) {
        const done = date === today && helpWillCount(s, r, (id) => doneIn(id)?.log)
        if (finishing && date === today && !done) {
          const text = `${helpers} ${r.savior_2_id ? "haven't" : "hasn't"} done your workout yet. Do it yourself before ${E.CUTOFF}${orElse}`
          add('TODO', { key: `undone:${id}`, icon: '⏰', actorId: r.savior_1_id, text, date })
        } else {
          const text = done
            ? `${helpers} did your workout today. It counts once one of you taps “Mark as helped”, or by itself at ${E.CUTOFF}`
            : `${helpers} will do your workout ${day}`
          add('SOON', { key: `helped:${id}:${done ? 'done' : day}`, icon: '🤝', actorId: r.savior_1_id, text, date })
        }
      } else if (helpersOf(r).includes(me) && date <= tomorrow) {
        const name = namesOf(s, [friend])
        if (!hasAllHelpers(r)) add('TODO', { key: `partner:${id}:${day}`, icon: '🙋', actorId: friend, text: `Your co-op for ${name} ${day} still needs a second helper`, date })
        else if (date === tomorrow) add('SOON', { key: `promise:${id}`, icon: '🦸', actorId: friend, text: `You're helping ${name} tomorrow, on top of your own workout`, date })
        else if (units >= need && (settled || elsewhere)) {
          const text = `You did ${name}'s workout too${elsewhere ? `, in ${elsewhere.name}. It` : '. Tap “Mark as helped”, or it'} counts by itself at ${E.CUTOFF}`
          add('SOON', { key: `promise:${id}:done`, icon: '🦸', actorId: friend, text, date })
        } else if (!finishing) {
          const soFar = units > 0 ? `you're at ${amount(units)} of ${amount(need)} with their workout` : `that makes it ${amount(need)} for you`
          add('TODO', { key: `promise:${id}:today`, icon: '🦸', actorId: friend, text: `You're helping ${name} today: ${soFar}. Finish before ${E.CUTOFF}, or your help doesn't count`, date })
        }
      } else if (asksForHelp(s, r, today)) {
        const text = `${namesOf(s, [friend])} asked for help ${day}${r.savior_1_id ? ' and still needs a second helper' : ''}`
        add('SOON', { key: `asked:${id}`, icon: '🙋', actorId: friend, at: r.created_at, text, date, tab: 'friends' })
      }
    } else if (r.status === 'COMPLETED' && friend === me) {
      if (r.mode === 'COOP' && !r.skip_recipient_id) {
        add('TODO', { key: `pick:${id}`, icon: '🪙', text: `Pick who gets the ${E.rescueRewardText(date)} for helping you ${day}: ${helpers}`, date })
      }
      const owed = [!r.fb_story_posted && 'Facebook', !r.ig_story_posted && 'Instagram'].filter(Boolean).join(' and ')
      if (owed) add('TODO', { key: `thanks:${id}`, icon: '💙', actorId: r.savior_1_id, text: `Post your thank-you Story for ${helpers} on ${owed}`, date })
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
    const friend = ways.friend && `${findLogIn(s, me, yesterday)?.save_asked_at ? 'wait for' : 'ask'} a friend to save ${owed.length > 1 ? E.formatShortDate(yesterday) : 'it'}`
    const options = [grace && `log ${it} late if you did ${it}`, ways.skips && 'use a skip', friend].filter((x) => typeof x === 'string')
    const what = orList(options)
    const missed = `You missed ${days}${grace ? '' : ', and that month has no grace period left'}`
    const text = what
      ? `${missed}. ${capital(what)}, before ${E.formatCutoff(self.grace_deadline_date)}${cutoffPlan(s, self, today) ? '' : ", or you're out"}`
      : `${missed}, nor skips or rescues to save it: you're out on ${E.formatCutoff(self.grace_deadline_date)}`
    // Another key on the last day, so that it goes out by email once more.
    const lastDay = self.grace_deadline_date <= tomorrow ? 'last:' : ''
    add('TODO', { key: `owed:${lastDay}${owed.join()}`, icon: grace ? '⏳' : '🚨', text, date: page })
  }

  // A friend's that I can still save.
  for (const p of s.profiles) {
    const missed = savableDay(s, p, today)
    if (!missed || !canBeSaved(s, p.id, missed, today)) continue
    const half = rescueForTarget(s, p.id, missed)
    const short = E.formatShortDate(missed)
    if (half && half.savior_1_id === me) {
      const text = `Your half of ${p.display_name}'s missed ${short} is done. A second friend has to do the rest before ${E.CUTOFF}`
      add('SOON', { key: `half:${half.id}`, icon: '🙋', actorId: p.id, text, date: page, tab: 'friends' })
    } else {
      const { family, target } = E.missionFor(missed, dayTypeIn(s, p.id, missed))
      const asked = findLogIn(s, p.id, missed)?.save_asked_at
      const text = half
        ? `${p.display_name}'s missed ${short} still needs a second friend for the other half, before ${E.CUTOFF}`
        : asked
          ? `${p.display_name} asks you to save their missed ${short} (${E.targetText(family, target)}) today, before ${E.CUTOFF}`
          : `${p.display_name} missed ${short} (${E.targetText(family, target)}). You can save it today, before ${E.CUTOFF}`
      add('SOON', { key: `save:${p.id}:${missed}:${half ? 'half' : asked ? 'asked' : 'all'}`, icon: '🛟', actorId: p.id, text, date: page, tab: 'friends' })
    }
  }

  const rests = scheduledSkips(s, me, today)
  for (const x of rests) {
    if (E.diffDays(today, x.date) > SHORT_SKIP_DAYS || (x.date === today && elsewhere)) continue
    // Friends do that day's workout for me: that comes before the rest.
    const help = rescueForTarget(s, me, x.date)
    if (help?.accepted_at && hasAllHelpers(help)) continue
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
  const open = started && !settled && log?.status !== 'MISSED' && !elsewhere && !short
  // In the evening the reminder to finish says so.
  if (hasChat && !evening && ending === 'MISSED' && open && !rescueForTarget(s, me, today)) {
    const why = pulled
      ? 'Your rest day today goes to a day you missed, so today would be missed too'
      : rests.some((x) => x.affordable)
        ? 'Your skips are set aside for rest days, so none covers today'
        : 'You have no skips left to cover today'
    add('TODO', { key: `sos:${today}`, icon: '🆘', text: `${why}. Work out or ask for help before ${E.CUTOFF}`, date: today })
  }
  if (evening && E.isInChallenge(today) && log?.status !== 'MISSED') {
    if (settled || (ending === 'REST' && !elsewhere)) {
      // PICTURE/VIDEO OFF: today's.
      // if (hasChat && !log?.video_posted) {
      //   add('TODO', { key: `video:${today}`, icon: '📹', text: `${settled ? 'Your day is done' : "You're resting today"}. You can still send your GC picture/video before ${E.CUTOFF}`, date: today })
      // }
    } else if (elsewhere) {
      // It counts here by itself at the cutoff. PICTURE/VIDEO OFF: this group's chat gets its own.
      // if (hasChat) {
      //   add('TODO', { key: `count:${today}`, icon: '📹', text: `You already worked out in ${elsewhere.name}. Count it here too, and send this group its own GC picture/video if you like`, date: today })
      // }
    } else if (open && !rescueForTarget(s, me, today)?.accepted_at) {
      const friends = promised > 0 ? namesOf(s, s.rescues.filter((r) => r.status === 'OPEN' && r.accepted_at && r.request_date === today && helpersOf(r).includes(me)).map((r) => r.target_user_id)) : ''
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
          : `${soFar}. Finish${hasChat && ending === 'MISSED' && !friends ? ' or ask for help' : ''} before ${E.CUTOFF}${orElse}${friends && (orElse ? ', and your help doesn\'t count' : ', or your help doesn\'t count')}`
      add('TODO', { key: `finish:${today}`, icon: '⏰', text, date: today })
    }
    // Friends who would miss the day, with nobody on it yet.
    const atRisk = s.profiles.filter((p) => {
      const r = rescueForTarget(s, p.id, today)
      const covered = r && (hasAllHelpers(r) || isInvolved(r, me))
      return p.id !== me && badgeFor(s, p, today, today) === 'SOS' && !covered && !doneIn(p.id)
    })
    if (atRisk.length > 0) {
      const ids = atRisk.map((p) => p.id)
      const [isnt, has] = ids.length > 1 ? ["aren't", 'have'] : ["isn't", 'has']
      const text = `${namesOf(s, ids)} ${isnt} done today and ${has} no free skips to cover it. Give them a nudge or a hand before ${E.CUTOFF}`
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
    const { family, target } = missionIn(s, s.meId, date)
    return E.targetText(family, target)
  }

  add('start', '🚀', E.CHALLENGE_START, (when) => `The challenge starts ${when} with ${targetOn(E.CHALLENGE_START)}`)
  for (const doy of E.SPECIAL_EVENT_DAYS) {
    add(`special:${doy}`, '⭐', E.dateFromDayOfYear(doy), (when) => `Day ${doy} Special Event ${when}: ${doy} push-ups for +${E.SPECIAL_EVENT_BONUS} reserved skips`)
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
    const doneIn: DoneIn = (userId) =>
      games
        .filter((x) => x.id !== g.id)
        .flatMap(({ id, name }) => worked.filter((l) => l.user_id === userId && l.group_id === id).map((log) => ({ name, log })))[0]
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
    // Being removed from a group is told in "Just me", also while that isn't played.
    const removed = n.kind === 'REMOVED'
    const s = snapshots.get(n.group_id) ?? (removed ? scopeToGroup(w, n.group_id) : undefined)
    const news = s && newsOf(s, n, today, w.notifications)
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
      groupId: removed ? undefined : n.group_id,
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
