import { useEffect, useState, type CSSProperties } from 'react'

const COLORS = ['#FB7185', '#60A5FA', '#4ADE80', '#FBBF24', '#FF8A4C', '#C084FC']

interface Piece {
  id: number
  left: number
  delay: number
  duration: number
  color: string
  size: number
  drift: number
  round: boolean
}

/** Lightweight CSS confetti burst; re-fires whenever `burstKey` changes. */
export function Confetti({ burstKey }: { burstKey: number }) {
  const [pieces, setPieces] = useState<Piece[]>([])
  useEffect(() => {
    if (!burstKey || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const batch = Array.from({ length: 70 }, (_, i) => ({
      id: burstKey * 1000 + i,
      left: Math.random() * 100,
      delay: Math.random() * 0.25,
      duration: 1.6 + Math.random() * 1.2,
      color: COLORS[i % COLORS.length],
      size: 6 + Math.random() * 7,
      drift: (Math.random() - 0.5) * 160,
      round: Math.random() < 0.35,
    }))
    const show = setTimeout(() => setPieces(batch), 0)
    const hide = setTimeout(() => setPieces([]), 3200)
    return () => {
      clearTimeout(show)
      clearTimeout(hide)
    }
  }, [burstKey])
  if (pieces.length === 0) return null
  return (
    <div className="pointer-events-none fixed inset-0 z-[70] overflow-hidden" aria-hidden="true">
      <style>{`@keyframes he-fall{0%{transform:translate3d(0,-10vh,0) rotate(0)}100%{transform:translate3d(var(--drift),110vh,0) rotate(720deg)}}`}</style>
      {pieces.map((p) => (
        <span
          key={p.id}
          className="absolute top-0 block"
          style={
            {
              left: `${p.left}%`,
              width: p.size,
              height: p.round ? p.size : p.size * 0.45,
              borderRadius: p.round ? '9999px' : '2px',
              background: p.color,
              animation: `he-fall ${p.duration}s cubic-bezier(.2,.6,.4,1) ${p.delay}s both`,
              '--drift': `${p.drift}px`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  )
}
