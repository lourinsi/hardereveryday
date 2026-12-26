/**
 * What the bell shows. Things that happened are stored, one row per person told (see he_notify in
 * supabase/schema.sql). What only follows from the date is worked out here each time, so it needs no
 * server job and goes away by itself once it's done.
 */
import * as E from './harderEveryday'
import {
  cutoffPlan,
  daysWithoutVideo,
  declinedOffers,
  findLogIn,
  hasAllHelpers,
  helpersOf,
  isWaiting,
  monthSkips,
  myGroups,
  owedDays,
  perfectMonth,
  personalSpace,
  rescueForTarget,
  rescuesReceived,
  savableDay,
  scopeToGroup,
  skipsUsedText,
  stillIn,
  walletOf,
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
  }
}

type Reminder = Omit<BellItem, 'groupId' | 'unread'>

/** What needs me in one group: offers to answer, promises to keep, videos and thank-yous still owed, skips about to expire. */
function remindersIn(s: Snapshot, today: E.ISODate, hasChat: boolean): Reminder[] {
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
  if (hasChat) {
    const older = daysWithoutVideo(s, today)
    if (older.length > 0) {
      add('TODO', { key: 'videos', icon: '📹', text: `No GC video yet for ${dayList(older)}. Send it and tick it off to keep your streak`, date: older[older.length - 1] })
    }
    const settled = E.isSettledStatus(log?.status)
    if (log && !log.video_posted && (settled || log.skip_planned)) {
      add('TODO', { key: `video:${today}`, icon: '📹', text: `${settled ? 'Your day is done' : "You're resting today"}. Send your GC video before ${E.CUTOFF}`, date: today })
    }
    const wallet = walletOf(s, me, today)
    if (E.isInChallenge(today) && !settled && log?.status !== 'MISSED' && wallet.hasWallet && !E.canAffordSkip(today, wallet) && !rescueForTarget(s, me, today)) {
      add('TODO', { key: `sos:${today}`, icon: '🆘', text: `You don't have the skips to rest today. Work out or ask for help before ${E.CUTOFF}`, date: today })
    }
  }

  // The last days of the month: what is about to pay off, or to run out.
  if (E.isInChallenge(today)) {
    const left = E.monthDates(today).filter((d) => d >= today)
    const open = left.filter((d) => !E.isSettledStatus(findLogIn(s, me, d)?.status)).length
    const { free } = monthSkips(s, me, today, today)
    if (left.length <= 5 && open > 0) {
      if (perfectMonth(s, me, today, today) === 'ON_TRACK') {
        const text = `${plural(open, 'workout')} to go for a perfect ${monthName(today)}: +${E.PERFECT_MONTH_BONUS} reserved skip if you don't rest`
        add('SOON', { key: `perfect:${E.yearMonthOf(today)}`, icon: '🏅', text, date: today })
      } else if (free > 0) {
        const text = `${plural(free, 'expiring skip')} left. ${free === 1 ? 'It is' : 'They are'} gone after ${E.formatShortDate(left[left.length - 1])}`
        add('SOON', { key: `expiring:${E.yearMonthOf(today)}`, icon: '⏳', text, date: today })
      }
    }
  }
  return items
}

/** Big days ahead. They are the same in every group, so they are listed once. */
function bigDays(s: Snapshot, today: E.ISODate): Reminder[] {
  const items: Reminder[] = []
  /** From `lead` days before. Shown again on the day itself, even if you saw it coming. */
  const add = (id: string, icon: string, date: E.ISODate, lead: number, text: (day: string) => string) => {
    const wait = E.diffDays(today, date)
    if (wait < 0 || wait > lead) return
    items.push({ section: 'SOON', key: `${id}:${wait === 0 ? 'today' : 'soon'}`, icon, text: text(dayPhrase(date, today)), date, tab: 'today' })
  }
  const first = E.missionFor(E.CHALLENGE_START)
  if (today < E.CHALLENGE_START) add('start', '🚀', E.CHALLENGE_START, 3, (day) => `The challenge starts ${day} with ${E.targetText(first.family, first.target)}`)
  for (const doy of E.SPECIAL_EVENT_DAYS) {
    const date = E.dateFromDayOfYear(doy)
    if (E.isSettledStatus(findLogIn(s, s.meId, date)?.status)) continue
    add(`special:${doy}`, '⭐', date, 3, (day) => `Day ${doy} Special Event ${day}: ${doy} push-ups for +${E.SPECIAL_EVENT_BONUS} reserved skips`)
  }
  const boss = E.isInChallenge(today) && E.monthDates(today).find((d) => E.isBossDay(d))
  if (boss) {
    const { family, target } = E.missionFor(boss)
    add(`boss:${boss}`, '🔒', boss, 2, (day) => `Boss Days start ${day} with ${E.targetText(family, target)}. Resting costs ${E.BOSS_SKIP_COST} skips a day`)
  }
  return items
}

/**
 * Everything in my bell: what needs me first, then what's coming up, then the news. `activeGroupId` is
 * the game on screen, and `seen` holds the keys of reminders I have already looked at.
 */
export function bellItems(w: World, today: E.ISODate, activeGroupId: string, seen: ReadonlySet<string>): BellItem[] {
  const groups = myGroups(w)
  const games = groups.length > 0 ? groups : [personalSpace(w)].filter((g) => g !== undefined)
  const snapshots = new Map(games.map((g) => [g.id, scopeToGroup(w, g.id)]))
  const remind = (x: Reminder, groupId?: string): BellItem => {
    const key = groupId ? `${groupId}:${x.key}` : x.key
    return { ...x, key, groupId, unread: x.section === 'TODO' || !seen.has(key) }
  }
  const items: BellItem[] = []
  for (const g of games) {
    const s = snapshots.get(g.id)!
    // Out of that game: nothing left to do in it.
    if (!stillIn(s, w.meId)) continue
    items.push(...remindersIn(s, today, !g.personal_of).map((x) => remind(x, g.id)))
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
