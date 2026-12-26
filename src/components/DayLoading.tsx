import { useApp } from '../state/appContext'
import { ChunkyButton, Notice } from './ui'

/** A month opened for the first time: its days arrive a moment later. */
export function DayLoading() {
  const { loadError, reload } = useApp()
  if (!loadError) {
    return (
      <p role="status" className="card animate-pulse p-8 text-center font-display font-semibold text-ink-soft">
        Loading this day…
      </p>
    )
  }
  return (
    <Notice tone="sos" title="Couldn't load this month">
      <p className="mb-2 break-words">{loadError}</p>
      <ChunkyButton tone="white" size="sm" onClick={() => void reload()}>
        Try again
      </ChunkyButton>
    </Notice>
  )
}
