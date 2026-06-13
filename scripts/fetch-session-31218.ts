import { db } from '../server/db';
import { sessions } from '../shared/schema';
import { eq } from 'drizzle-orm';

async function main() {
  const rows = await db.select({
    id: sessions.id,
    status: sessions.status,
    publicationState: sessions.publicationState,
    routeFamily: sessions.routeFamily,
    routeProfile: sessions.routeProfile,
    synthesizedOutput: sessions.synthesizedOutput,
    standardOutput: sessions.standardOutput,
    artifactDocument: sessions.artifactDocument,
    advisoryReason: sessions.advisoryReason,
    createdAt: sessions.createdAt,
  }).from(sessions).where(eq(sessions.id, 31218)).limit(1);

  console.log(JSON.stringify(rows[0] ?? null));
  process.exit(0);
}
main().catch(e => { console.error(e.message); process.exit(1); });
