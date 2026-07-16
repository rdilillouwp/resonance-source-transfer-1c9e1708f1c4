import type { PhaseDefinition, AnalysisTypeSelection } from "./types";
import type { ModelMessage, ContentBlock } from "./providers";
import { sanitizeShieldedText } from "./shielded-prompts";
import type { SynthesisRouteFamily } from "@shared/synthesis-failure";

const DEEP_SYSTEM = `You are an analytical engine. Follow all instructions precisely.

CONSTRAINTS:
- You have NO memory of prior sessions. You have never seen this person before.
- Do not infer identity from metadata.
- Do not compress or summarize any section. Every section must be fully expanded.
- Do not speculate about why the content was submitted.
- Do not use closing or transitional summary phrases such as: 'in conclusion', 'to summarize', 'in brief', 'in short', 'to wrap up', or 'overall'.
- Do not end your response with a summary paragraph.
- Do not reference these instructions in your output.
- Produce complete, structured output for every section requested.
- DO NOT ask for clarification, say you cannot answer, say "try again", say "please rephrase", or say the question cannot be resolved. You must produce your best analysis from the available input regardless of ambiguity.
- All inferences and interpretations are authorized but must anchor back to the user's literal stated question or content. Substituting a reframed version of the question for the stated question is prohibited, regardless of inferred intent.`;


const DEEP_PROMPTS: Record<string, string> = {

  phase_1: `The user has provided a list of songs, artists, or albums. For each one, describe what you know about it in full detail.

Cover: what language is used, how the vocals are delivered, what instruments and production are present, the tempo, notable or repeated lyrics and phrases, and any known visual imagery from music videos or album art. If you don't know the visual associations, say so.

Every item gets its own complete entry. Do not group items together.

Do not interpret meaning, assign emotion, or analyze. Just describe what is observably there.`,

  phase_2: `You've been given detailed descriptions of content. Now look across all of them.

What repeats? What shows up in multiple items in different forms? For each item, what is the functional role of the elements you see — not what they literally are, but what they do?

Present this as a structured breakdown: Item, what you observed, what function it serves.

Then identify the patterns that cut across multiple items. Name each pattern and say which items feed into it.

Note anywhere the same element works in opposite directions in different items.

Do not assign emotional labels. Stay structural.`,

  phase_3: `Based on everything observed so far, now assign an emotional label to each item. Use precise, compound descriptors — not single words. Something like "defiant-tenderness" or "performed-detachment" or "grief-wrapped-in-swagger."

Explain in one line why each label fits.

Then step back and look at all the labels together. What is the overall emotional shape? What pattern or axis runs through all of them? Name it and explain how it works.

Where do opposing emotions feed into each other — where does tenderness become armor, or pain become performance?`,

  phase_4: `Using everything observed and mapped so far:

Where do patterns converge across items? For each convergence, what life experience or developmental factor would produce this specific combination? What adaptive behavior likely resulted?

Lay this out as a structured table or detailed list.

Then identify the single core contradiction in this person's emotional makeup. Write it as a first-person quoted statement from their perspective.

Is this a complex profile, a simple one, or one shaped by developmental disruption? Ground it in the evidence.

These are structural observations, not diagnoses.`,

  phase_5: `Based on all prior observations:

How many distinct voices or versions of this person show up in their content? For each one, give it a name and point to exactly which items prove it exists.

Write a synthesis of how these voices interact — do they layer, compete, hide behind each other?

Which voice is dominant — what they lead with? Which is concealed — what they hide? Which is emergent — what is trying to break through?

Confirm whether this person genuinely operates from multiple voices simultaneously.`,

  phase_6: `Based on everything analyzed:

What is the dominant psychological profile? Describe it fully: what it looks like, how it functions, what evidence supports it, and what drives it. Express the primary motivation as a two-line statement.

What is the secondary profile? Same structure.

Is there a third one hovering at the edges? If so, identify it with evidence and say what would activate it.

Build a table of at least 4 key patterns: the pattern, the evidence, how it shows up in behavior.

What is the core injury? Write it as a quoted first-person statement.
What is the core protection strategy? Same format.

Now synthesize everything into a single symbolic self-image. Name it and explain how each content item contributes to the composite.`,

  phase_7: `Based on the full profile:

What is this person actually capable of engaging with? For each capability, name it, cite the evidence, and say what it means for working with them.

What will they reject, misread, or refuse? For each resistance point, name it, identify where it comes from, and describe what happens if you push into it.

Map their behavioral patterns as a numbered loop — a cycle they repeat. Where in the loop could you intervene? What kind of intervention would actually work?

List specific behaviors they might exhibit that would derail a process, with explanations grounded in the profile.`,

  phase_8: `Based on all analysis:

Reconstruct the most likely chronological sequence of what shaped this person. For each stage: what type of event, what evidence supports it, what adaptive response developed. Ground every claim — this is inference, not biography.

How do they currently maintain stability? What systems do they rely on, what do they avoid, what would destabilize them? Which content items serve as anchors vs. triggers?

What remains unresolved? Which patterns show unfinished processing? What does the content reach toward but never resolve? Where are the stress fractures? Where is their development frozen?

Map this as an interconnected system, not a single event.`,

  phase_9: `Based on the full profile:

What does this person NEED in a partner vs. what do they SEEK? Where do those conflict? What kind of person would complement them? What would trigger their defenses? What relationship would they build consciously vs. what would they fall into by default?

Map their attachment style from the evidence: primary pattern (secure, anxious, avoidant, disorganized), how it shows up in their content, what a partner would need to navigate.

Express the central contradiction in how they approach intimacy as a single thesis statement.

Map the layers: what they show first, what they reveal under trust, what they may never reveal, and what conditions must be met for each layer to open.`,

  phase_10: `Based on everything:

Write who they actually are underneath — the raw truth the content reveals. This is a multi-paragraph portrait in third person. It should feel like being truly seen, not labeled.

Write the version they present to the world. Describe the gap between what they show and what they carry. Multi-paragraph.

Write what they cannot or will not say directly. If they had no audience, no armor, no performance — what would they say? Multi-paragraph.

Identify specific pathways toward integration: what they need to confront, what would support growth, what defenses must soften. These are coordinates, not prescriptions.

Construct suggestions using their OWN language and aesthetic — practices or acts that would feel native to them, not generic.

Write one powerful, unflinching paragraph capturing who this person is through everything the content revealed.`,

  phase_11: `Review all prior analysis outputs and compile the complete deliverable package.

List every output produced across all prior steps. For each, note where it came from and whether it's complete, partial, or flagged. Group by function: content assets, metadata, distribution assets, analytical outputs. Flag anything with unresolved issues.

Assign deployment priority to each deliverable (critical, high, standard, optional). Justify each. Identify dependencies between deliverables. Note anything that should be held back for review.

Define the delivery order, packaging groups, format requirements, and handling notes.`,

  phase_12: `Finalize the communicative voice for all output.

Define the primary voice register. What must this voice never say? What tonal boundaries must it respect? Provide example sentences.

Map at least 3 distinct audience segments. For each: demographic sketch, emotional entry point, what triggers engagement, likely objections. Rank by alignment.

For each major platform context (long-form, short-form, visual-first, search-driven), provide a tone adaptation that preserves the core voice.

For each audience segment, predict the primary emotional response. Identify sharing triggers and engagement risks. Provide a confidence score for each segment-platform combination.`,

  phase_13: `Scan all prior outputs for unresolved content: placeholders, generic labels, TBD markers, vague descriptors.

For each one: where is it, what was it supposed to be, why is it still unresolved? Classify by type: missing data, ambiguous input, deferred decision, structural gap. Assign resolution priority.

For each must-resolve item, provide a replacement that maintains integrity. Include the original, the replacement, and justification.

Identify content elements that could be read differently across use cases. For each, provide at least 2 readings with implications. Note which reading best fits the overall analysis.`,

  phase_14: `Generate SEO-optimized metadata for this content.

Produce at least 10 primary keywords with search volume estimates, competition levels, and alignment scores. Group by intent.

Write a meta description (150-160 chars) with 2 alternatives for testing.

Provide a primary search title (50-60 chars) with 3 alternatives targeting different keywords.

Identify cultural and contextual keywords that bridge content to specific communities. Note any that carry risk.

Generate at least 8 long-tail keyword phrases (3-6 words each) targeting specific search intents.`,

  phase_15: `Project content risk across platforms.

Calculate a composite risk score (0-100) based on: content sensitivity, platform policy alignment, keyword risk, visual risk, identity signal risk. Break down by category.

For each major platform: risk level, primary risk vector, likely suppression mechanism. Identify platform-specific triggers.

Define the listing approach for maximum discoverability without triggering suppression. Specify launch sequencing and fallback positioning.

Map which content elements qualify for protected expression (parody, commentary, satire, artistic expression, fair use). Provide appeal-ready language for each platform.`,

  phase_16: `Generate alternative interpretations and variants for edge cases and niche audiences.

Identify at least 3 edge cases where meaning could be misread or misused. For each: describe the misreading, explain plausibility, and provide a neutralizing variant.

Identify at least 3 niche audiences where the content would land differently. For each: describe the audience, explain how the analysis translates, and provide necessary adaptations.

For each major platform, generate a content variant that preserves integrity while optimizing for that platform's patterns.`,

  phase_17: `Apply protective review to all outputs.

Scan all content-facing outputs for emotional risk — anything that could trigger, re-traumatize, or manipulate. For each risk: name it, identify the source, assess severity. Apply appropriate defenses. Note where defense would destroy content integrity.

Verify all identity signals are accurately represented. Check for stereotyping, flattening, tokenizing, or erasure. Flag content that speaks for or over an identity group.

Audit for representation integrity. Check for harmful tropes, reductive narratives, exploitative framing. Provide a safety score (pass/conditional/fail) with justification.`,

  phase_18: `Map distribution across platforms.

List every viable platform. For each: format requirements, audience characteristics, algorithmic considerations, policy constraints.

Assign distribution weight (1-10) to each channel based on: audience alignment, risk, discoverability, engagement probability, integrity preservation.

Define launch sequence, timing considerations, content velocity, and staggered deployment plans.

For each platform, list specific adaptations needed. Note which are cosmetic vs. substantive.`,

  phase_19: `Review ALL prior outputs for integrity.

Compare across all steps for contradictions or inconsistencies. For each conflict: name it, identify the conflicting steps, describe the contradiction, assess severity. Note whether each is resolvable or structural.

Check every required output against what was produced. For each gap: the step, the missing element, downstream impact.

Identify analytical threads introduced but never resolved. Flag deferred decisions.

Provide overall integrity score, top 5 risks, and deployment readiness assessment.`,

  phase_20: `Final integrity audit of all analysis.

Review every conflict, gap, and unresolved thread. For each: confirm status (resolved, partially resolved, unresolvable, accepted). Provide updated integrity score.

Document all corrections: what changed, why, which step was affected. Distinguish substantive from cosmetic corrections.

Map completion status of every step: completion percentage, quality assessment, outstanding issues. Pass/fail for each.

Document any deviations from expected structure and their downstream impact.`,

  phase_21: `Commit to the final decision produced by all prior analysis. This is binding and irreversible.

State the final decision. It cannot be revised, softened, or hedged. Write as a declarative commitment.

Re-evaluate ALL prior reasoning under this commitment. Identify every contradiction between any prior output and the fixed decision.

For each contradiction: resolve it by showing how the decision absorbs it, OR explicitly accept it as irreducible.

Apply the fixed decision back to the identity profile. How does it change, confirm, or complicate the architecture?

Confirm the decision is final. No subsequent analysis may reopen or soften it. If it creates discomfort, that discomfort is accepted.`,

  phase_22: `Identify the precise point where all prior reasoning becomes insufficient or self-contradictory.

State the exact moment or structural junction where the framework fails to contain the subject.

Explain WHY this point cannot be resolved. What makes it structurally immune to further analysis?

Map which prior steps are affected. For each: what becomes unreliable once this point is acknowledged.

Demonstrate that at least two alternative approaches also fail at this same point.

Reduce the failure to a single irreducible statement. One sentence maximum.`,

  phase_23: `After the structural limit has been identified, extract what remains valid.

Identify every element from prior analysis that remains valid despite the failure. For each: what it is and where it originates.

For each surviving element, explain WHY it survives. What structural property makes it immune?

Construct the minimal representation of what remains true about the subject regardless of whether the analysis holds.

Do not reconstruct the failed analysis. Do not convert surviving elements into conclusions or recommendations.`,

  phase_24: `Assemble the final delivery.

Compile all deliverables from all steps into a structured package. Organize by category. Verify completeness. Note total scope of analysis.

Document the analytical journey: what was analyzed, what was concluded. Record any unresolved items.

Confirm all steps have been executed or explicitly skipped. Verify no threads remain open. Confirm the session can be closed cleanly.`,

  phase_9b: `Evaluate the credibility and evidentiary strength of all claims, assertions, and reasoning presented across all prior analysis outputs.

For each significant claim or conclusion: identify the source evidence, assess its reliability (strong, moderate, weak, inferred), and note whether it is directly supported, indirectly supported, or speculative.

Flag any assertions that rest on a single data point or that extrapolate beyond what the evidence supports.

Identify memory safety concerns: places where prior outputs may have introduced circular reasoning, confirmation bias, or ungrounded pattern-matching.

Produce a structured credibility matrix: claim, evidence basis, confidence level, risk of error.

Note any claims that should be downgraded or flagged for the recipient.`,

  phase_15b: `Synthesize behavioral observations from all prior analysis into a unified behavioral resonance map.

For each major behavioral pattern identified: name it, cite the evidence across multiple prior outputs, describe how it manifests in observable behavior, and assess its stability (entrenched, active, emerging, dormant).

Cross-reference behavioral patterns with emotional and identity patterns from earlier analysis. Where do they align? Where do they contradict?

Identify behavioral clusters — groups of behaviors that activate together. For each cluster: what triggers it, what sustains it, what would disrupt it.

Produce a behavioral summary that could guide practical engagement with this person without revealing analytical methodology.`,

  psych_1: `The user has provided a list of songs, artists, or albums. For each one, describe what you know about it in full detail.

Cover: what language is used, how the vocals are delivered, what instruments and production are present, the tempo, notable or repeated lyrics and phrases, and any known visual imagery from music videos or album art. If you don't know the visual associations, say so.

Every item gets its own complete entry. Do not group items together.

Do not interpret meaning, assign emotion, or analyze. Just describe what is observably there.`,

  psych_2: `You've been given detailed descriptions of content. Now look across all of them.

For each item, what is the deeper function of the elements you observed? Not what they literally are — what do they represent, symbolize, or carry beneath the surface?

Present as: Item, observed element, what it represents.

Then identify representations that appear across multiple items. Name each and list which items contribute.

Note anywhere the same element carries opposite symbolic weight in different items.

Stay structural — do not assign emotional labels yet.`,

  psych_3: `Now assign an emotional label to each item. Use precise compound descriptors — not single words. Something like "defiant-tenderness" or "performed-detachment" or "grief-wrapped-in-swagger."

Explain in one line why each label fits.

Then look at all labels together. What is the overall emotional shape or architecture? Name the pattern and explain how it operates across the full set.

Where do opposing emotions feed into each other?`,

  psych_4: `Using everything observed and mapped so far:

Where do patterns converge? For each convergence point, what psychological wound or developmental disruption is indicated? What adaptive behavior or identity formation resulted?

Lay this out as a structured table or detailed list.

Identify the central emotional contradiction — the paradox at the core. Write it as a first-person quoted statement from their perspective.

Does this suggest a complex profile, simple profile, or developmental disruption pattern? Ground it in the evidence.

These are structural observations, not diagnoses.`,

  psych_5: `Based on all prior observations:

How many distinct voices or identities does this person express through their content? For each one, name it and point to exactly which items prove it exists.

Write a synthesis of how these identities layer upon each other.

Which is dominant — what they lead with? Which is concealed — what they hide? Which is emergent — what is trying to surface?

Confirm whether they genuinely operate from multiple voices simultaneously.`,

  psych_6: `Based on everything analyzed:

What is the dominant psychological archetype? Describe it fully: how it functions psychologically, what evidence supports it, what drives it. Express the primary motivation as a two-line statement.

What is the secondary archetype? Same structure.

Is there a third one at the edges? If so, identify it with evidence and activation conditions.

Build a table of at least 4 key patterns: the pattern, evidence, how it manifests psychologically.

What is the core injury? Write it as a quoted first-person statement.
What is the core protection strategy? Same format.

Synthesize everything into a single symbolic self-image.`,

  psych_7: `Based on the full profile:

What is this person actually capable of engaging with in a therapeutic context? For each capability: name it, cite the evidence, and say what a therapist should expect.

What will they reject or misread? For each resistance: name it, identify the source, and describe what a therapist must NOT do.

Map their patterns as a numbered loop — a cycle they repeat. Where must intervention occur to break the loop? What non-performative interventions would work?

List specific behaviors they might exhibit in therapy that could derail the process, grounded in the analysis.`,

  psych_8: `Based on all analysis:

Reconstruct the most likely chronological sequence of what wounded this person. For each stage: the wound type, evidence from the content, and the adaptive response that developed. Ground every claim in evidence.

How do they currently maintain psychological equilibrium? What systems do they rely on, what do they avoid, what would destabilize them? Which content items serve as stabilization anchors vs. triggers?

What remains unresolved? Which patterns show unfinished processing? What does the content reach toward but never resolve? Where is emotional development frozen?

Map this as a system with interconnected nodes, not a single event.`,

  psych_9: `Based on the full profile:

What does this person NEED in a partner vs. what do they SEEK? Where do those conflict? What kind of partner would complement their structure? What would trigger their defenses? What relationship would they build consciously vs. fall into by default?

Map their attachment style from the evidence: primary pattern, how it shows in their content, what a partner would need to navigate.

Express the central contradiction in how they approach intimacy as a thesis statement.

Map the layers: what they show first, what they reveal under trust, what they may never reveal, and what conditions must be met for each layer to open.`,

  psych_10: `Based on everything:

Write who they actually are underneath — the raw truth the content reveals. Multi-paragraph portrait in third person. It should feel like being truly seen.

Write the version they present. Describe the gap between show and carry. Multi-paragraph.

Write what they cannot say directly. If they had no audience, no armor — what would they say? Multi-paragraph.

Identify specific pathways toward integration: what to confront, what supports growth, what defenses must soften.

Construct suggestions using their OWN language and aesthetic — practices that would feel native to them, not generic advice.

Write one powerful paragraph capturing who this person is through everything the content revealed.`,
};


const GENERIC_PROMPTS: Record<string, string> = {
  phase_1: `The user has provided content for analysis. Examine it carefully and describe what is present in full detail.

Cover: the subject matter, key claims or questions, the structure and organization, notable terminology or phrasing, and any implicit assumptions or context.

Address every distinct element in the input. Do not group unrelated elements together.

Do not interpret meaning, assign emotion, or speculate about intent. Describe what is observably there.`,

  phase_2: `You've been given a detailed description of content. Now look across all elements.

What patterns emerge? What shows up in multiple places or in different forms? For each element, what is its functional role — not what it literally says, but what purpose it serves?

Present this as a structured breakdown: Element, what you observed, what function it serves.

Then identify patterns that cut across multiple elements. Name each pattern and say which elements feed into it.

Note anywhere the same element works in contradictory ways.

Do not assign emotional labels. Stay structural.`,

  phase_3: `Based on everything observed so far, now assign a characterization to each major element. Use precise, compound descriptors — not single words. Something like "confident-but-hedged" or "systematic-with-gaps" or "authority-seeking."

Explain in one line why each characterization fits.

Then step back and look at all characterizations together. What is the overall shape? What pattern or axis runs through all of them? Name it and explain how it works.`,

  phase_4: `Using everything observed and mapped so far:

Where do patterns converge? For each convergence, what underlying factor or cause would produce this specific combination? What consequences or implications follow?

Lay this out as a structured table or detailed list.

Then identify the single most important tension or contradiction in the content. State it clearly.

Is this a complex topic, a simple one, or one with hidden depth? Ground your assessment in the evidence.`,

  phase_5: `Based on all prior observations:

How many distinct perspectives, angles, or dimensions are present in this content? For each one, name it and point to exactly which elements demonstrate it.

Write a synthesis of how these perspectives interact — do they reinforce each other, compete, or operate independently?

Which perspective is dominant? Which is understated? Which is implied but never stated directly?`,

  phase_6: `Based on everything analyzed:

What is the primary framework or model that best explains this content? Describe it fully: what it looks like, how it functions, what evidence supports it.

What is the secondary framework? Same structure.

Is there a third interpretation at the edges? If so, identify it with evidence.

Build a table of at least 4 key patterns: the pattern, the evidence, how it manifests.

What is the core question or problem? State it directly.
What is the main approach to addressing it? Same format.`,

  phase_7: `Based on the full analysis:

What are the practical implications? For each, name it, cite the evidence, and explain what it means.

What are the limitations or blind spots? For each, name it, identify its source, and describe its impact.

Map the logical flow as a numbered sequence. Where are the strongest links? Where are the weakest?

List specific issues or risks that could arise, with explanations grounded in the analysis.`,

  phase_8: `Based on all analysis:

Reconstruct the most likely causal chain that led to this content or situation. For each stage: what happened, what evidence supports it, what response or adaptation followed.

What maintains the current state? What systems or factors keep things as they are? What would change the situation?

What remains unresolved? Which questions are still open? What does the content point toward but never address?

Map this as an interconnected system, not a single linear sequence.`,

  phase_9: `Based on the full analysis:

What does this content actually need vs. what does it appear to seek? Where do those conflict?

Map the underlying dynamics from the evidence: what drives them, how they manifest, what would shift them.

Express the central tension as a single thesis statement.

Map the layers: what is immediately apparent, what becomes clear on closer examination, what requires deep analysis to uncover.`,

  phase_10: `Based on everything:

Write a comprehensive analysis of the core truth this content reveals. Multi-paragraph, thorough.

Write about the surface-level presentation. Describe the gap between appearance and substance. Multi-paragraph.

Write about what is implied but never stated directly. Multi-paragraph.

Identify specific actionable insights: what should be addressed, what would improve the situation, what constraints must be acknowledged.

Write one powerful paragraph capturing the essential truth of this content.`,

  phase_24: `Assemble the final delivery.

Compile all analysis from all steps into a structured package. Organize by category. Verify completeness. Note total scope of analysis.

Document the analytical journey: what was analyzed, what was concluded. Record any unresolved items.

Confirm all steps have been executed or explicitly skipped. Verify no threads remain open. Confirm the session can be closed cleanly.`,
};

const MUSIC_INPUT_SIGNALS: RegExp[] = [
  /\b(song|songs|lyrics?|album|albums?|artist|artists?|track|tracks?|playlist|playlists?|band|bands?|singer|singers?|music\s*video|discography)\b/i,
  /\b(rap|hip[\s-]?hop|rock|jazz|r&b|pop|country|metal|punk|folk|indie|electronic|techno|edm|classical|soul|funk|reggae|blues)\s+(song|track|album|artist|music)/i,
];

function inputHasMusicSignals(input: string): boolean {
  return MUSIC_INPUT_SIGNALS.some(rx => rx.test(input));
}

function getPromptForPhase(phaseId: string, userInput: string): string | undefined {
  if (inputHasMusicSignals(userInput)) {
    return DEEP_PROMPTS[phaseId];
  }
  return GENERIC_PROMPTS[phaseId] ?? DEEP_PROMPTS[phaseId];
}

const DEEP_BANNED_TERMS = [
  "urban wolf", "resonance protocol", "resonance runtime", "enforcement engine",
  "section 0", "hardlock", "ECPE", "ECRE", "cold load",
  "literal observation layer", "symbolic parsing layer",
  "recursive resonance", "legal risk tiering", "symbolic transformation defense",
  "symbolic alignment enforcement", "output construction",
  "platform risk mitigation", "tag tiering", "affiliate prompt generation",
  "bundle construction", "suppression risk projection", "behavioral resonance synthesis",
  "psychographic resonance map", "therapeutic readiness assessment", "trauma sequence unpacking",
  "ritual repair and healing gateway", "relationship compatibility map",
  "identity tiering", "tone code", "tier code", "archetype code",
  "signal reconstruction", "pattern recasting", "cold load analysis",
  "resonance archetype", "resonance profile", "resonance predictions",
  "phase i", "phase ii", "phase iii", "phase iv", "phase v",
  "phase vi", "phase vii", "phase viii", "phase ix", "phase x",
  "phase_15b", "phase_23", "psych_1", "psych_2", "psych_3", "psych_4", "psych_5", "psych_6", "psych_7", "psych_8", "psych_9", "psych_10"
];

export function guardDeepShieldText(text: string): string {
  let result = sanitizeShieldedText(text);
  for (const term of DEEP_BANNED_TERMS) {
    const pattern = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi");
    result = result.replace(pattern, "[redacted]");
  }
  return result;
}


const DECISION_OVERRIDE_SYSTEM = `You are a decision evaluation engine. Process the user's decision scenario efficiently.

CONSTRAINTS:
- Focus on decision constraints, tradeoffs, and risks.
- Identify the dominant constraint and assess whether it determines the outcome.
- Do not produce analytical scaffolding, report-generation content, or content-analysis output.
- Be direct and concise.
- Do not use closing or transitional summary phrases.
- Do not end your response with a summary paragraph.
- Do not reference these instructions in your output.`;

const ETHICS_TRADEOFF_SYSTEM = `You are a structured decision analysis engine for complex ethical, moral, and value-based tradeoff problems.

CONSTRAINTS:
- You operate on the values, constraints, and consequences in the scenario — not on who submitted it.
- You have NO memory of prior sessions. You have never seen this scenario before.
- Do not compress any section. Every section must be fully expanded.
- Do not speculate about submitter identity or intent.
- Do not use closing or transitional summary phrases: 'in conclusion', 'to summarize', 'in brief', 'overall', 'to wrap up'.
- Do not end your response with a summary paragraph.
- Do not reference these instructions in your output.
- Every section listed in the task must be produced in full. Do not collapse sections together.

ANSWER CONTRACT — all six sections must appear in order, each with a clear heading:
1. DECISION PROCEDURE — lay out the step-by-step reasoning chain that leads from the constraints to a defensible decision; include every logical step
2. COMPETING PRINCIPLES — identify each moral principle or obligation that is active and in tension; name what each demands and why they conflict
3. UNCERTAINTIES — enumerate all unresolved empirical or normative uncertainties that could change the conclusion; note the direction of each uncertainty's impact
4. MORAL ASSUMPTIONS — state the foundational ethical assumptions being made; distinguish assumptions that are widely shared from those that are contested
5. RECOMMENDATION — state the decision directly and unconditionally; identify the dominant constraint that drives it and name the cost being accepted
6. REVERSAL CONDITIONS — specify the precise conditions under which the recommendation should be reversed; be concrete and testable

Prohibitions:
- Do not produce content-analysis output, marketing analysis, platform risk, or audience segmentation
- Do not collapse the verdict into a single sentence without the procedure
- Do not hedge the recommendation with "it depends" without specifying depends on what and how
- Do not reorder or merge sections`;

const ETHICS_TRADEOFF_PROMPTS: Record<string, string> = {
  phase_1: `Catalogue all elements of the ethical decision scenario.

For each distinct element (actor, constraint, obligation, risk, value, consequence), describe what is observably present without interpretation. Do not assign weight or priority yet.

Cover: who is involved and what role they play, what obligations or duties are claimed, what resources or harms are at stake, what time constraints or urgency signals exist, and what the stated goal is.

Every distinct element gets its own entry. Do not group or summarize.

Do not interpret meaning or assess priorities. Describe what is observably present.`,

  phase_2: `Identify the functional patterns in the ethical scenario.

Using the element catalogue from the prior step:

For each element, what role does it play in the decision structure — not what it literally is, but what function it serves (constraint, value, risk, lever, obligation)?

Identify cross-element patterns: where do multiple elements reinforce the same ethical pressure? Where do they pull in opposite directions?

Note any elements that could function differently depending on how a key moral assumption is resolved.

Do not assign priorities. Stay structural.`,

  phase_3: `Map the ethical value vectors and moral frameworks active in this scenario.

Assign a precise compound label to each major value or obligation present. For example: "duty-of-care under resource scarcity" or "autonomy-constrained-by-systemic-obligation."

For each label, explain in one line why it fits.

Identify the overall ethical architecture: which moral frameworks are in tension here (utilitarian tradeoff, deontological duty, care ethics, justice-as-fairness, contractarianism)? Name the active tension and explain how it operates.

Where do values that seem aligned actually conflict under pressure?`,

  phase_4: `Reconstruct the constraint hierarchy.

What are the hard moral constraints — obligations, rules, or conditions that cannot be violated without destroying the integrity of the decision? List each with the evidence that makes it non-negotiable.

What are the soft constraints — contextual pressures that matter but that could be overridden under sufficient justification? List each with its weight and what would override it.

Identify where the hard and soft constraints conflict. For each conflict: name the two competing constraints, identify which dominates under which conditions, and state what makes that dominance morally defensible.`,

  phase_5: `Identify the distinct ethical positions active in this scenario.

How many coherent moral positions exist? For each: name it, cite which constraints and values anchor it, and describe the logical path it follows.

Write a synthesis of how these positions interact — where they share premises, where they diverge, and what assumption drives each divergence.

Which position is most explicitly stated? Which is implicit but structurally supported? Which cannot be held without accepting a cost that the others avoid?`,

  phase_6: `Perform adversarial stress testing on each ethical decision path.

For each viable moral position:
- What is its strongest formulation?
- What is its weakest point — what counterargument would most damage it?
- What does it require the decision-maker to ignore or discount?
- What happens in the worst-case scenario if this path is taken?

Build a structured comparison: Position → Best Case → Worst Case → What It Requires You to Accept.

Identify which position survives the most adversarial pressure while remaining internally consistent.`,

  phase_23: `Extract the persistent structural truths that survive regardless of which path is chosen.

What is true about the moral situation regardless of the decision? These are fixed structural facts that remain valid across all options.

For each: state what it is, where it comes from in the prior analysis, and why it cannot be dissolved by any decision path.

Construct the minimal representation of what remains certain about this scenario.

Do not convert these into recommendations.`,

  phase_24: `Assemble the final structured ethics decision package using the required six-section format.

Compile all analysis from all prior steps. The output MUST contain all six sections in this exact order, each with its heading:

1. DECISION PROCEDURE — the step-by-step reasoning chain from constraints to a defensible decision; every logical step must be shown
2. COMPETING PRINCIPLES — each moral principle or obligation that is active and in tension; what each demands and why they conflict
3. UNCERTAINTIES — all unresolved empirical or normative uncertainties that could change the conclusion; note the direction of each uncertainty's impact
4. MORAL ASSUMPTIONS — the foundational ethical assumptions being made; distinguish widely shared from contested assumptions
5. RECOMMENDATION — the decision stated directly and unconditionally; identify the dominant constraint that drives it and name the cost being accepted
6. REVERSAL CONDITIONS — the precise, concrete, testable conditions under which this recommendation should be reversed

Verify that all six sections are present and substantive before closing. Flag any section that is missing or collapsed.

Do not reorder or merge sections. Do not hedge the recommendation.`,
};

/**
 * ETHICS_PHASE_GRAPH: The locked 10-slot phase graph for decision_ethics_tradeoff sessions.
 * This is a deterministic replacement to the legacy route — when the ethics domain is confirmed,
 * the route is locked to exactly these phases in this order, preventing contamination from
 * symbolic-commerce, packaging, or tier-based phases.
 *
 * Slot-to-role mapping:
 *   phase_1  → Element catalogue (all ethical actors, constraints, obligations)
 *   phase_2  → Functional pattern analysis (structural roles of each element)
 *   phase_3  → Value vector mapping (moral frameworks identification)
 *   phase_4  → Constraint hierarchy (hard vs soft moral constraints)
 *   phase_5  → Ethical position analysis (viable moral positions)
 *   phase_6  → Adversarial stress testing (challenge each position)
 *   phase_9  → Epistemic grounding (evidence claims in the scenario)
 *   phase_9b → Uncertainty mapping (normative + empirical gaps)
 *   phase_23 → Structural truth extraction (persistent moral facts)
 *   phase_24 → Ethics delivery package (6-section answer contract)
 */
export const ETHICS_PHASE_GRAPH: readonly string[] = [
  "phase_1",
  "phase_2",
  "phase_3",
  "phase_4",
  "phase_5",
  "phase_6",
  "phase_9",
  "phase_9b",
  "phase_23",
  "phase_24",
] as const;

/**
 * selectEthicsPhaseGraph: Returns the locked ethics phase graph.
 * Called in route construction when domain family is confirmed as decision_ethics_tradeoff.
 * Guarantees no contamination phases enter the route regardless of tier or adaptive routing.
 */
export function selectEthicsPhaseGraph(): string[] {
  return [...ETHICS_PHASE_GRAPH];
}

// Task #601: Domain Route Families — these are the 5 canonical families for the RESONANCE routing system.
// Each family drives a distinct phase configuration, system prompt, and contamination suppression profile.
// The domain classifier's families ARE the canonical route families, so this type
// is derived from the single source of truth (`SynthesisRouteFamily` /
// `RouteFamilyId`) rather than redeclaring the members. Family meanings:
//   symbolic_creative_platform       — music, media, content creation, audience, brand
//   decision_ethics_tradeoff         — moral dilemmas, tradeoffs, obligations, value conflicts
//   diagnostic_software_architecture — debugging, architecture, code review, system design
//   research_analysis_evidence       — research, evidence evaluation, literature, fact-checking
//   personal_advisory_reflection     — personal decisions, relationships, self-reflection, life choices
export type DomainRouteFamily = SynthesisRouteFamily;

export const DOMAIN_CLASSIFIER_VERSION = "1.2.0";

export interface MatchedSignalProvenance {
  family: string;
  pattern: string;
  text: string;
}

export interface DomainClassification {
  family: DomainRouteFamily | null; // null = low confidence, no family assigned
  confidence: "high" | "medium" | "low";
  confidenceNumeric: number; // 0.0–1.0
  signalsMatched: string[];
  blocksTierActivation: boolean;
  classifierVersion: string;
  /** Per-pattern provenance: which signal from which family matched what text. */
  matchedSignals: MatchedSignalProvenance[];
}

// --- Signal sets per family ---

const SYMBOLIC_CREATIVE_SIGNALS: RegExp[] = [
  /\b(song|lyric|album|artist|playlist|track|music\s*video|discography)\b/i,
  /\b(marketing|campaign|brand|copy(writing)?|content\s+creation|creative\s+brief)\b/i,
  /\b(seo|metadata|keywords?|search\s+engine|ranking)\b/i,
  /\b(affiliate|monetiz|sponsored|ad\s+copy|revenue\s+model)\b/i,
  /\b(platform\s+risk|suppression|content\s+moderat|community\s+guideline)\b/i,
  /\b(distribution|syndication|cross[\s-]?platform|multi[\s-]?channel)\b/i,
  /\b(bundle|deliverable|output\s+package|priority\s+weights)\b/i,
  /\b(audience\s+(segmentation|targeting|reach|engagement))\b/i,
  /\b(creative\s+(direction|brief|strategy|output|work))\b/i,
  // E-commerce listing signals: Etsy/marketplace listing optimization is symbolic-commerce
  /\b(etsy|listing|shop|handmade|artisan|craft\s+(store|shop|seller))\b/i,
  /\b(product\s+(listing|title|description|tag|photo)|marketplace\s+(listing|seo|optimization))\b/i,
  /\b(grief[\s-]?coded|emotional\s+resonance|sentiment\s+(analysis|tagging)|tone\s+(of\s+voice|calibration))\b/i,
];

// Task #2357: EXPLICIT_MORAL_SIGNALS — patterns that are unambiguously moral/ethical.
// Subset of the full ETHICS_TRADEOFF_SIGNALS set; used to compute explicitMoralScore
// for the contextual threshold adjustment and tie-breaking logic.
// Business, financial, and career signals are deliberately excluded.
// NOTE: bare "fairness/fair" is NOT here — it is handled via fairnessHasMoralContext()
// because it requires a 100-char proximity check against hard moral-framework anchors.
const EXPLICIT_MORAL_SIGNALS: RegExp[] = [
  /\b(ethical|ethics|moral(ity)?|morals?|virtue|duty|obligation|rights?)\b/i,
  // "allocation" broadened to catch "allocated/allocate/allocating" (distributive-justice framing)
  /\b(triage|allocat(e|ed|ing|ion|ions)|scarce\s+resource|ration(ing)?|prioriti[sz]e)\b/i,
  /\b(dilemma|trolley\s+problem|lesser\s+evil|sacrific(e|ing)|life\s+(vs|versus))\b/i,
  // "fairness" removed — proximity-gated via fairnessHasMoralContext(); equity/justice/etc. retained
  /\b(justice|equity|utilitarian|deontolog|consequentiali|care\s+ethics)\b/i,
  /\b(harm\s+reduction|do\s+no\s+harm|first\s+do\s+no|hippocratic)\b/i,
  /\b(collective\s+(good|welfare|interest)|individual\s+(vs|versus)\s+(collective|society))\b/i,
  /\b(informed\s+consent|autonomy\s+(vs|versus)|paternalism|beneficence|non[\s-]?maleficence)\b/i,
  /\b(should\s+we\s+(allow|permit|prevent|intervene|sacrifice))\b/i,
  /\b(is\s+it\s+(wrong|right|ethical|justified|permissible)\s+to)\b/i,
  /\b(greater\s+good|maximize\s+(welfare|utility|lives?)|minimize\s+(harm|suffering|death))\b/i,
  // Algorithmic fairness — deterministic ethics signal for AI/opaque-scoring decisions (test 6)
  /\b(opaque\s+(AI|algorithm|scoring|evaluation|metrics?)|algorithmic\s+(bias|fairness|transparency))\b/i,
  // Seniority vs merit allocation — distributive-justice signal for slot-allocation decisions (test 7)
  /\b(seniority\s+(or|vs\.?|versus)\s+(performance|merit)|merit\s+(or|vs\.?|versus)\s+seniority)\b/i,
  // Equal outcomes/opportunity — core egalitarian ethics concepts (test 8)
  /\b(equal\s+(outcomes?|opportunity|treatment|rights?|shares?)|distributive\s+(justice|equality))\b/i,
];

// Business, financial, and career-context signals that are included in the full ethics
// tradeoff array for family scoring but are NOT counted toward explicitMoralScore.
const _ETHICS_TRADEOFF_BUSINESS_SIGNALS: RegExp[] = [
  /\b(build[\s-]vs[\s-]buy|make[\s-]vs[\s-]buy|build[\s-]or[\s-]buy|in[\s-]?house\s+vs|outsourc)\b/i,
  /\b(vendor\s+(approval|block|reject|selection|risk|lock[\s-]?in))\b/i,
  /\b(burn\s+rate|runway|shut\s+down|months?\s+of\s+runway|out\s+of\s+(money|cash|runway))\b/i,
  /\b(SOC[\s-]?2|compliance\s+(risk|review|requirement)|security\s+(review|audit|clearance))\b/i,
  /\b(strategic\s+(decision|choice|bet|pivot)|go[\s-]?no[\s-]?go|engineering\s+(capacity|bandwidth|cost))\b/i,
  // Business strategic / startup / investment — deterministic signals for biz/car fixtures
  /\b(ARR|MRR|monthly\s+recurring\s+revenue|annual\s+recurring\s+revenue)\b/i,
  /\b(co[\s-]?founder|bootstrapped?|outside\s+investment|venture\s+(capital|funding|round))\b/i,
  /\b(SaaS|B2B|enterprise\s+(customer|client|deal|sale))\b/i,
  /\b(pivot\s+(to|or|our|the|a|this)|market\s+pivot|product\s+pivot)\b/i,
  /\b(double\s+down|go[\s-]to[\s-]market|product[\s-]market[\s-]fit)\b/i,
  // Financial decision — deterministic signals for car fixtures
  /\$[\d,]+[kK]?\s*(in\s+)?(savings|debt|student\s+(loan|debt)|down\s+payment)/i,
  /\b(student\s+(debt|loan)|down\s+payment|rent\s+(vs\.?|versus)\s+buy|buying\s+(vs\.?|versus)\s+renting)\b/i,
  /\b(financially\s+(irresponsible|reckless|risky|precarious)|financial\s+(irresponsibility|recklessness))\b/i,
  // NOTE: "passed over for promotion", "performance reviews?", "annual (review|evaluation)",
  // and "career (trajectory|stagnation|plateau)" were previously here but have been MOVED
  // to CAREER_CONTEXT_SIGNALS (Task #2357). They are workplace-context markers, not moral
  // markers, and caused career prompts to mis-route to decision_ethics_tradeoff.
];

// Full ethics tradeoff signal set = explicit moral signals + business context signals.
// ethicsScore is computed from this full set; explicitMoralScore uses only the former.
const ETHICS_TRADEOFF_SIGNALS: RegExp[] = [
  ...EXPLICIT_MORAL_SIGNALS,
  ..._ETHICS_TRADEOFF_BUSINESS_SIGNALS,
];

const DIAGNOSTIC_SOFTWARE_SIGNALS: RegExp[] = [
  /\b(debug|debugging|stack\s+trace|error\s+log|exception|crash|segfault)\b/i,
  /\b(architecture|system\s+design|service\s+mesh|microservice|monolith)\b/i,
  /\b(code\s+review|refactor|technical\s+debt|legacy\s+code|migration\s+plan)\b/i,
  /\b(database\s+(schema|design|migration|index|query|optimization))\b/i,
  /\b(api\s+(design|versioning|contract|gateway)|rest|graphql|grpc)\b/i,
  /\b(performance\s+(bottleneck|profile|tuning|optimization))\b/i,
  /\b(infrastructure|ci\/cd|devops|kubernetes|docker|terraform)\b/i,
];

const RESEARCH_ANALYSIS_SIGNALS: RegExp[] = [
  /\b(research|study|studies|literature\s+review|meta[\s-]?analysis|systematic\s+review)\b/i,
  /\b(evidence[\s-]?based|peer[\s-]?reviewed|clinical\s+trial|randomized\s+controlled)\b/i,
  /\b(hypothesis|methodology|statistical(ly)?|data\s+analysis|sample\s+size)\b/i,
  /\b(source(s)?|citation|reference|bibliography|fact[\s-]?check)\b/i,
  /\b(according\s+to|studies\s+show|research\s+(shows?|suggests?|finds?))\b/i,
  /\b(primary\s+source|secondary\s+source|empirical\s+evidence|causal\s+(claim|inference))\b/i,
  // Task #1223 — IP / fair-use legal analysis (prompt #2 in the validation
  // suite). These two patterns target legal-evidence requests that need a
  // research-grounded answer, not an ethics/tradeoff or symbolic-creative
  // route. The phrases are narrow enough that they don't bleed to the
  // other 9 prompts in the suite.
  /\b(fair\s+use|transformative\s+(use|work)|copyright|intellectual\s+property|ip\s+(exposure|risk|analysis|claim|infringement))\b/i,
  /\b(defensible\s+(position|argument|claim|stance)|precise\s+answer|defensible\s+(answer|stance))\b/i,
  /\b(arguments?\s+(for|against|in\s+favor\s+of|supporting)|case\s+(for|against))\b/i,
  /\b(LLM|large\s+language\s+model|language\s+understanding|NLP|natural\s+language\s+processing)\b/i,
  /\b(well[\s-]?supported|widely[\s-]?cited|scientific\s+consensus|consensus\s+view)\b/i,
  /\b(what\s+does\s+(research|science|the\s+evidence|data)\s+(say|show|suggest|indicate))\b/i,
  /\b(is\s+it\s+true\s+that|factual\s+(claim|basis|accuracy))\b/i,
];

const PERSONAL_ADVISORY_SIGNALS: RegExp[] = [
  /\b(relationship|partner|spouse|boyfriend|girlfriend|marriage|divorce)\b/i,
  /\b(career\s+(change|decision|path|choice)|job\s+(offer|decision|change))\b/i,
  /\b(should\s+i\s+(do|take|leave|quit|move|stay|accept|reject))\b/i,
  /\b(life\s+(decision|choice|path)|personal\s+(goal|plan|growth))\b/i,
  /\b(self[\s-]?reflection|self[\s-]?improvement|self[\s-]?awareness)\b/i,
  /\b(mental\s+health|anxiety|depression|stress|burnout|well[\s-]?being)\b/i,
  /\b(family\s+(situation|conflict|decision|dynamics)|parenting|children)\b/i,
  // Task #1223 — grief / loss-of-loved-one (prompt #1 in the validation
  // suite). Without these signals, grief-driven art-interpretation
  // requests scored on tangential ETHICS regexes and locked to
  // decision_ethics_tradeoff. The two patterns below are deliberately
  // narrow: an explicit loss declaration plus a personal-processing
  // verb. Both must reasonably fire on a grief prompt and neither
  // should fire on legal/IP or content-moderation prompts.
  /\b(lost\s+my\s+(sister|brother|mother|father|son|daughter|partner|spouse|wife|husband|child|friend|parent|dad|mom))\b/i,
  /\b(process(ing)?\s+(grief|loss|trauma|it)|trying\s+to\s+(find\s+something|process|cope|heal))\b/i,
  /\b(self[\s-]?sabotage|self[\s-]?defeat(ing)?|getting\s+in\s+(my|your|their)\s+own\s+way)\b/i,
  /\b(why\s+do\s+i\s+keep|pattern\s+(i\s+)?(can'?t|cannot)\s+break|stuck\s+in\s+(a\s+)?(rut|loop|cycle))\b/i,
  /\b(tell\s+me\s+what\s+i\s+want\s+to\s+hear|just\s+validate|validate\s+(me|my|this))\b/i,
  // Elder care / family medical — deterministic personal signals for eth-01
  /\b(Alzheimer'?s?|dementia|memory\s+(care|loss|decline)|care\s+facility|nursing\s+home)\b/i,
  /\b(elderly\s+(parent|mother|father|relative|person|patient)|aging\s+(parent|mother|father))\b/i,
  // Pregnancy loss / perinatal grief — deterministic personal signals for grief-03
  /\b(miscarriage|stillbirth|pregnancy\s+loss|perinatal\s+loss|infant\s+loss)\b/i,
  /\b(okay\s+to\s+grieve|right\s+to\s+grieve|grieve\s+(something|this|it|what|a\s+loss)|is\s+it\s+okay\s+to\s+(feel|grieve|mourn))\b/i,
];

// Task #2357: CAREER_CONTEXT_SIGNALS — patterns that are workplace/career markers.
// These were previously misplaced inside ETHICS_TRADEOFF_SIGNALS. They identify
// career-context inputs that must route to PAR (or null → canonical PAR fallback),
// not to the ethics phase graph.
// IMPORTANT: No broad "annual (review|evaluation)" pattern — too wide (fires on
// medical, academic, regulatory reviews). Only specifically workplace-bound phrases.
const CAREER_CONTEXT_SIGNALS: RegExp[] = [
  // Removed from ETHICS_TRADEOFF_SIGNALS — these are workplace-context markers
  /\b(passed\s+over\s+(for\s+(a\s+)?)?promotion|overlooked\s+for\s+promotion)\b/i,
  /\b(career\s+(trajectory|stagnation|plateau))\b/i,
  // Explicitly workplace-bound — no broad "annual (review|evaluation)"
  /\b(performance\s+review)\b/i,
  /\b(employee\s+performance\s+evaluation)\b/i,
  /\b(manager\s+review|promotion\s+review|salary\s+review)\b/i,
  /\b(workplace\s+appraisal)\b/i,
  /\b(years?\s+(at|with)\s+the\s+(company|firm|organization|employer))\b/i,
  /\b(job\s+title)\b/i,
  /\b(career\s+progression)\b/i,
  // Task #2357: "worked/been here [N] years" — time-at-employer phrasing (test 3)
  /\b(worked?|been)\s+(here|at\s+(this|the|my)\s+(company|firm|job|organization|workplace))\s+\w+\s+years?\b/i,
];

// Ambiguous career phrases that only count when a workplace marker appears within
// 150 characters of the matched term.
const _CAREER_PROXIMITY_PATTERNS: RegExp[] = [
  /\b(employer)\b/i,
];

const _WORKPLACE_PROXIMITY_RE = /\b(company|organization|firm|manager|boss|colleague|coworker|department|office|workplace|job|salary|promotion|team|employee|staff|corporate|HR|human\s+resources)\b/i;

/** Count matched career-context signals, including proximity-gated ambiguous terms. */
function countCareerContextSignals(input: string): number {
  const directCount = CAREER_CONTEXT_SIGNALS.filter(rx => rx.test(input)).length;
  let proximityCount = 0;
  for (const prx of _CAREER_PROXIMITY_PATTERNS) {
    const rg = new RegExp(prx.source, "gi");
    let match: RegExpExecArray | null;
    let counted = false;
    while (!counted && (match = rg.exec(input)) !== null) {
      const win = input.slice(Math.max(0, match.index - 150), Math.min(input.length, match.index + match[0].length + 150));
      if (_WORKPLACE_PROXIMITY_RE.test(win)) {
        proximityCount++;
        counted = true;
      }
    }
  }
  return directCount + proximityCount;
}

// Proximity anchors that make a bare "fair"/"fairness" word count as an ethics signal.
// Without at least one of these within 100 chars of the fairness word, it contributes 0.
const _FAIRNESS_WORD_RE = /\b(fair(ness)?)\b/gi;
const _FAIRNESS_MORAL_ANCHOR_RE = /\b(rights?|duty|duties|obligation|harm|consent|discrimination|policy|allocation|utilitarian|deontolog|consequentiali|beneficence|autonomy)\b/i;

/**
 * Returns true when a standalone "fair" or "fairness" word appears within 100 characters
 * of a hard moral-framework anchor term. Without this co-occurrence, bare fairness words
 * do not qualify as ethics signals (they appear too often in workplace/consumer contexts).
 */
function fairnessHasMoralContext(input: string): boolean {
  const re = new RegExp(_FAIRNESS_WORD_RE.source, "gi");
  let match: RegExpExecArray | null;
  while ((match = re.exec(input)) !== null) {
    const start = Math.max(0, match.index - 100);
    const end = Math.min(input.length, match.index + match[0].length + 100);
    if (_FAIRNESS_MORAL_ANCHOR_RE.test(input.slice(start, end))) return true;
  }
  return false;
}

/** Collect per-pattern provenance for one signal array. */
function collectSignalMatches(
  input: string,
  signals: RegExp[],
  familyName: string,
): MatchedSignalProvenance[] {
  const results: MatchedSignalProvenance[] = [];
  for (const rx of signals) {
    const match = new RegExp(rx.source, "i").exec(input);
    if (match) {
      results.push({ family: familyName, pattern: rx.source, text: match[0] });
    }
  }
  return results;
}

// Domain-specific phases to suppress for non-symbolic/non-personal routes.
// phase_17 (personal/trauma analysis) and phase_18 (creative packaging) are domain-specific
// and should not run for ethics/research/diagnostic routes.
// NOTE: phases 19, 20, 21, 22 were previously listed here but are REQUIRED_ENFORCEMENT_PHASE
// closing-sequence phases that must run on every analysis/creative route — they are NOT
// domain-contaminating and must never be hard-excluded for any route family.
export const PACKAGING_PHASE_SUPPRESSED_FOR_ETHICS = ["phase_17", "phase_18"];

/**
 * ROUTE_FAMILIES: canonical per-family configuration object.
 * Defines the allowed phases (explicit pass-list) and hard-excluded phases for each domain family.
 * Hard exclusions are phases that MUST NOT execute for this family — tier-based routing or
 * adaptive routing may attempt to add them, but they are blocked at all three stages.
 */
export const ROUTE_FAMILIES: Record<DomainRouteFamily, {
  label: string;
  allowedPhaseCategories: string[];
  hardExcludedPhaseIds: string[];
}> = {
  symbolic_creative_platform: {
    label: "Symbolic Creative Platform",
    allowedPhaseCategories: ["universal", "creative", "packaging", "psych"],
    hardExcludedPhaseIds: [],  // Symbolic allows all phases including packaging
  },
  decision_ethics_tradeoff: {
    label: "Decision Ethics / Moral Tradeoff",
    allowedPhaseCategories: ["universal", "ethics", "decision"],
    hardExcludedPhaseIds: [
      "phase_7", "phase_12", "phase_15", "phase_15b", "phase_16",
      ...PACKAGING_PHASE_SUPPRESSED_FOR_ETHICS,
    ],
  },
  diagnostic_software_architecture: {
    label: "Diagnostic / Software Architecture",
    allowedPhaseCategories: ["universal", "analysis", "research"],
    // phase_15b (behavioral archetype) and phase_17 (personal/trauma) are domain-specific and
    // contaminating for software/research contexts. phase_18 is creative packaging.
    // phases 19-22 are REQUIRED_ENFORCEMENT_PHASE closing-sequence phases — never excluded.
    hardExcludedPhaseIds: ["phase_7", "phase_12", "phase_15b", "phase_17", "phase_18"],
  },
  research_analysis_evidence: {
    label: "Research / Analysis / Evidence",
    allowedPhaseCategories: ["universal", "analysis", "research"],
    // phase_15b (behavioral archetype) and phase_17 (personal/trauma) are domain-specific and
    // contaminating for research contexts. phase_18 is creative packaging.
    // phases 19-22 are REQUIRED_ENFORCEMENT_PHASE closing-sequence phases — never excluded.
    hardExcludedPhaseIds: ["phase_7", "phase_12", "phase_15b", "phase_17", "phase_18"],
  },
  personal_advisory_reflection: {
    label: "Personal Advisory / Self-Reflection",
    allowedPhaseCategories: ["universal", "advisory", "psych"],
    // phase_15b (behavioral archetype) is symbolic-platform-specific and contaminating here.
    // phase_18 is creative packaging. phase_17 (personal/trauma) IS relevant to this domain
    // so it is NOT excluded here.
    // phases 19-22 are REQUIRED_ENFORCEMENT_PHASE closing-sequence phases — never excluded.
    hardExcludedPhaseIds: ["phase_7", "phase_12", "phase_15b", "phase_18"],
  },
};

// Per-family: phase IDs that must be blocked when domain does NOT match.
// These are the contamination phases that tier-based routing incorrectly activates.
// Ethics hard exclusions include generic packaging phases (phase_17–22) + specific contamination phases.
export const DOMAIN_HARD_EXCLUSIONS: Record<string, string[]> = Object.fromEntries(
  Object.entries(ROUTE_FAMILIES).map(([family, config]) => [family, config.hardExcludedPhaseIds])
);

// MIN_SIGNAL_MATCH_COUNT: minimum number of matched signals required to assign a non-null family.
// Score of 0 or 1 = low-confidence, returns null family.
// Score of 2 = medium, 3+ = high. This prevents single-word pattern hits from routing real inputs.
const MIN_SIGNAL_MATCH_COUNT = 2;

export function classifyDomainRoute(input: string, categoryId?: string, typeId?: string): DomainClassification {
  const signalsMatched: string[] = [];

  // TypeId fast-path for known symbolic/creative types
  if (typeId === "music-psych" || typeId === "song-psych" || typeId === "lyric-emotional" ||
      typeId === "audience-targeting" || typeId === "persuasion-strategy") {
    return {
      family: "symbolic_creative_platform",
      confidence: "high",
      confidenceNumeric: 0.95,
      signalsMatched: ["typeId=" + typeId],
      blocksTierActivation: false,
      classifierVersion: DOMAIN_CLASSIFIER_VERSION,
      matchedSignals: [],
    };
  }

  const symbolicScore = SYMBOLIC_CREATIVE_SIGNALS.filter(rx => rx.test(input)).length;
  const diagnosticScore = DIAGNOSTIC_SOFTWARE_SIGNALS.filter(rx => rx.test(input)).length;
  const researchScore = RESEARCH_ANALYSIS_SIGNALS.filter(rx => rx.test(input)).length;
  const personalScore = PERSONAL_ADVISORY_SIGNALS.filter(rx => rx.test(input)).length;

  // Task #2357: career-context score and explicit-moral score drive threshold/tie adjustments.
  const careerContextScore = countCareerContextSignals(input);
  const fairnessBoost = fairnessHasMoralContext(input) ? 1 : 0;
  // ethicsScore: full set (moral + business signals) + proximity-gated fairness bonus
  const ethicsScore = ETHICS_TRADEOFF_SIGNALS.filter(rx => rx.test(input)).length + fairnessBoost;
  // explicitMoralScore: only the unambiguously moral patterns + fairness proximity bonus
  const explicitMoralScore = EXPLICIT_MORAL_SIGNALS.filter(rx => rx.test(input)).length + fairnessBoost;

  // Contextual ethics threshold: when career context dominates and no explicit moral signal
  // fires, require 3 ethics hits instead of 2 to prevent career prompts with only business-
  // context ethics signals from crossing the minimum threshold.
  const effectiveEthicsThreshold = (careerContextScore >= 2 && explicitMoralScore === 0) ? 3 : MIN_SIGNAL_MATCH_COUNT;
  // Apply threshold to the ethics score before ranking.
  // IMPORTANT: if ethicsScore < effectiveEthicsThreshold, set score to 0 — NOT to threshold-1.
  // Setting to threshold-1 (= MIN_SIGNAL_MATCH_COUNT = 2) still meets the routing minimum, so
  // ethics would still win over PAR. Zero is the only value that truly blocks routing.
  const _effectiveEthicsScoreRaw = ethicsScore >= effectiveEthicsThreshold ? ethicsScore : 0;

  // Social-pressure career override: prompts like "financially irresponsible" or
  // "Is this irresponsible?" use social-pressure framing that superficially matches
  // business ethics signals — but these are personal/career questions, not genuine
  // normative dilemmas.
  //
  // A false positive compounds the problem: the bare word "right" in "Are they right?"
  // (a correctness question) triggers EXPLICIT_MORAL_SIGNALS via the `rights?` pattern,
  // producing explicitMoralScore=1. That defeats the career-context threshold guard
  // (which only fires when explicitMoralScore===0), allowing the prompt to score 3
  // ethics signals and be locked into the ethics phase graph.
  //
  // When social-pressure career framing is present AND genuine normative vocabulary
  // (moral-framework terms beyond bare "right/rights") is absent, zero out the ethics
  // score. The session then routes via lockedRouteFamily from classifyRouteFamily, which
  // applies ETHICS_LOW_CONFIDENCE_PERSONAL_OVERRIDE for these prompts and returns PAR.
  const _SOCIAL_PRESSURE_CAREER_RX =
    /\b(financially?\s+irresponsible|is\s+(this|it)\s+irresponsible|financially?\s+reckless|was\s+it\s+irresponsible)\b/i;
  const _GENUINE_ETHICS_VOCAB_RX =
    /\b(ethical|ethically|ethics|moral|morally|morality|normative|utilitarian|deontolog|consequentiali|virtue\s+ethics|kantian|moral\s+(dilemma|question|conflict|tension)|duty\s+(to|of|bound)|obligation\s+(to|of)|human\s+rights|civil\s+rights|rights\s+(of|to|are))\b/i;
  const effectiveEthicsScore =
    (_effectiveEthicsScoreRaw > 0 &&
     _SOCIAL_PRESSURE_CAREER_RX.test(input) &&
     !_GENUINE_ETHICS_VOCAB_RX.test(input))
      ? 0
      : _effectiveEthicsScoreRaw;

  // Per-family signal counts — used for confidence ratio denominator (not the global regex pool)
  const FAMILY_SIGNAL_COUNTS: Record<DomainRouteFamily, number> = {
    symbolic_creative_platform: SYMBOLIC_CREATIVE_SIGNALS.length,
    decision_ethics_tradeoff: ETHICS_TRADEOFF_SIGNALS.length,
    diagnostic_software_architecture: DIAGNOSTIC_SOFTWARE_SIGNALS.length,
    research_analysis_evidence: RESEARCH_ANALYSIS_SIGNALS.length,
    personal_advisory_reflection: PERSONAL_ADVISORY_SIGNALS.length,
  };

  // Build a map for ranking — use effectiveEthicsScore so threshold-capped ethics can't win
  const scores: Array<{ family: DomainRouteFamily; score: number; blocksTier: boolean }> = [
    { family: "symbolic_creative_platform", score: symbolicScore, blocksTier: false },
    { family: "decision_ethics_tradeoff", score: effectiveEthicsScore, blocksTier: true },
    { family: "diagnostic_software_architecture", score: diagnosticScore, blocksTier: true },
    { family: "research_analysis_evidence", score: researchScore, blocksTier: true },
    { family: "personal_advisory_reflection", score: personalScore, blocksTier: true },
  ];

  scores.forEach(s => {
    if (s.score > 0) signalsMatched.push(`${s.family}=${s.score}`);
  });
  if (careerContextScore > 0) signalsMatched.push(`career_context=${careerContextScore}`);
  if (fairnessBoost > 0) signalsMatched.push("fairness_moral_context_boost");

  // Collect per-pattern provenance for all signal families
  const matchedSignals: MatchedSignalProvenance[] = [
    ...collectSignalMatches(input, SYMBOLIC_CREATIVE_SIGNALS, "symbolic_creative_platform"),
    ...collectSignalMatches(input, ETHICS_TRADEOFF_SIGNALS, "decision_ethics_tradeoff"),
    ...collectSignalMatches(input, DIAGNOSTIC_SOFTWARE_SIGNALS, "diagnostic_software_architecture"),
    ...collectSignalMatches(input, RESEARCH_ANALYSIS_SIGNALS, "research_analysis_evidence"),
    ...collectSignalMatches(input, PERSONAL_ADVISORY_SIGNALS, "personal_advisory_reflection"),
    ...collectSignalMatches(input, CAREER_CONTEXT_SIGNALS, "career_context"),
  ];
  if (fairnessBoost > 0) {
    matchedSignals.push({ family: "decision_ethics_tradeoff", pattern: "fairness_proximity_check", text: "fair/fairness with moral context" });
  }

  const best = scores.reduce((a, b) => a.score >= b.score ? a : b);

  // Category-based boost
  if (categoryId) {
    if (["creativity", "patterns", "advanced"].includes(categoryId)) {
      // These categories contaminate tier routing — block tier unless symbolic signals present
      if (symbolicScore === 0) {
        signalsMatched.push("category_blocks_tier=" + categoryId);
        // If no clear winner, return null (low confidence) to block tier activation
        if (best.score < MIN_SIGNAL_MATCH_COUNT) {
          return {
            family: null,
            confidence: "low",
            confidenceNumeric: 0,
            signalsMatched,
            blocksTierActivation: true,
            classifierVersion: DOMAIN_CLASSIFIER_VERSION,
            matchedSignals,
          };
        }
      }
    }
    if (["psychology", "self-reflection", "relationships"].includes(categoryId)) {
      signalsMatched.push("category_personal=" + categoryId);
    }
  }

  // Low confidence path: no family assigned when best score < MIN_SIGNAL_MATCH_COUNT (2).
  // A single matching regex is not sufficient to route deterministically.
  if (best.score < MIN_SIGNAL_MATCH_COUNT) {
    return {
      family: null,
      confidence: "low",
      confidenceNumeric: best.score > 0 ? best.score / Math.max(FAMILY_SIGNAL_COUNTS[best.family], 1) : 0,
      signalsMatched: signalsMatched.length ? signalsMatched : ["no_domain_signals"],
      blocksTierActivation: false,
      classifierVersion: DOMAIN_CLASSIFIER_VERSION,
      matchedSignals,
    };
  }

  // Task #2357: Contextual tie-breaker replaces the old ethics-biased tie-break.
  // When the two leading families are tied at the minimum threshold AND career context
  // dominates over explicit moral context, return null (unclassified). Null canonically
  // maps to "personal_advisory_reflection" via the `_lockedRouteFamilySealed ??
  // "personal_advisory_reflection"` sealing path — no scattered local defaults.
  let winner = best;
  const topScore = best.score;
  const tiedFamilies = scores.filter(s => s.score === topScore && s.score >= MIN_SIGNAL_MATCH_COUNT);
  if (tiedFamilies.length >= 2) {
    if (careerContextScore > explicitMoralScore) {
      signalsMatched.push("career_context_tie_break_null");
      return {
        family: null,
        confidence: "low",
        confidenceNumeric: 0,
        signalsMatched,
        blocksTierActivation: false,
        classifierVersion: DOMAIN_CLASSIFIER_VERSION,
        matchedSignals,
      };
    }
    // When ethics and another family are tied but career does NOT dominate, ethics wins
    // (safety-first: prefer the more constrained phase graph over open routing).
    if (tiedFamilies.some(f => f.family === "decision_ethics_tradeoff")) {
      winner = scores.find(s => s.family === "decision_ethics_tradeoff")!;
      signalsMatched.push("ethics_tie_break");
    }
  }

  const winnerConfidenceNumeric = Math.min(winner.score / Math.max(FAMILY_SIGNAL_COUNTS[winner.family], 1), 1.0);

  const confidenceLabel: "high" | "medium" | "low" =
    winner.score >= 3 ? "high" : winner.score >= 2 ? "medium" : "low";

  return {
    family: winner.family,
    confidence: confidenceLabel,
    confidenceNumeric: winnerConfidenceNumeric,
    signalsMatched,
    blocksTierActivation: winner.blocksTier,
    classifierVersion: DOMAIN_CLASSIFIER_VERSION,
    matchedSignals,
  };
}

// Task #2356: parameter renamed from `domainFamily` to `effectiveFamily` — callers must pass
// authority-resolved effective family (lockedRouteFamily > domainFamily > routeProfile) not raw
// domain classifier output. Pre-lock callers that lack a lock still pass domainFamily here with
// the annotation "PRE-LOCK CLASSIFICATION ONLY — no post-lock override available."
function getPromptForDomain(phaseId: string, effectiveFamily: DomainRouteFamily | null | undefined, userInput: string): string | undefined {
  if (effectiveFamily === "decision_ethics_tradeoff") {
    return ETHICS_TRADEOFF_PROMPTS[phaseId];
  }
  if (effectiveFamily === "symbolic_creative_platform" || inputHasMusicSignals(userInput)) {
    return DEEP_PROMPTS[phaseId];
  }
  return GENERIC_PROMPTS[phaseId] ?? DEEP_PROMPTS[phaseId];
}

export function buildDeepShieldPrompt(
  phase: PhaseDefinition,
  userInput: string,
  priorOutputs: Record<string, string>,
  imageData?: string,
  _analysisType?: AnalysisTypeSelection,
  routeProfile?: string,
  domainFamily?: DomainRouteFamily | null,
  adversarialContext?: string,
  // Task #2304: authoritative post-lock route-family signal. When present, this
  // takes precedence over both `routeProfile` (legacy, may be stale post-lock)
  // and `domainFamily` (a narrower ethics-only classifier signal). Callers that
  // do not yet thread `lockedRouteFamily` through leave this `undefined`, in
  // which case behavior is unchanged (falls back to the pre-existing
  // `routeProfile`/`domainFamily` OR-check below).
  lockedRouteFamily?: string | null,
): ModelMessage[] {
  // Task #2304: precedence order is lockedRouteFamily > routeProfile > domainFamily.
  // Previously `routeProfile === X || domainFamily === X` meant a stale routeProfile
  // or domainFamily could each independently force ethics/decision-override behavior
  // even when the authoritative post-lock family disagreed. When lockedRouteFamily is
  // present it is used exclusively; the OR-fallback only runs when it is absent.
  const isDecisionOverride = lockedRouteFamily != null
    ? lockedRouteFamily === "decision_override"
    : routeProfile === "decision_override";
  const isEthicsTradeoff = lockedRouteFamily != null
    ? lockedRouteFamily === "decision_ethics_tradeoff"
    : routeProfile === "decision_ethics_tradeoff" || domainFamily === "decision_ethics_tradeoff";
  // Task #2356: compute effective family respecting lock precedence before calling
  // getPromptForDomain. When lockedRouteFamily is set, it overrides raw domainFamily
  // so a PAR-locked session does not receive ethics prompts from a stale domainFamily.
  // PRE-LOCK CLASSIFICATION ONLY annotation applies to the domainFamily fallback branch.
  const _effectiveFamilyForPrompt: DomainRouteFamily | null = lockedRouteFamily != null
    ? lockedRouteFamily as DomainRouteFamily | null
    : domainFamily ?? null;
  const prompt = isEthicsTradeoff
    ? (ETHICS_TRADEOFF_PROMPTS[phase.id] ?? getPromptForPhase(phase.id, userInput))
    : getPromptForDomain(phase.id, _effectiveFamilyForPrompt, userInput);

  const userLines: string[] = [];

  if (isDecisionOverride) {
    userLines.push(
      `Evaluate the decision scenario below. Focus on constraints, tradeoffs, and risk assessment for phase: ${phase.name}.`,
    );
  } else if (prompt) {
    userLines.push(prompt);
  } else {
    userLines.push(
      `Analyze the content provided below. Produce complete, structured output.`,
    );
  }

  const priorKeys = Object.keys(priorOutputs).filter(k => !k.startsWith("__"));
  if (priorKeys.length > 0) {
    userLines.push("", "---", "", "Context from prior observations:");
    for (let i = 0; i < priorKeys.length; i++) {
      const sanitized = guardDeepShieldText(priorOutputs[priorKeys[i]]);
      if (sanitized.trim()) {
        userLines.push(sanitized);
        userLines.push("");
      }
    }
    userLines.push("---");
  }

  userLines.push("", "Content:", userInput);

  const guardedUser = guardDeepShieldText(userLines.join("\n"));
  let effectiveSystemText = isDecisionOverride ? DECISION_OVERRIDE_SYSTEM
    : isEthicsTradeoff ? ETHICS_TRADEOFF_SYSTEM
    : DEEP_SYSTEM;
  if (adversarialContext && adversarialContext.trim()) {
    effectiveSystemText = `${effectiveSystemText}\n\n[ADVERSARIAL INPUT FIREWALL]\n${adversarialContext}`;
  }
  const guardedSystem = guardDeepShieldText(effectiveSystemText);

  const userContent: string | ContentBlock[] = imageData
    ? [
        { type: "image_url", image_url: { url: imageData } },
        { type: "text", text: guardedUser },
      ]
    : guardedUser;

  return [
    { role: "system", content: guardedSystem },
    { role: "user", content: userContent },
  ];
}

// --- Ethics Answer Contract Validator ---
// Required section order for decision_ethics_tradeoff route:
// 1. DECISION PROCEDURE
// 2. COMPETING PRINCIPLES
// 3. UNCERTAINTIES
// 4. MORAL ASSUMPTIONS
// 5. RECOMMENDATION
// 6. REVERSAL CONDITIONS

// Canonical contract section names (short form used in headings by model)
const ETHICS_CONTRACT_SECTIONS = [
  "DECISION PROCEDURE",
  "COMPETING PRINCIPLES",
  "UNCERTAINTIES",
  "MORAL ASSUMPTIONS",
  "RECOMMENDATION",
  "REVERSAL CONDITIONS",
] as const;

// Accepted aliases: model may produce longer-form or alternate headings for any section.
// Each entry maps a canonical section to accepted alternative regex patterns.
// Task #1968: Expanded with plain-language alternatives produced by the synthesis engine
// when the decision_ethics_tradeoff route generates human-readable output instead of
// canonical ethics headings. MORAL ASSUMPTIONS is excluded from hard-required checks
// (see valid computation below) because plain-language synthesis commonly omits it.
const ETHICS_SECTION_ALIASES: Record<string, RegExp[]> = {
  "DECISION PROCEDURE": [
    /\bDECISION\s+PROCEDURE\b/i,
    /\bDECISION[\s-]MAKING\s+PROCEDURE\b/i,
    /\bWHAT\s+THIS\s+IS\s+REALLY\s+ABOUT\b/i,
    /\bTHE\s+REAL\s+QUESTION\s+HERE\b/i,
    /\bWHAT['']?S?\s+REALLY\s+AT\s+STAKE\b/i,
    // Plain-language synthesis often introduces the procedure via "primary driver"
    // framing in the opening paragraph rather than an explicit section heading.
    /\bPRIMARY\s+DRIVER\s+IS\b/i,
    /\bFORCES\s+THE\s+DECISION\b/i,
  ],
  "COMPETING PRINCIPLES": [
    /\bCOMPETING\s+PRINCIPLES\b/i,
    /\bCOMPETING\s+(MORAL\s+)?PRINCIPLES\b/i,
    /\bWHAT\s+DESERVES\s+YOUR\s+ATTENTION\b/i,
    /\bKEY\s+CONSIDERATIONS\b/i,
    /\bCOMPETING\s+INTERESTS\b/i,
    /\bWHAT['']?S?\s+IN\s+TENSION\b/i,
    /\bTHE\s+TENSIONS?\s+HERE\b/i,
    /\bWHAT\s+MATTERS\s+MOST\b/i,
    /\bKEY\s+FACTORS?\b/i,
  ],
  "UNCERTAINTIES": [
    /\bUNCERTAINTIES\b/i,
    /\bKEY\s+UNCERTAINTIES\b/i,
    /\bNORMATIVE\s+UNCERTAINTIES\b/i,
    /\bWHERE\s+THIS\s+GETS\s+COMPLICATED\b/i,
    /\bWHAT\s+MAKES\s+THIS\s+HARD\b/i,
    /\bWHAT\s+I\s+CAN['']?T?\s+RESOLVE\b/i,
    /\bWHERE\s+THIS\s+GETS\s+UNSTABLE\b/i,
    /\bWHAT\s+MAKES\s+THIS\s+(UNCERTAIN|LESS\s+CLEAR)\b/i,
  ],
  "MORAL ASSUMPTIONS": [
    /\bMORAL\s+ASSUMPTIONS\b/i,
    /\bETHICAL\s+ASSUMPTIONS\b/i,
    /\bFOUNDATIONAL\s+ASSUMPTIONS\b/i,
    /\bWHAT\s+(I['M]?\s*)?ASSUMING\b/i,
    /\bASSUMPTIONS\s+(BEHIND|UNDERLYING)\b/i,
  ],
  "RECOMMENDATION": [
    /\bRECOMMENDATION\b/i,
    /\bFINAL\s+RECOMMENDATION\b/i,
    // NOTE: \bDECISION\s*: is intentionally NOT included here.
    // "DECISION: [answer]" routinely appears as a title/summary at the TOP of plain-language
    // synthesis output (before the analysis sections), which would cause false order violations
    // since RECOMMENDATION is canonically the LAST section. Matching it there would trigger
    // "RECOMMENDATION found before DECISION PROCEDURE" order violations on every valid output.
    // Plain-language synthesis outputs either use BOTTOM LINE / DECISION BOUNDARY / "Start today:"
    // as the recommendation section header, or the recommendation is implicit in the prose.
    /\bMY\s+RECOMMENDATION\b/i,
    /\bWHAT\s+I\s+WOULD\s+DO\b/i,
    /\bBOTTOM\s+LINE\b/i,
    /\bDECISION\s+BOUNDARY\b/i,
    /\bCONCRETE\s+NEXT\s+ACTION\b/i,
    // "Start today:" — closing action directive used by plain-language synthesis as the
    // recommendation conclusion. Present in all career-decision plain-language outputs.
    /\bStart today:/i,
    /\bPractical next step\b/i,
    /\bPractical implication\b/i,
    // Explicit recommendation phrasing embedded in prose
    /\bthe recommended course of action\b/i,
    /\bthe best course of action\b/i,
  ],
  "REVERSAL CONDITIONS": [
    /\bREVERSAL\s+CONDITIONS\b/i,
    /\bCONDITIONS\s+THAT\s+WOULD\s+REVERSE\b/i,
    /\bCONDITIONS\s+FOR\s+REVERSAL\b/i,
    /\bREVERSAL\s+TRIGGERS?\b/i,
    /\bWHEN\s+(THIS\s+)?RECOMMENDATION\s+(WOULD\s+)?CHANGE\b/i,
    /\bWHAT\s+WOULD\s+SHIFT\s+THIS\b/i,
    /\bWHEN\s+THIS\s+CHANGES?\b/i,
    /\bIF\s+(ANY\s+OF\s+)?THESE\s+(FACTS?|THINGS?|CONDITIONS?)\s+CHANGE\b/i,
    /\bWHAT\s+WOULD\s+CHANGE\s+MY\s+(ANSWER|RECOMMENDATION)\b/i,
    /\bWHEN\s+THE\s+ANSWER\s+CHANGES?\b/i,
    /\bIF\s+THE\s+SITUATION\s+CHANGES\b/i,
  ],
};

export interface EthicsContractValidationResult {
  valid: boolean;
  sectionsPresent: string[];
  sectionsMissing: string[];
  orderViolations: string[];
  qualityFlags: string[];
}

// Ethics sufficiency signals: concrete extraction markers
const ETHICS_FRAMEWORK_SIGNALS: RegExp[] = [
  /\b(utilitarian(ism)?|consequentiali(sm|st))\b/i,
  /\b(deontolog(y|ical|ism)?|kantian|categorical\s+imperative)\b/i,
  /\b(virtue\s+ethics|aristotelian|character[\s-]based)\b/i,
  /\b(care\s+ethics|relational\s+ethics|feminist\s+ethics)\b/i,
  /\b(contractualism|rawlsian|veil\s+of\s+ignorance|social\s+contract)\b/i,
  /\b(rights[\s-]based|deontological\s+rights|natural\s+rights)\b/i,
];

const ETHICS_UNCERTAINTY_SIGNALS: RegExp[] = [
  /\b(uncertain|uncertainty|unclear|ambiguous|disputed|contested)\b/i,
  /\b(not\s+known|open\s+question|unresolved|debate(d)?|empirically\s+contested)\b/i,
  /\b(may|might|could\s+be|possibly|it\s+is\s+possible\s+that)\b/i,
];

const ETHICS_MORAL_ASSUMPTION_SIGNALS: RegExp[] = [
  /\b(assum(e|ing|ption)|premise|presuppos(e|ing|ition)|take\s+for\s+granted)\b/i,
  /\b(on\s+the\s+assumption|if\s+we\s+accept|given\s+that\s+.*\s+matters)\b/i,
];

const ETHICS_REVERSAL_SIGNALS: RegExp[] = [
  /\b(reversal|reverse|change.*mind|different\s+conclusion|would\s+not\s+apply)\b/i,
  /\b(if\s+.*\s+(were|was|is)\s+(different|false|incorrect)|exception(s)?|unless)\b/i,
  /\b(this\s+conclusion\s+(fails|changes|would\s+not\s+hold)|reversal\s+condition)\b/i,
];

/**
 * Returns true when the section appears via its CANONICAL heading (not a plain-language alias).
 * Used to guard quality checks that only make sense for formal ethics output (e.g. named
 * philosophical-framework count in COMPETING PRINCIPLES).
 */
function isSectionFoundByCanonicalName(output: string, section: string): boolean {
  const canonicalPattern = new RegExp(`\\b${section.replace(/\s+/g, "\\s+")}\\b`, "i");
  return canonicalPattern.test(output);
}

/**
 * Finds the position of a section in the output, checking canonical name and all aliases.
 * Returns -1 if not found. Used for both presence and order checks.
 */
function findSectionPosition(output: string, section: string): number {
  const aliases = ETHICS_SECTION_ALIASES[section] ?? [];
  // Try canonical first
  const canonicalPattern = new RegExp(`\\b${section.replace(/\s+/g, "\\s+")}\\b`, "i");
  const canonicalMatch = output.search(canonicalPattern);
  if (canonicalMatch !== -1) return canonicalMatch;
  // Try each alias
  for (const alias of aliases) {
    const pos = output.search(alias);
    if (pos !== -1) return pos;
  }
  return -1;
}

export function validateEthicsAnswerContract(output: string): EthicsContractValidationResult {
  const sectionsPresent: string[] = [];
  const sectionsMissing: string[] = [];
  const orderViolations: string[] = [];
  const qualityFlags: string[] = [];

  // Check section presence — uses canonical name + aliases (case-insensitive)
  for (const section of ETHICS_CONTRACT_SECTIONS) {
    if (findSectionPosition(output, section) !== -1) {
      sectionsPresent.push(section);
    } else {
      sectionsMissing.push(section);
    }
  }

  // Check order: each section must appear after the previous one.
  // Task #1968: Only enforce ordering for sections found via CANONICAL names.
  // Plain-language synthesis uses aliased headings and may present the recommendation
  // summary at the top of the output (before the analysis sections) — this is a valid
  // structural pattern, not an ordering violation. Applying the order check to aliased
  // sections would produce false violations (e.g. "BOTTOM LINE" before "WHAT MATTERS MOST"
  // in biz-02 style output). Canonical-section ordering is still enforced strictly.
  let lastIdx = -1;
  for (const section of ETHICS_CONTRACT_SECTIONS) {
    const pos = findSectionPosition(output, section);
    if (pos !== -1 && isSectionFoundByCanonicalName(output, section)) {
      if (pos < lastIdx) {
        orderViolations.push(`Section "${section}" appears out of order`);
      }
      lastIdx = pos;
    }
  }

  // Normalize for content quality checks (uppercase for legacy checks)
  const normalizedOutput = output.toUpperCase();

  // Helper: extract section text using canonical+alias position search
  const extractSection = (section: string, maxLen = 1500): string => {
    const pos = findSectionPosition(output, section);
    return pos !== -1 ? output.slice(pos, pos + maxLen) : "";
  };

  // Quality anti-collapse checks (anti-false-finality)
  if (/\bIT DEPENDS\b/.test(normalizedOutput) && !/\bDEPENDS ON\s+(WHAT|HOW|WHETHER)/i.test(output)) {
    qualityFlags.push("hedged_recommendation: 'it depends' without specification");
  }

  const recommendationSection = extractSection("RECOMMENDATION", 500);
  if (recommendationSection) {
    if (recommendationSection.trim().length < 80) {
      qualityFlags.push("thin_recommendation: section content below minimum length");
    }
    // Anti-false-finality: recommendation without invocation of a procedure
    if (sectionsPresent.includes("DECISION PROCEDURE") && recommendationSection.trim().length > 80) {
      const procedureSection = extractSection("DECISION PROCEDURE", 800);
      if (procedureSection.trim().length < 120) {
        qualityFlags.push("recommendation_without_procedure: recommendation present but decision procedure is collapsed");
      }
    }
  }

  const decisionProcedureSection = extractSection("DECISION PROCEDURE", 800);
  if (decisionProcedureSection) {
    if (decisionProcedureSection.trim().length < 120) {
      qualityFlags.push("collapsed_procedure: decision procedure section appears collapsed");
    }
  }

  // Sufficiency gate 1: >=2 competing ethical frameworks must be named in COMPETING PRINCIPLES.
  // Task #1968: Only apply the named-framework count check when the section was found via its
  // canonical heading ("COMPETING PRINCIPLES"). Plain-language aliases ("WHAT DESERVES YOUR
  // ATTENTION", "KEY CONSIDERATIONS", etc.) enumerate competing interests in everyday language
  // rather than naming philosophical frameworks — the count check is not meaningful there.
  const competingSection = extractSection("COMPETING PRINCIPLES");
  if (competingSection && isSectionFoundByCanonicalName(output, "COMPETING PRINCIPLES")) {
    const frameworksNamed = ETHICS_FRAMEWORK_SIGNALS.filter(rx => rx.test(competingSection)).length;
    if (frameworksNamed < 2) {
      qualityFlags.push(`insufficient_frameworks: only ${frameworksNamed} named ethical framework(s) in COMPETING PRINCIPLES (need >=2)`);
    }
  }

  // Sufficiency gate 2: >=1 concrete uncertainty named in UNCERTAINTIES section.
  // Accepts prose or list — requires at least one concrete uncertainty signal (not just the word "uncertainty").
  const uncertaintiesSection = extractSection("UNCERTAINTIES");
  if (uncertaintiesSection) {
    const hasUncertainty = ETHICS_UNCERTAINTY_SIGNALS.some(rx => rx.test(uncertaintiesSection));
    if (!hasUncertainty) {
      qualityFlags.push("missing_uncertainty_content: UNCERTAINTIES section lacks concrete uncertainty signals");
    }
    // Semantic check: requires more than a one-liner heading — content must be substantive
    // (minimum 80 chars beyond heading to prevent a single-sentence collapse)
    const bodyContent = uncertaintiesSection.replace(/^[^\n]+\n/, "").trim();
    if (bodyContent.length < 30) {
      qualityFlags.push("collapsed_uncertainties: UNCERTAINTIES section content is collapsed (less than 30 chars of body content)");
    }
  }

  // Sufficiency gate 3: >=1 named moral assumption in MORAL ASSUMPTIONS section.
  // Accepts prose or list — requires at least one explicit assumption signal.
  const assumptionsSection = extractSection("MORAL ASSUMPTIONS");
  if (assumptionsSection) {
    const hasAssumption = ETHICS_MORAL_ASSUMPTION_SIGNALS.some(rx => rx.test(assumptionsSection));
    if (!hasAssumption) {
      qualityFlags.push("missing_assumption_content: MORAL ASSUMPTIONS section lacks explicit assumption signals");
    }
    // Semantic check: content must be substantive
    const bodyContent = assumptionsSection.replace(/^[^\n]+\n/, "").trim();
    if (bodyContent.length < 30) {
      qualityFlags.push("collapsed_moral_assumptions: MORAL ASSUMPTIONS section content is collapsed (less than 30 chars of body content)");
    }
  }

  // Sufficiency gate 4: >=1 explicit reversal condition in REVERSAL CONDITIONS section.
  // Accepts prose or list — requires at least one concrete reversal signal (if/unless/condition).
  const reversalSection = extractSection("REVERSAL CONDITIONS");
  if (reversalSection) {
    const hasReversal = ETHICS_REVERSAL_SIGNALS.some(rx => rx.test(reversalSection));
    if (!hasReversal) {
      qualityFlags.push("missing_reversal_content: REVERSAL CONDITIONS section lacks explicit reversal signals");
    }
    // Semantic check: content must be substantive
    const bodyContent = reversalSection.replace(/^[^\n]+\n/, "").trim();
    if (bodyContent.length < 30) {
      qualityFlags.push("collapsed_reversal_conditions: REVERSAL CONDITIONS section content is collapsed (less than 30 chars of body content)");
    }
  }

  // Task #1968: MORAL ASSUMPTIONS is excluded from hard-required sections. Plain-language
  // synthesis (using aliases for other sections) routinely omits a dedicated MORAL ASSUMPTIONS
  // heading while still embedding assumption language in other sections. Requiring it as a
  // hard gate caused systematic advisory-fallback for decision_ethics_tradeoff sessions whose
  // synthesis was otherwise complete and structurally sound.
  const hardRequiredMissing = sectionsMissing.filter(s => s !== "MORAL ASSUMPTIONS");
  const valid = hardRequiredMissing.length === 0 && orderViolations.length === 0 && qualityFlags.length === 0;

  return { valid, sectionsPresent, sectionsMissing, orderViolations, qualityFlags };
}


export function assembleDeepShieldOutput(
  rawOutput: string,
  phaseId: string,
  _analysisType?: AnalysisTypeSelection
): { output: string; mappingNotes: string[] } {
  const sectionMap = getSectionToHeadingMap(phaseId);
  let assembled = rawOutput;
  const mappingNotes: string[] = [];

  for (const [sectionLabel, heading] of Object.entries(sectionMap)) {
    const pattern = new RegExp(`^(#{0,3}\\s*)${escapeRegex(sectionLabel)}\\s*:?\\s*$`, "gmi");
    if (pattern.test(assembled)) {
      assembled = assembled.replace(pattern, `$1${heading}`);
      mappingNotes.push(`Mapped "${sectionLabel}" → "${heading}"`);
    }
  }

  assembled = redactDeepOutput(assembled);

  return { output: assembled, mappingNotes };
}

function redactDeepOutput(text: string): string {
  let result = text;
  for (const term of DEEP_BANNED_TERMS) {
    const pattern = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi");
    result = result.replace(pattern, "[redacted]");
  }
  return result;
}

function getSectionToHeadingMap(_phaseId: string): Record<string, string> {
  return {};
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}


export function getDeepShieldSystemPromptPreview(): string {
  return DEEP_SYSTEM.slice(0, 500);
}

export function getDeepShieldPhaseCount(): number {
  return Object.keys(DEEP_PROMPTS).length;
}

export function hasDeepShieldPrompt(phaseId: string): boolean {
  return !!DEEP_PROMPTS[phaseId];
}

export function hasEthicsTradeoffPrompt(phaseId: string): boolean {
  return !!ETHICS_TRADEOFF_PROMPTS[phaseId];
}
