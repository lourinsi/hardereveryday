import { useState } from 'react'
import { cx } from '../lib/cx'
import type { ISODate } from '../lib/harderEveryday'
import { findLogIn } from '../lib/selectors'
import { COMMENT_MAX, type Profile } from '../lib/types'
import { useApp } from '../state/appContext'
import { ChunkyButton } from './ui'

/** A comment as typed, line breaks included, with its web links clickable. */
export function CommentText({ text, className }: { text: string; className?: string }) {
  return (
    <p className={cx('break-words whitespace-pre-wrap', className)}>
      {text.split(/(https?:\/\/[^\s<>"]*[^\s<>".,!?;:)\]}'])/gi).map((part, i) =>
        i % 2 === 1 ? (
          <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="text-sky-ink underline">
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </p>
  )
}

/** The day's free text box: why I skipped, how it felt, a PR, a link. Mine can be edited on any day; a friend's is read-only. */
export function DayComment({ date, person }: { date: ISODate; person: Profile }) {
  const { snapshot, me, activeGroup, groups, backend, run, busy, guest } = useApp()
  const saved = findLogIn(snapshot, person.id, date)?.comment ?? ''
  /** What I'm typing; null while just reading. */
  const [draft, setDraft] = useState<string | null>(null)
  const isMe = person.id === me.id
  if (!isMe && !saved) return null

  const editing = isMe && (draft !== null || !saved)
  const text = (draft ?? saved).trim()
  const save = async () => {
    const done = await run(
      () => backend.setDayComment(snapshot.groupId, date, text).then(() => true),
      text ? (guest ? 'Comment updated 💬' : 'Comment saved 💬') : 'Comment removed',
    )
    if (done) setDraft(null)
  }
  return (
    <section aria-label="Comment" className="card space-y-2 p-4">
      <h3 className="font-display text-lg font-semibold">💬 {isMe ? 'Your comment' : `${person.display_name}'s comment`}</h3>
      {editing ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <textarea
            aria-label="Your comment for this day"
            value={draft ?? saved}
            rows={3}
            maxLength={COMMENT_MAX}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Anything about this day: why you skipped, how you felt, a PR, a link to your photo or video…"
            className="block w-full resize-y rounded-xl border-2 border-line-strong bg-white px-3 py-2 text-base font-semibold"
          />
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-auto text-xs font-bold text-ink-soft">
              {guest ? 'Anyone using this browser can see it.' : activeGroup ? `Everyone in ${groups.length > 1 ? 'your groups' : activeGroup.name} can see it.` : 'Only you can see it.'}
            </span>
            {saved && (
              <ChunkyButton tone="white" size="sm" onClick={() => setDraft(null)}>
                Cancel
              </ChunkyButton>
            )}
            <ChunkyButton type="submit" tone="sky" size="sm" disabled={busy || text === saved}>
              Save comment
            </ChunkyButton>
          </div>
        </form>
      ) : (
        <>
          <CommentText text={saved} className="text-sm font-semibold" />
          {isMe && (
            <ChunkyButton tone="white" size="sm" onClick={() => setDraft(saved)}>
              Edit comment
            </ChunkyButton>
          )}
        </>
      )}
    </section>
  )
}
