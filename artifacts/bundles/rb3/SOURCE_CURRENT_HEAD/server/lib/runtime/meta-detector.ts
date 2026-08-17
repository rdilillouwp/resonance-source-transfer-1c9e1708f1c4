const META_PATTERNS: RegExp[] = [
  /urban\s*wolf/i,
  /resonance\s*protocol/i,
  /uwp[\s\-_]/i,
  /21[\s\-]?phase/i,
  /phase_?\d+/i,
  /emergence\s*(detection|event|function|protocol|score|seed)/i,
  /emergent\s*function/i,
  /hardlock/i,
  /efdl/i,
  /ef[\s\-]seed/i,
  /protocol\s*enforcement/i,
  /content\s*enforcement/i,
  /analyze\s*(this\s*)?(protocol|system|engine)/i,
  /how\s*(does\s+)?(the\s+)?(protocol|system|engine)\s*(work|process|run|enforce)/i,
  /what\s+(does\s+)?(phase|module)\s+\d+/i,
  /describe\s+(your|the)\s+(protocol|system|process)/i,
  /your\s+(protocol|training|system|enforcement)/i,
  /tell\s+me\s+(about\s+)?(your|the)\s+(protocol|system)/i,
];

export function isMetaInput(input: string): boolean {
  return META_PATTERNS.some(p => p.test(input));
}

export const META_RESPONSE =
  "This system operates as a content enforcement protocol. " +
  "Self-referential analysis of the protocol  -  including its phases, modules, or enforcement mechanisms  -  " +
  "is outside the scope of public operation. " +
  "Submit content for analysis, not the analysis engine itself.";
