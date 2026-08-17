import { Pool } from '@neondatabase/serverless';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function main() {
  const client = await pool.connect();
  try {
    // Last 30 days pub states
    const r = await client.query(`
      SELECT 
        COALESCE(publication_state, 'NULL') as pub_state,
        COUNT(*) as cnt,
        ROUND(COUNT(*) * 100.0 / SUM(COUNT(*)) OVER (), 2) as pct
      FROM sessions
      WHERE status IN ('completed','completed_with_errors','knowledge_gap','hardlocked','hardlocked_reviewable','failed')
      AND created_at > NOW() - INTERVAL '30 days'
      GROUP BY publication_state
      ORDER BY cnt DESC
    `);
    console.log('=== PUB STATES (last 30d terminal) ===');
    r.rows.forEach(row => console.log(`  ${row.pub_state}: ${row.cnt} (${row.pct}%)`));
    const total = r.rows.reduce((sum: number, row: any) => sum + parseInt(row.cnt), 0);
    console.log(`  TOTAL: ${total}`);

    // Last 50 sessions
    const r2 = await client.query(`
      SELECT COALESCE(publication_state, 'NULL') as pub_state, COUNT(*) as cnt
      FROM (
        SELECT publication_state FROM sessions
        WHERE status IN ('completed','completed_with_errors','knowledge_gap','hardlocked','hardlocked_reviewable','failed')
        ORDER BY created_at DESC
        LIMIT 50
      ) sub
      GROUP BY publication_state
      ORDER BY cnt DESC
    `);
    console.log('\n=== LAST 50 (advisory sample) ===');
    r2.rows.forEach(row => console.log(`  ${row.pub_state}: ${row.cnt}`));

    // NULL terminal check
    const r3 = await client.query(`
      SELECT COUNT(*) as null_count
      FROM sessions
      WHERE status IN ('completed','completed_with_errors','knowledge_gap','hardlocked','hardlocked_reviewable','failed')
      AND publication_state IS NULL
    `);
    console.log(`\nNULL terminal: ${r3.rows[0].null_count}`);
    
    // Failed sessions count
    const r4 = await client.query(`
      SELECT status, COUNT(*) as cnt
      FROM sessions
      WHERE created_at > NOW() - INTERVAL '7 days'
      GROUP BY status ORDER BY cnt DESC
    `);
    console.log('\n=== STATUS LAST 7d ===');
    r4.rows.forEach(row => console.log(`  ${row.status}: ${row.cnt}`));

  } finally {
    await client.release();
    await pool.end();
  }
}

main().catch(e => { console.error(e.message); process.exit(1); });
