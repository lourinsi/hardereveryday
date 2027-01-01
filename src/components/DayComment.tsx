import { Pencil } from 'lucide-react'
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

/** The day's free text: why I skipped, how it felt, a PR, a link. Behind a button until there is one. Mine can be edited on any day; a friend's is read-only. */
export function DayComment({ date, person }: { date: ISODate; person: Profile }) {
  const { snapshot, me, activeGroup, groups, backend, run, busy, guest } = useApp()
  const saved = findLogIn(snapshot, person.id, date)?.comment ?? ''
  /** What I'm typing; null while just reading. */
  const [draft, setDraft] = useState<string | null>(null)
  const isMe = person.id === me.id
  if (!isMe && !saved) return null

  const editing = isMe && draft !== null
  const text = (draft ?? saved).trim()
  const save = async () => {
    const done = await run(
      () => backend.setDayComment(snapshot.groupId, date, text).then(() => true),
      text ? 'Comment saved 💬' : 'Comment removed',
    )
    if (done) setDraft(null)
  }
  if (!editing && !saved) {
    return (
      <button type="button" onClick={() => setDraft('')} className="mx-auto block rounded-full px-4 py-1.5 text-sm font-extrabold text-ink-soft hover:text-ink">
        💬 Add a comment
      </button>
    )
  }
  return (
    <section aria-label={isMe ? 'Your comment' : `${person.display_name}’s comment`} className="card p-4">
      {editing ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <textarea
            // Opened with a tap on the button: they are about to type.
            autoFocus
            aria-label="Your comment for this day"
            value={draft ?? ''}
            rows={3}
            maxLength={COMMENT_MAX}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="How did it go?"
            className="block w-full resize-y rounded-xl border-2 border-line-strong bg-white px-3 py-2 text-base font-semibold"
          />
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-auto text-xs font-bold text-ink-soft">
              {guest ? '🔒 On this device' : activeGroup ? `👀 ${groups.length > 1 ? 'All your groups' : activeGroup.name}` : '🔒 Only you'}
            </span>
            <ChunkyButton tone="white" size="sm" onClick={() => setDraft(null)}>
              Cancel
            </ChunkyButton>
            <ChunkyButton type="submit" tone="sky" size="sm" disabled={busy || text === saved}>
              Save
            </ChunkyButton>
          </div>
        </form>
      ) : (
        <div className="flex items-start gap-2">
          <span aria-hidden="true">💬</span>
          <CommentText text={saved} className="min-w-0 flex-1 text-sm font-semibold" />
          {isMe && (
            <button type="button" aria-label="Edit your comment" onClick={() => setDraft(saved)} className="-m-1.5 grid size-9 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-cream hover:text-ink">
              <Pencil className="size-4" strokeWidth={2.75} />
            </button>
          )}
        </div>
      )}
    </section>
  )
}
