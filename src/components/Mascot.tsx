import { cx } from '../lib/cx'

/** Original cheerful puppy mascot with a sweatband, drawn from basic shapes. */
export function Mascot({ className, mood = 'happy' }: { className?: string; mood?: 'happy' | 'party' | 'sleepy' }) {
  return (
    <svg viewBox="0 0 160 160" className={cx('drop-shadow-[0_6px_0_rgba(146,108,30,0.18)]', className)} aria-hidden="true">
      {/* body */}
      <ellipse cx="84" cy="128" rx="40" ry="24" fill="#F2C38F" />
      <path d="M58 132c-6 10-2 20 8 20h10l-2-18z" fill="#E7AE73" />
      <path d="M104 134c4 10 0 18-10 18H84l4-16z" fill="#E7AE73" />
      <rect x="62" y="112" width="44" height="22" rx="10" fill="#60A5FA" />
      <rect x="62" y="112" width="44" height="7" rx="3.5" fill="#fff" opacity=".85" />
      {/* waving paw */}
      <g className="origin-[118px_104px] animate-[wiggle_1.8s_ease-in-out_infinite]">
        <path d="M112 112c10-8 18-20 22-30" stroke="#F2C38F" strokeWidth="14" strokeLinecap="round" fill="none" />
        <circle cx="135" cy="80" r="9" fill="#F2C38F" />
        <path d="M130 78h0M136 75h0M140 80h0" stroke="#C98B55" strokeWidth="3" strokeLinecap="round" />
      </g>
      {/* ears */}
      <path d="M38 48c-16 10-22 44-6 58 10 9 24 2 26-14l4-30c2-16-12-24-24-14z" fill="#C98B55" />
      <path d="M126 44c16 10 22 44 6 58-10 9-24 2-26-14l-4-30c-2-16 12-24 24-14z" fill="#C98B55" />
      {/* head */}
      <ellipse cx="82" cy="72" rx="48" ry="44" fill="#F2C38F" />
      <ellipse cx="66" cy="50" rx="16" ry="10" fill="#FAD7AE" opacity=".8" />
      {/* sweatband */}
      <path d="M34 56c30-20 66-20 96 0l-2 14c-30-17-62-17-92 0z" fill="#fff" />
      <path d="M35 61c29-17 64-17 94 0l-.8 5c-29-15-63-15-92 0z" fill="#60A5FA" />
      {/* face */}
      {mood === 'sleepy' ? (
        <>
          <path d="M56 84h14M92 84h14" stroke="#2B2340" strokeWidth="4.5" strokeLinecap="round" />
          <text x="118" y="40" fontSize="16" fontWeight="800" fill="#6E6483" fontFamily="Fredoka Variable, sans-serif">z</text>
        </>
      ) : (
        <>
          <path d="M55 86q8-10 16 0" stroke="#2B2340" strokeWidth="4.5" fill="none" strokeLinecap="round" />
          <path d="M91 86q8-10 16 0" stroke="#2B2340" strokeWidth="4.5" fill="none" strokeLinecap="round" />
        </>
      )}
      <ellipse cx="50" cy="97" rx="8" ry="5" fill="#FB7185" opacity=".5" />
      <ellipse cx="113" cy="97" rx="8" ry="5" fill="#FB7185" opacity=".5" />
      <ellipse cx="81" cy="102" rx="18" ry="13" fill="#FFF3E2" />
      <ellipse cx="81" cy="95" rx="7" ry="5" fill="#2B2340" />
      <path d="M72 105q9 10 18 0" stroke="#2B2340" strokeWidth="3" fill="#FB7185" strokeLinecap="round" />
      {/* sweat drop */}
      <path d="M126 30c-4 6-5 9-2 12s8 0 7-5c-1-3-3-5-5-7z" fill="#7CC7F5" />
      {mood === 'party' && (
        <g>
          <circle cx="22" cy="24" r="4" fill="#FB7185" />
          <circle cx="146" cy="18" r="4" fill="#4ADE80" />
          <path d="M18 60l6-4M140 120l6 4" stroke="#FBBF24" strokeWidth="4" strokeLinecap="round" />
        </g>
      )}
    </svg>
  )
}
