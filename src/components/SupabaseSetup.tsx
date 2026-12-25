import { Check, Copy, Plug } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { looksLikeSupabaseConfig, saveDeviceSupabaseConfig, supabaseConfig } from '../lib/supabase'
import { ChunkyButton } from './ui'

const ENV_TEMPLATE = `VITE_SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-or-publishable-key`

function Step({ n, title, children }: { n: number; title: string; children?: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-sky-pop font-display text-sm font-semibold text-white shadow-[0_2px_0_0_#2f6fc0]">
        {n}
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <div className="font-display text-[15px] leading-snug font-semibold">{title}</div>
        {children && <div className="mt-0.5 space-y-1 text-[13px] leading-snug font-semibold text-ink-soft">{children}</div>}
      </div>
    </li>
  )
}

const Path = ({ children }: { children: ReactNode }) => <b className="text-ink">{children}</b>
const Code = ({ children }: { children: ReactNode }) => (
  <code className="rounded-md bg-cream-deep px-1 py-0.5 font-mono text-[12px] text-ink">{children}</code>
)

function EnvBlock() {
  const [copied, setCopied] = useState(false)
  return (
    <div className="mt-1 overflow-hidden rounded-xl border-2 border-line-strong bg-white">
      <div className="flex items-center justify-between border-b-2 border-line bg-cream-deep/60 px-3 py-1">
        <span className="font-mono text-[11px] font-bold text-ink-soft">.env.local</span>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(ENV_TEMPLATE).then(() => {
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            })
          }}
          className="inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] font-extrabold text-ink-soft"
        >
          {copied ? <Check className="size-3.5 text-mint-deep" /> : <Copy className="size-3.5" />}
          {copied ? 'Copied!' : 'Copy'}
        </button>
      </div>
      <pre className="px-3 py-2 font-mono text-[11.5px] leading-relaxed break-all whitespace-pre-wrap text-ink">{ENV_TEMPLATE}</pre>
    </div>
  )
}

/** The exact one-time setup, mirroring the comment block at the top of supabase/schema.sql. */
export function SupabaseSetupSteps() {
  return (
    <ol className="space-y-3">
      <Step n={1} title="Create a free Supabase project">
        At supabase.com → New project. Region tip: Southeast Asia (Singapore) is closest to Manila.
      </Step>
      <Step n={2} title="Turn on sign-in">
        <p>
          <Path>Authentication → Sign In / Providers</Path>: enable <b>Email</b> (password). For a private friend group, turn off “Confirm
          email”. Optional: <b>Google</b> — paste a Google Cloud OAuth Client ID + Secret and add the callback URL Supabase shows.
        </p>
        <p>
          <Path>Authentication → URL Configuration</Path>: Site URL = your app URL (<Code>http://localhost:5173</Code> in dev).
        </p>
      </Step>
      <Step n={3} title="Create the tables & rules">
        <Path>SQL Editor → New query</Path> → paste the whole <Code>supabase/schema.sql</Code> → Run. Safe to re-run any time.
      </Step>
      <Step n={4} title="Copy your keys into .env.local">
        <p>
          <Path>Project Settings → API Keys</Path> (or the “Connect” button): Project URL + anon / publishable key, in a{' '}
          <Code>.env.local</Code> file next to <Code>package.json</Code>:
        </p>
        <EnvBlock />
      </Step>
      <Step n={5} title="Restart the app">
        Stop and re-run <Code>npm run dev</Code> (Vite only reads .env.local at start). This banner disappears and you get a sign-in screen.
      </Step>
      <Step n={6} title="Invite the squad">
        Create a group on the Friends tab and share its invite link. Everyone signs up once — the first account becomes admin. When
        they&apos;re all in, turn off “Allow new users to sign up” in <Path>Authentication → Sign In / Providers</Path>.
      </Step>
      <Step n={7} title="Hosting (optional)">
        On Vercel / Netlify add the same two variables in the project settings, then redeploy.
      </Step>
    </ol>
  )
}

/** Keys saved on this device only — handy for trying a project without rebuilding. */
export function ConnectSupabaseForm() {
  const [url, setUrl] = useState(supabaseConfig.source === 'device' ? supabaseConfig.url : '')
  const [key, setKey] = useState('')
  const valid = looksLikeSupabaseConfig(url.trim(), key.trim())
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid) return
        saveDeviceSupabaseConfig(url, key)
        window.location.reload()
      }}
    >
      <input
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="https://YOUR-PROJECT-REF.supabase.co"
        className="w-full rounded-xl border-2 border-line-strong bg-white px-3 py-2 text-sm font-semibold"
        aria-label="Supabase URL"
      />
      <input
        value={key}
        onChange={(e) => setKey(e.target.value)}
        placeholder="anon / publishable key"
        className="w-full rounded-xl border-2 border-line-strong bg-white px-3 py-2 text-sm font-semibold"
        aria-label="Supabase anon key"
      />
      <ChunkyButton type="submit" tone="sky" size="sm" disabled={!valid}>
        <Plug className="size-4" /> Connect &amp; reload
      </ChunkyButton>
      <p className="text-xs font-semibold text-ink-soft">
        Saved on this device only (after step 3). Prefer .env.local for the group build so every phone uses the same project.
      </p>
    </form>
  )
}
