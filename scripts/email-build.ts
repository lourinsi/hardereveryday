/** `npm run email:build` — bundles the app's bell for the send-email Edge Function, which can't import from src/ by itself. */
import { build } from 'vite'

await build({
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  build: {
    ssr: 'src/lib/emails.ts',
    outDir: 'supabase/functions/send-email',
    // index.ts lives there too.
    emptyOutDir: false,
    target: 'esnext',
    rolldownOptions: { output: { entryFileNames: 'bell.js' } },
  },
})
console.log('✅ supabase/functions/send-email/bell.js is up to date. Deploy the function to use it.')
