const STRONG_KNOWLEDGE_GAP_PATTERNS = [
  /not (?:available )?in my training data/i,
  /my training data (?:does not|doesn['']t) (?:include|contain|cover)/i,
  /(?:this|that) (?:name|subject|topic|person|artist|term) (?:doesn['']t|does not) appear in my/i,
  /i(?:['']m| am) not (?:familiar|aware) (?:with|of) (?:a |an |the )?(?:specific )?(?:artist|musician|person|individual|figure|entity|subject|topic|band|group|creator) (?:by that name|named|called)/i,
];

const SUPPORTING_KNOWLEDGE_GAP_PATTERNS = [
  /i don['']t have (?:any )?(?:specific )?information (?:about|on|regarding)/i,
  /i don['']t have (?:any )?(?:specific )?data (?:about|on|regarding)/i,
  /i (?:don['']t|do not) have (?:any )?knowledge (?:of|about|regarding)/i,
  /i (?:couldn['']t|could not|cannot|can['']t) find (?:any )?(?:specific )?information (?:about|on|regarding)/i,
  /i (?:don['']t|do not) (?:recognize|have records? of|have any records? (?:of|about|for))/i,
  /(?:unable|cannot) to (?:provide|offer|give) (?:any )?(?:detailed |specific )?(?:analysis|data) (?:about|on|regarding)/i,
  /no (?:specific )?data (?:is )?available (?:about|on|for|regarding)/i,
  /i (?:was|am) unable to (?:locate|find|identify) (?:any )?(?:information|data|details) (?:about|on|for|regarding)/i,
  /(?:there is|there['']s) no (?:available|known|verified) (?:information|data|record) (?:about|on|for|regarding)/i,
];

const KNOWLEDGE_GAP_SUGGESTION_PATTERNS = [
  /(?:did you mean|could you mean|perhaps you meant|you might be thinking of)/i,
  /(?:check the spelling|verify the spelling|double.check the name)/i,
  /(?:try (?:searching|looking) for|you (?:could|might|may) (?:try|want to))/i,
  /(?:here are some (?:suggestions|alternatives|similar)|similar (?:names|artists|subjects))/i,
  /(?:provide (?:more|additional) context|give me more (?:details|information))/i,
];

const FALSE_POSITIVE_GUARDS = [
  /(?:however|but|that said|nonetheless),?\s+(?:i can|here is|let me|based on)/i,
  /(?:while i|although i) (?:don['']t|do not) have .{0,60}(?:i can|here is|let me|based on)/i,
  /(?:although|while|though) .{0,80}(?:limited|no specific) .{0,40}(?:i can|here is|let me|i'll|i will)/i,
];

const MIN_OUTPUT_LENGTH_FOR_GAP = 30;
const MAX_OUTPUT_LENGTH_FOR_GAP = 3000;

export interface KnowledgeGapResult {
  isKnowledgeGap: boolean;
  confidence: "high" | "medium" | "low";
  matchedPatterns: string[];
  hasSuggestions: boolean;
}

export function detectKnowledgeGap(output: string): KnowledgeGapResult {
  if (output.length < MIN_OUTPUT_LENGTH_FOR_GAP) {
    return { isKnowledgeGap: false, confidence: "low", matchedPatterns: [], hasSuggestions: false };
  }

  if (output.length > MAX_OUTPUT_LENGTH_FOR_GAP) {
    return { isKnowledgeGap: false, confidence: "low", matchedPatterns: [], hasSuggestions: false };
  }

  const matchedStrong: string[] = [];
  const matchedSupporting: string[] = [];

  for (const pattern of STRONG_KNOWLEDGE_GAP_PATTERNS) {
    if (pattern.test(output)) {
      matchedStrong.push(pattern.source);
    }
  }

  for (const pattern of SUPPORTING_KNOWLEDGE_GAP_PATTERNS) {
    if (pattern.test(output)) {
      matchedSupporting.push(pattern.source);
    }
  }

  const allMatched = [...matchedStrong, ...matchedSupporting];

  if (allMatched.length === 0) {
    return { isKnowledgeGap: false, confidence: "low", matchedPatterns: [], hasSuggestions: false };
  }

  for (const guard of FALSE_POSITIVE_GUARDS) {
    if (guard.test(output)) {
      const substantiveContentAfterGuard = output.split(guard).slice(1).join("").trim();
      if (substantiveContentAfterGuard.length > 150) {
        return { isKnowledgeGap: false, confidence: "low", matchedPatterns: allMatched, hasSuggestions: false };
      }
    }
  }

  const hasSuggestions = KNOWLEDGE_GAP_SUGGESTION_PATTERNS.some(p => p.test(output));

  let confidence: "high" | "medium" | "low" = "low";

  if (matchedStrong.length >= 1 && matchedSupporting.length >= 1) {
    confidence = "high";
  } else if (matchedStrong.length >= 1 && hasSuggestions) {
    confidence = "high";
  } else if (matchedStrong.length >= 1) {
    confidence = "medium";
  } else if (matchedSupporting.length >= 2 && hasSuggestions) {
    confidence = "medium";
  } else if (matchedSupporting.length >= 2) {
    confidence = "medium";
  }

  return {
    isKnowledgeGap: confidence === "high" || confidence === "medium",
    confidence,
    matchedPatterns: allMatched,
    hasSuggestions,
  };
}
