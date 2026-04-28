import { buildPublicResponseForSession } from "../../server/lib/runtime/output/public-response-for-session.js";
async function main() {
  const r = await buildPublicResponseForSession(13320);
  console.log(JSON.stringify({
    keys: Object.keys(r ?? {}),
    body: (r as any)?.body?.slice(0, 500),
    bodyLen: (r as any)?.body?.length,
  }, null, 2));
}
main().catch(e => { console.error(e); process.exit(1); });
