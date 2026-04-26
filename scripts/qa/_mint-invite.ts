import { storage } from "../../server/storage";
const label = process.env.QA_LABEL ?? "Askell-5-prompt QA (Task #1081)";
const max = Number(process.env.QA_MAX ?? 5);
const code = process.env.QA_CODE;
const inv = await storage.createInviteCode(label, max, code);
console.log(JSON.stringify({ id: inv.id, code: inv.code, maxUses: inv.maxUses, label: inv.label }, null, 2));
process.exit(0);
