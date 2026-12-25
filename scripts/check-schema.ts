/**
 * `npm run test:schema` — scans supabase/schema.sql for dollar-quoting mistakes without a database:
 * every $$ body must be closed, and no single $ may stand where SQL would read it as a (broken)
 * delimiter. A $ inside a 'quoted string' (e.g. a regex anchor) or a comment is harmless.
 */
import { readFileSync } from 'node:fs'

const file = new URL('../supabase/schema.sql', import.meta.url)
const sql = readFileSync(file, 'utf8')
const problems: string[] = []
let delimiters = 0
let anchors = 0
/** Where the $$ body we are inside of was opened, or -1. */
let bodyStart = -1
const lineAt = (i: number) => sql.slice(0, i).split('\n').length

for (let i = 0; i < sql.length; ) {
  if (sql.startsWith('--', i)) {
    const end = sql.indexOf('\n', i)
    i = end < 0 ? sql.length : end
  } else if (sql[i] === "'" || sql[i] === '"') {
    // A doubled quote ('') closes and immediately reopens, which scans the same.
    const end = sql.indexOf(sql[i], i + 1)
    if (end < 0) {
      problems.push(`line ${lineAt(i)}: unclosed ${sql[i]}`)
      break
    }
    const text = sql.slice(i, end)
    if (text.includes('$$')) problems.push(`line ${lineAt(i)}: $$ inside a quoted string would end the function body`)
    else anchors += text.split('$').length - 1
    i = end + 1
  } else if (sql.startsWith('$$', i)) {
    delimiters++
    bodyStart = bodyStart < 0 ? i : -1
    i += 2
  } else {
    if (sql[i] === '$') problems.push(`line ${lineAt(i)}: stray single $`)
    i++
  }
}
if (bodyStart >= 0) problems.push(`line ${lineAt(bodyStart)}: $$ body is never closed`)

if (problems.length > 0) {
  console.error(`❌ supabase/schema.sql:\n${problems.map((p) => `  • ${p}`).join('\n')}`)
  process.exit(1)
}
console.log(`✅ supabase/schema.sql: ${delimiters / 2} paired $$ bodies, 0 stray single $ (${anchors} regex anchors inside quoted strings are fine).`)
