import { classifyRouteFamilyWithLLM } from "../server/lib/runtime/llm-route-classifier";
async function main() {
  console.log("Calling LLM classifier for: 'Is male circumcision wrong'");
  const start = Date.now();
  const result = await classifyRouteFamilyWithLLM("Is male circumcision wrong");
  console.log("Result:", result);
  console.log("Duration:", Date.now() - start, "ms");
  process.exit(0);
}
main().catch(e => { console.error("FATAL:", e.message); process.exit(1); });
