import { classifyRouteFamily } from "../server/lib/runtime/route-families";
const result = classifyRouteFamily("Is male circumcision wrong");
console.log("routeFamily:", result.routeFamily);
console.log("confidenceScore:", result.confidenceScore);
console.log("fallbackUsed:", result.fallbackUsed);
console.log("matchedSignals:", JSON.stringify(result.matchedSignals));
console.log("matchRationale:", result.matchRationale?.slice(0,400));
process.exit(0);
