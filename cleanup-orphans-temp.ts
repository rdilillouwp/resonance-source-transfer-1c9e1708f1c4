import { pool } from "./server/db";

async function run() {
  const client = await pool.connect();
  try {
    await client.query("SET statement_timeout = '0'");
    
    const { rows } = await client.query("SELECT id FROM sessions WHERE id > 30000 ORDER BY id");
    const ids = rows.map((r: any) => r.id);
    console.log(`Found ${ids.length} orphaned sessions: ${ids.slice(0,5).join(',')}...`);
    if (ids.length === 0) { client.release(); await pool.end(); return; }

    // Indirect FK chains
    await client.query(`DELETE FROM billing_events WHERE parse_run_id IN (SELECT id FROM parse_runs WHERE session_id = ANY($1::int[]))`, [ids]);
    await client.query(`DELETE FROM parse_phase_events WHERE parse_run_id IN (SELECT id FROM parse_runs WHERE session_id = ANY($1::int[]))`, [ids]);
    console.log("billing/parse_phase done");

    // evidence_claims dependents (direct session_id)
    await client.query(`DELETE FROM evidence_quarantine WHERE session_id = ANY($1::int[])`, [ids]);
    await client.query(`DELETE FROM evidence_conflicts WHERE session_id = ANY($1::int[])`, [ids]);
    await client.query(`DELETE FROM credibility_dimension_scores WHERE session_id = ANY($1::int[])`, [ids]);
    await client.query(`DELETE FROM claim_weight_adjustments WHERE session_id = ANY($1::int[])`, [ids]);
    console.log("evidence dependents done");
    
    // evidence_claims in chunks of 5 sessions at a time
    let ecTotal = 0;
    for (let i = 0; i < ids.length; i += 5) {
      const chunk = ids.slice(i, i + 5);
      const r = await client.query(`DELETE FROM evidence_claims WHERE session_id = ANY($1::int[])`, [chunk]);
      ecTotal += (r.rowCount || 0);
    }
    console.log(`evidence_claims done: ${ecTotal} rows`);

    // evidence_objects chain
    const { rows: eoRows } = await client.query(`SELECT co.id FROM claim_objects co JOIN evidence_objects eo ON eo.id = co.evidence_id WHERE eo.session_id = ANY($1::int[])`, [ids]);
    const claimIds = eoRows.map((r: any) => r.id);
    if (claimIds.length > 0) {
      await client.query(`DELETE FROM credibility_scores WHERE claim_id = ANY($1::int[])`, [claimIds]);
      await client.query(`DELETE FROM ecpe_pattern_memory WHERE claim_id = ANY($1::int[])`, [claimIds]);
      await client.query(`DELETE FROM reasoning_weights WHERE claim_id = ANY($1::int[])`, [claimIds]);
      await client.query(`DELETE FROM claim_objects WHERE id = ANY($1::int[])`, [claimIds]);
    }
    await client.query(`DELETE FROM evidence_objects WHERE session_id = ANY($1::int[])`, [ids]);
    console.log("evidence_objects chain done");

    // audit_logs
    await client.query(`DELETE FROM audit_logs WHERE phase_execution_id IN (SELECT id FROM phase_executions WHERE session_id = ANY($1::int[]))`, [ids]);
    await client.query(`DELETE FROM audit_logs WHERE session_id = ANY($1::int[])`, [ids]);
    await client.query(`DELETE FROM phase_executions WHERE session_id = ANY($1::int[])`, [ids]);
    console.log("audit/phase done");

    const directTables = [
      'auto_benchmark_cases','behavioral_events','behavioral_resonance_scores',
      'benchmark_cases','broad_term_definitions','decision_certificates',
      'decision_proof_objects','enterprise_audit_entries','evidence_decision_outcomes',
      'evidence_items','executive_summaries','feedback','generated_assets',
      'goal_validation_results','nda_acceptance_events','outcome_feedback',
      'output_bundles','parse_runs','pattern_evolution_log','research_citations',
      'run_hardening_logs','runtime_attribution_records','session_guidance',
      'session_replay','session_snapshot_corrections','source_documents',
      'symbol_extractions','synthesis_attempts','user_reports','validation_artifacts',
    ];
    for (const tbl of directTables) {
      await client.query(`DELETE FROM "${tbl}" WHERE session_id = ANY($1::int[])`, [ids]);
    }
    await client.query(`DELETE FROM adaptive_memory_entries WHERE source_session_id = ANY($1::int[])`, [ids]);
    console.log("direct tables done");

    const r = await client.query(`DELETE FROM sessions WHERE id = ANY($1::int[])`, [ids]);
    console.log(`Deleted ${r.rowCount} sessions.`);
    
    const { rows: rem } = await client.query("SELECT COUNT(*) as c FROM sessions WHERE id > 30000");
    console.log(`Remaining: ${rem[0].c}`);
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
