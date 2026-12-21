import { Mascot } from './Mascot'
import { ChunkyButton } from './ui'

export function Splash({ message, onRetry, onSignOut }: { message: string; onRetry?: () => void; onSignOut?: () => void }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-gradient-to-b from-sun to-cream px-6 text-center">
      <div className="space-y-4">
        <Mascot className="mx-auto size-32 animate-bob" />
        <p className="font-display text-xl font-semibold">{message}</p>
        <div className="flex justify-center gap-2">
          {onRetry && (
            <ChunkyButton tone="sky" size="sm" onClick={onRetry}>
              Try again
            </ChunkyButton>
          )}
          {onSignOut && (
            <ChunkyButton tone="white" size="sm" onClick={onSignOut}>
              Sign out
            </ChunkyButton>
          )}
        </div>
      </div>
    </div>
  )
}
