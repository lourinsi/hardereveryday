/** `npm run test:rules` — runs the pure rule-engine self-test in Node (no build step). */
import { runRuleSelfTest } from '../src/lib/ruleSelfTest.ts'

const { checks, failures } = runRuleSelfTest()
if (failures.length > 0) {
  console.error(`❌ ${failures.length} of ${checks} rule checks failed:`)
  for (const f of failures.slice(0, 50)) console.error(`  • ${f}`)
  if (failures.length > 50) console.error(`  … and ${failures.length - 50} more`)
  process.exit(1)
}
console.log(`✅ All ${checks} rule checks passed (anchors, Special Events, year totals, scoring, skips, Manila clock, balancer).`)
