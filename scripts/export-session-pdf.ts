import { buildArtifactDocumentForSession } from "../server/lib/runtime/output/artifact-for-session";
import { renderArtifactAsPdf } from "../server/lib/artifact-quality/export-pdf";
import { writeFileSync, mkdirSync } from "fs";

const sessionId = Number(process.argv[2] || "31221");

(async () => {
  console.log(`Building artifact document for session ${sessionId}...`);
  const doc = await buildArtifactDocumentForSession(sessionId);
  if (!doc) {
    console.error("Artifact unavailable for session", sessionId);
    process.exit(1);
  }
  console.log("Document ready. Rendering PDF...");
  const buf = await renderArtifactAsPdf(doc);
  mkdirSync(".local/downloads", { recursive: true });
  const out = `.local/downloads/ethics-probe-session-${sessionId}.pdf`;
  writeFileSync(out, buf);
  console.log(`PDF written: ${out} (${buf.length} bytes)`);
  process.exit(0);
})().catch(e => {
  console.error("Fatal:", e);
  process.exit(1);
});
