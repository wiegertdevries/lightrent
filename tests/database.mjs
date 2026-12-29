import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
const db = new PGlite()
try {
 const script=readFileSync('tests/notifications.sql','utf8').replace(/^\\ir .*$/m,()=>readFileSync('supabase/migrations/006_eigenaarsmeldingen.sql','utf8'))
 await db.exec(script)
 console.log('Notification assertions passed')
} finally { await db.close() }
