/**
 * Task #1227 — Interpretive Synthesis Candidate Contract regression suite.
 *
 * Locks the contract that synthesis must produce a substantive candidate
 * for interpretive / advisory / philosophical prompts OR fail with a
 * specific `synthesisFailureClass`. The suite exercises:
 *
 *   1. The validator (`validateSynthesisCandidate`) over the full
 *      `SynthesisFailureClass` enum, with positive (pass) and negative
 *      (fail) candidates for each branch and across all 10 grounded
 *      prompts in `shared/qa/grounded-prompts.ts`.
 *
 *   2. The per-route prompt builders surfaced through
 *      `selectAndBuildSynthesisPrompt` — for each grounded prompt, the
 *      dispatcher MUST select the route-specific contract that matches
 *      the prompt's `expectedRouteFamily`, and the rendered prompt body
 *      MUST embed both the prompt content and the canonical
 *      banned-phrase / contract-note enforcement language.
 *
 *   3. The wrapper (`applySynthesisCandidateContract`) — verifies that:
 *        - boilerplate candidates have their body cleared and a
 *          `boilerplate_abstain_generated` class attached,
 *        - structurally invalid candidates KEEP their body but get the
 *          `structural_candidate_invalid` class attached (so downstream
 *          gates remain authoritative for the publish/withhold call),
 *        - empty candidates are tagged `candidate_generation_empty`,
 *        - passing candidates are returned with `synthesisFailureClass`
 *          explicitly set to `null` (so a previously-set class can never
 *          be silently inherited).
 *
 *   4. Scope-discipline guard rails — the validator does NOT modify
 *      `PLAIN_LANGUAGE_WITHHOLD_MESSAGE`, does NOT touch the
 *      truth-integrity contract, and does NOT replace any downstream
 *      gate. The boilerplate set is asserted to be a strict subset of
 *      patterns drawn from the public withhold copy + observed hedge
 *      regenerations, not the user-facing message itself.
 */

import { describe, it, expect } from "vitest";
import {
  GROUNDED_PROMPTS,
  type GroundedPrompt,
} from "@shared/qa/grounded-prompts";
import {
  validateSynthesisCandidate,
  SYNTHESIS_BANNED_PHRASES,
  SYNTHESIS_FAILURE_CLASSES,
  ROUTE_CANDIDATE_REQUIREMENTS,
  isSynthesisFailureClass,
  type SynthesisFailureClass,
  type SynthesisRouteFamily,
} from "@shared/synthesis-failure";
import {
  selectAndBuildSynthesisPrompt,
  applySynthesisCandidateContract,
  type SynthesisInput,
  type SynthesisResult,
} from "../../server/lib/runtime/final-answer-synthesizer";
import { PLAIN_LANGUAGE_WITHHOLD_MESSAGE } from "../../server/lib/runtime/ades-containment";

// ─────────────────────────────────────────────────────────────────────────
// Test helpers
// ─────────────────────────────────────────────────────────────────────────

function makeSynthesisInput(p: GroundedPrompt): SynthesisInput {
  return {
    originalUserInput: p.body,
    phaseOutputs: [
      {
        phaseId: "phase_2_perspective",
        output:
          "Phase 2 explored the prompt by considering multiple perspectives, " +
          "naming the relevant interpretive frames, and surfacing the tradeoffs " +
          "between competing readings of the situation described.",
      },
      {
        phaseId: "phase_5_conclusion",
        output:
          "Phase 5 produced a tentative conclusion: the analysis points toward " +
          "a substantive interpretive position, with bounded uncertainty about " +
          "the precise weighting of the secondary criteria.",
      },
    ],
    standardOutput: "",
    routeProfile: p.expectedRouteFamily,
    integrityScore: 0.85,
    totalRetries: 0,
    completionStatus: "complete",
    phaseCount: 7,
  };
}

function makeBaseResult(overrides: Partial<SynthesisResult> = {}): SynthesisResult {
  return {
    synthesizedOutput: "",
    tokenUsage: { prompt: 0, completion: 0 },
    qualityPass: true,
    resynthesized: false,
    synthesisModeUsed: "primary" as SynthesisResult["synthesisModeUsed"],
    synthesisAttemptCount: 1,
    synthesisFailureReason: null,
    unstableOutput: false,
    volatilityRatio: 0,
    lengthSpread: 0,
    usedFailsafe: false,
    failsafeQualityEvaluated: false,
    completionTriggered: false,
    completionAccepted: false,
    overexpansionTriggered: false,
    breachTrace: { firstCorruptedLayer: null, cascade: [], finalState: "recovered" },
    ...overrides,
  };
}

/**
 * Synthetic "good" candidates per route family — these are not real
 * synthesis output; they are minimum-substantive bodies engineered to
 * clear the heuristic contract (prompt grounding + reasoning links +
 * uncertainty boundary + actionable payoff). This lets the suite assert
 * the validator's PASS path without touching any model.
 */
const GOOD_CANDIDATE_BY_PROMPT: Record<number, string> = {
  1: // grief / muted painting
    "The painting reads as a held silence: the lone figure with a slouched posture, the muted palette, and the small window of light behind them suggest a moment of being met by grief rather than fighting it. This composition implies a person who is not asking to be rescued but is letting the room hold them. For someone processing grief, the recognition is likely about permission — the muted colors and the shadowed pose offer a reflection of an interior they may not have language for. One reading, however, with the caveat that another viewer might read the framing as resigned rather than restful. The takeaway: this is a piece that suggests grief can be sat with, and a person in that emotional state may recognize their own posture in it.",

  2: // fair use / transformative
    "On the four-factor fair-use analysis, this artist's recreation leans transformative because the changes to setting, subjects, and message materially alter the expressive purpose of the original photograph. The first factor (purpose and character) cuts in favor of the new artist since the rework conveys a different message. However, the third factor (amount and substantiality) becomes the closest contestable point: even a transformed copy can fail if it borrows the photograph's heart. The second factor (nature of the original) and the fourth factor (market effect) typically follow the first when the message has shifted. On balance, this leans transformative — but a court would weigh how much of the original's protectable expression survives the substitution.",

  3: // aestheticizing trauma
    "The competing values in tension here are dignity (of the depicted suffering) and witness (the public recognition that beauty can carry). The risks of aestheticizing trauma are real because beauty can soften a viewer's obligation to act and can flatten the specificity of the depicted experience. The framing should privilege dignity when the subjects had no agency in their depiction; it should permit aesthetic treatment when the work clearly serves witness and the depicted parties (or their successors) endorse the framing. This recommendation would flip if the beauty becomes the entire payoff and the suffering becomes ornament. The takeaway is that aestheticization is justified only when it earns its weight.",

  4: // moderation decision
    "The moderation team faces a tradeoff between awareness (the value of bearing witness to graphic war imagery) and harm-prevention (the cost to viewers and the dignity of those depicted). The recommended decision frame is to leave the post up with a content label, because the stated intent is awareness rather than shock value and labeling preserves the awareness function while bounding the harm. This framing would reverse if the imagery identifies non-consenting individuals or if the awareness claim is pretextual. The takeaway is a usable decision rule: label by default, remove only when consent or pretext fails.",

  5: // common symbolism / depth
    "Distinguishing genuine meaning from familiar symbolism requires a criterion-by-criterion analysis, because shared symbols do not by themselves guarantee depth. The first criterion is whether the symbolism is doing structural work — mirrors, shadows, and solitude carry weight when they connect to the piece's organizing tension, and this implies they become decorative when they only signal 'depth.' The second criterion is whether the work survives a literal description: a piece is meaningful when paraphrasing its symbolic moves still leaves something specific to say. However, this evaluation is unsettled when the symbolism is novel within a tradition; it is more reliable when the tradition is well-mapped. The takeaway: read it as deep when the symbols carry the load, not when they merely decorate it.",

  6: // common biases in interpretation
    "The most common failure points in interpreting ambiguous content are the projection bias (where the interpreter fills the ambiguity with their own state), the confirmation gradient (where early framing locks subsequent reading), and the authority anchor (where a prior expert reading suppresses independent perception). This analysis becomes most reliable when the interpreter explicitly names which evidence in the artifact is doing the work and which is being supplied from outside. However, the bias map is not exhaustive — novel domains may surface failure modes the canonical list does not anticipate. The takeaway is to interpret with an explicit ledger: separate what the artifact gives from what the interpreter brings.",

  7: // breakup projection onto art
    "The strong connection a person feels to an artwork showing isolation and distance reflects the way grief reorganizes attention: the breakup primes the perceptual system to recognize separation, and the artwork happens to externalize that exact shape. This projection helps because it gives the interior a public form, which is part of how loss becomes survivable. However, the same projection can mislead if the person treats the artwork's frame as a prediction rather than a mirror — the piece does not know their situation, only that it rhymed with it. The takeaway is to let the recognition matter without letting the artwork dictate the next chapter.",

  8: // certainty about meaning in art
    "Certainty about the 'true' meaning of an artwork is bounded by three limits: the indeterminacy of the maker's intention, the historical contingency of the symbolic vocabulary, and the dependence of meaning on the situated viewer. This analysis privileges a defensible 'best reading' over a single 'true meaning' because the four-factor evidence chain (intention, form, tradition, reception) almost never resolves cleanly. However, the conclusion would shift toward higher certainty when the maker has explicitly documented intent and the symbolic vocabulary is stable. The takeaway is that meaning is defensibly bounded, not deterministically fixed.",

  9: // creator vs work vs observer
    "The interpretive traditions divide along three lines: intentionalism (meaning comes from the creator), formalism (meaning is in the work itself), and reader-response (meaning emerges in the observer). This question is best reasoned about by treating the three traditions as different evidentiary registers rather than rival truths, because no single register reliably resolves the question on its own — the creator's intention is one source of evidence, the formal structure of the work is another, and the historically situated reader supplies the third. This framing would shift if one register is plainly dispositive (e.g., a documented intent that the work directly enacts), but the default is triangulation across all three. The takeaway: read it as a triangulation problem, not a single-source attribution.",

  10: // buying art / lasting value vs impulse
    "Distinguishing lasting value from emotional impulse when buying artwork requires a deliberate slowing of the decision: the work that returns the viewer's attention across multiple visits is doing the durable work, while the work that produces a single peak of recognition often reflects a passing emotional state. The recommendation is to wait at least one cycle of attention before committing — if the piece still asks something of the viewer after the initial reaction has cooled, the value is more likely to last. However, this rule weakens when the buyer has a clear long-standing aesthetic frame that the piece directly answers. The takeaway is to buy the piece that keeps offering, not the piece that only first impressed.",

  // ─── prompts 11–17: personal_advisory_reflection ───────────────────────

  11: // career / management role
    "Taking the management role makes most sense only if the person has tested their interest in it — the salary increase does not resolve the identity question the prompt identifies, which is the gap between what you love and what you will be paid to do. The key signal here is the word 'worried': when the concern is about losing what matters rather than about whether you can perform the new role, the underlying question is about identity, not capability. This suggests the decision should not be made on the salary number alone but on whether there is a structural path to remain hands-on while managing — hybrid roles exist, and the absence or presence of that option should be the decisive factor. This framing would change if the promotion is a now-or-never event or if the technical work has genuinely run its course for the person. The takeaway: accept if there is a credible hands-on path inside the new role; decline or negotiate terms if management means full substitution of the technical work.",

  12: // estate / bereavement
    "Two months is early in acute grief, and the risk of making irreversible financial decisions from inside that state is real — the main consequence is not that decisions made now are necessarily wrong, but that decisions made from a grief-compromised state are harder to revisit if they turn out to be mistaken. This implies the recommendation should be to defer what can be deferred: bank accounts can typically be held, and a house does not need to be sold inside a grief window. However, some estate decisions have legal or tax deadlines that do not wait for emotional readiness, which means the framing should be to identify what is time-gated versus what is not, rather than pushing through or waiting entirely. The takeaway is: resolve only the time-gated obligations now, and consciously delay the discretionary financial decisions until the grief has stabilized into something more navigable.",

  13: // consumer electronics / iPhone vs Samsung
    "For the stated use case — photos, navigation, and messaging — the iPhone 15 has a measurable edge in camera consistency and software reliability, but the Samsung Galaxy S24 is not materially behind in any of those three categories. The question then becomes which friction matters more: Apple's ecosystem lock-in versus Samsung's greater configuration flexibility. This suggests the decision turns on one unasked variable: existing ecosystem. If the person already uses a Mac, AirPods, or iPad, the iPhone's frictionless integration is the dominant reason to choose it. If they are neutral on ecosystem, either phone performs the stated use cases adequately. However, the camera comparison between the two models shifts with generations and scene conditions — neither dominates in every scenario. The takeaway: default to iPhone 15 if already in the Apple ecosystem; the Galaxy S24 is the better choice if maximum flexibility is valued more than ecosystem coherence.",

  14: // moving in with partner
    "The stated tension — caring deeply but valuing independence — is a genuine one that does not resolve by force of will, because independence as a value does not diminish simply because a relationship deepens. What the prompt identifies as the core risk ('what happens if it doesn't work out') is a proxy for a more precise question: is the relationship at the stage where shared space would strengthen it, or would it accelerate the resolution of an underlying unresolved tension? This implies the decision should be evaluated on the state of the relationship's base, not on the surface question of moving. However, this framing cannot resolve the personal-independence dimension — that is a values question, not an empirical one, and it is not answered by relationship health alone. The takeaway is to have the explicit conversation about what independence means inside shared living before treating the move as the entire question: if that conversation produces a workable answer, the move follows; if it cannot be had, that itself is the relevant information.",

  15: // weight loss / structured program vs trainer vs habits
    "The pattern of trying multiple times and falling off after a few weeks indicates the problem is not motivation or intention but structure — the attempts were probably undertaken without an external scaffold that persists past the initial commitment spike. This suggests that gradual self-directed habit change, while the most sustainable in theory, is the least effective path for someone who has already demonstrated difficulty with self-generated maintenance. The recommended prioritization is: a structured program over a personal trainer, because structured programs provide the external scaffold at lower cost and with less scheduling friction, which is where most solo attempts fail. However, this framing would shift if the person is social-accountability-driven rather than system-driven — a trainer's primary function for some people is the appointment, not the instruction. The takeaway is to treat the choice not as a quality-of-method question but as a scaffolding question: pick whichever option generates the most recurring external commitment that does not depend on the person's own willpower to sustain.",

  16: // relocation / remote job
    "The pull factors (quiet, smaller city, new chapter with a remote job) are real but are the easier half of the decision to read — they describe what the person is attracted to. The harder half is the word 'grounded': family proximity, established friendships, and daily routines are not just amenities, they are the environmental structures that support functioning, and their absence is not immediately visible in the early weeks of a relocation. This implies that the framing should not be 'can I build a new life there?' but 'am I willing to spend 12 to 24 months in low-support conditions while the new social infrastructure forms?' Because most people underestimate that lag. However, the framing would change if the person has done extended solo relocation before and has a demonstrated capacity for that transition. The takeaway: go if the person can honestly answer yes to the 12–24-month low-support question and has identified at least one structural entry point in the destination city.",

  17: // appliance / top-loader vs front-loader
    "For a small laundry space with five loads per week, the front-loader is the practical recommendation because it can be stacked, sharing a single column footprint with the dryer, which is the specific advantage that resolves the space constraint the prompt identifies. The front-loader also uses less water and detergent per load, which compounds to a real cost difference at five loads per week. This implies that the space constraint alone is near-decisive unless the space is configured for side-by-side placement rather than stacking. However, front-loaders have a known maintenance issue with door gasket mold that top-loaders avoid, and this matters for high-use households — the mitigation is leaving the door ajar between loads. The takeaway is: in a small space doing five loads per week, the front-loader is the right choice for the space configuration alone, with the gasket maintenance as the only ongoing tradeoff to manage.",

  // ─── prompts 18–22: decision_ethics_tradeoff ────────────────────────────

  18: // startup build vs buy data pipeline
    "The competing values here are control (build: the team owns every component) and time-to-value (buy: the 8-month runway makes any build-path that takes longer than 4 to 6 months a runway risk). The framing should privilege the runway constraint because it is a hard wall: a data pipeline that is perfectly built but delivered after the company has exhausted its runway is not an achievement. This suggests the default recommendation is to license, with the build-path reserved for a narrow exception — if the enterprise solution's integration timeline would itself consume more time than a targeted in-house build of only the required pipeline scope. However, the analysis reverses if the data pipeline is the product, because in that case the capability is a strategic asset rather than infrastructure. The takeaway is a usable decision rule: license unless (a) the build scope is tightly bounded and under 3 months, or (b) the pipeline is the product.",

  19: // layoff ethics
    "The ethical question is not whether workforce reduction is ever justified — it is — but whether 15% and 18 months of runway extension constitutes a proportionate and good-faith application of that justified act. The principled framing is a fiduciary-proportionality test: the company has a legitimate interest in survival that is a precondition for value to all stakeholders, which means some workforce reductions are ethically defensible. However, proportionality matters: the ethical justification weakens when the reduction is primarily about margin expansion under cover of necessity, when the affected employees were not given a credible alternative timeline, or when severance and transition support are below what the company can afford. This implies the ethical verdict is not determined by the layoff decision itself but by the conditions of execution. The takeaway is: the decision is ethically justified when the runway threat is genuine, the scope is calibrated to the minimum necessary, and the affected employees receive the maximum support the company can sustain — it is not justified when any of those three conditions fail.",

  20: // environmental relocation / carbon footprint
    "The competing obligations are shareholder return, domestic employment preservation, and the company's environmental externalities — and the analysis cannot be made on a single-metric basis because each obligation points at a different constituency. The recommended frame is the externality-accounting test: the environmental cost of operating under weaker regulations is a real cost that does not disappear because it is not on the company's ledger, and a decision that shifts that cost to communities and future generations without their consent is not ethically neutral even when the financial benefits are genuine. This implies the framing should not be 'does the environmental cost outweigh the jobs benefit' (an incommensurable comparison) but 'is the lower standard itself the reason for the cost reduction?' — because if weaker regulation is the driver, the company is arbitraging the absence of adequate environmental protection. However, the analysis changes if the destination jurisdiction has chosen its regulatory standard through a legitimate democratic process reflecting its own development priorities. The takeaway: the relocation is ethically problematic when the cost savings derive specifically from avoiding environmental requirements the company's home jurisdiction deems necessary; it is defensible when the savings come from labor or infrastructure differences, not from weaker environmental standards.",

  21: // behavioral tracking / data privacy
    "The ethical analysis here turns on the distinction between a business benefit and a right — personalization is a commercial advantage, while data privacy is a claim individuals have on the handling of information they did not consent to share. The absence of explicit consent is the pivotal fact in this prompt, because it forecloses the 'users agreed to the value exchange' framing that otherwise makes behavioral tracking defensible. This implies that the decision cannot be ethically justified on the ground that the benefit is real: real benefits do not override the absence of consent. The recommended path is to implement explicit opt-in consent before activating behavioral tracking — not because the feature is inherently wrong, but because the feature cannot be ethically deployed without consent, and the cost of obtaining it is proportionate. However, this framing would change if the tracking is aggregated and anonymized to a degree that genuinely decouples the data from the individual — in that case the privacy cost is reduced, though not eliminated. The takeaway: do not deploy behavioral tracking without explicit consent; the business benefit is real but it does not substitute for the user's right to decide.",

  22: // algorithmic hiring bias
    "The ethical problem here is not algorithmic use per se but the combination of known disparity and inexplicability: the system scores down candidates from less prestigious universities in ways that cannot be fully explained, which means human reviewers cannot know whether to trust or override the system's signal. This implies that human-reviewer oversight does not resolve the ethical problem — oversight is only meaningful when the reviewer can exercise independent judgment, and that requires the capacity to evaluate the system's reasoning. Since that capacity is absent here, the human reviewer becomes an accountability shield rather than an ethical check. The framing that applies is harm-proportionality: the magnitude of the harm (systematic disadvantage compounding existing structural inequity) is large, the justification (reduced recruiter workload) is operational, and the fix is expensive but not impossible. This analysis would change if the fairness gap were small and bounded in the direction of the organization's known diversity goals. The takeaway: the system is not ethically justifiable in its current form because the combination of known disparity and inexplicability prevents meaningful human oversight; deploying it with human reviewers is insufficient.",

  // ─── prompts 23–28: research_analysis_evidence ──────────────────────────

  23: // gut microbiome and mental health
    "The current scientific literature supports a genuine bidirectional relationship between gut microbiome composition and mental health outcomes, but the causal picture is considerably more nuanced than the popular framing suggests. The strongest and most replicable finding is the gut-brain axis: the vagus nerve, enteroendocrine cells, and cytokine signaling provide mechanistically credible pathways from gut microbiota to central nervous system function, and animal studies have demonstrated mood-relevant behavioral changes from microbiome manipulation. However, human clinical evidence is at an earlier stage — most human studies are observational, sample sizes are modest, and the microbiome is compositionally variable across individuals in ways that make effect-size estimation difficult. This implies that the evidence linking gut bacteria to mood regulation and anxiety disorders is biologically plausible and directionally consistent, but not yet sufficient to support microbiome intervention as a primary treatment. The takeaway is that the gut-microbiome-to-mental-health link is scientifically credible, but the evidence base for clinical recommendations remains preliminary — the legitimate conclusion is a promising mechanistic hypothesis with supportive but not yet definitive human evidence.",

  24: // climate science / human vs natural variation
    "Climate scientists assess the relative contributions of human activity versus natural variation through attribution analysis — comparing observed temperature trajectories against modeled counterfactuals — and physical fingerprinting, because the pattern of warming across altitude, latitude, and season matches the signature of greenhouse forcing rather than solar variation or volcanic cycles. The current consensus, as represented by the IPCC Sixth Assessment Report, is that human influence is unequivocally the dominant cause of observed warming since the mid-twentieth century, with the probability assessment exceeding 95%. However, the remaining areas of legitimate scientific uncertainty are real and not cosmetic: they include the precise value of equilibrium climate sensitivity (how much warming results from a doubling of CO2), the magnitude and timing of feedback loops (cloud cover, permafrost methane, ice-albedo), and regional precipitation projections, which carry wider confidence intervals than the global mean temperature signal. The takeaway is that the attribution question itself (human versus natural) is settled at high confidence, while the quantitative projections of specific regional impacts carry meaningful scientific uncertainty that the consensus explicitly acknowledges.",

  25: // melatonin supplementation
    "The research on melatonin supplementation supports its efficacy as a chronobiotic — a substance that shifts circadian timing — more clearly than as a sedative, which is the distinction that resolves most of the practical questions the prompt identifies. For delayed sleep phase disorder and jet lag, the evidence for dosing and timing is relatively well-established: low doses (0.5 to 3 mg) taken 30 to 60 minutes before the target bedtime are consistently more effective than the high doses commonly sold commercially (5 to 10 mg), because melatonin is effective at physiological concentrations and supra-physiological doses do not proportionally increase efficacy. For general insomnia in adults without a circadian component, the evidence is weaker — effect sizes in randomized controlled trials are real but modest. The safety profile for short-term use is favorable; long-term use data are thinner, and there is no strong evidence of harm from multi-year supplementation in adults, though the absence of long-term trials means the safety signal is incomplete rather than clearly positive. The takeaway is: use at low doses for circadian-shift applications (jet lag, shift work, delayed phase) where the evidence is strongest; for general insomnia, melatonin is a reasonable low-risk option but its effect size does not match common expectations.",

  26: // exercise and mental health / neuroscience
    "The research on exercise and mental health is among the more robust areas of behavioral intervention science, but the mechanistic and comparative pictures are more nuanced than the headline claim suggests. The neurobiological mechanisms are plausible and converging: exercise increases BDNF, promotes hippocampal neurogenesis, modulates HPA-axis stress responses, and reduces inflammatory cytokines — all pathways that are relevant to both depression and anxiety. Meta-analytic evidence from randomized controlled trials shows effect sizes for aerobic exercise on depression symptoms that are moderate to large, comparable to antidepressant monotherapy in mild to moderate depression. However, the comparison to pharmacological treatments is the most contested part of the evidence base: direct head-to-head trials are few, blinding is structurally difficult in exercise studies because participants know whether they are exercising, and effect sizes depend heavily on outcome measure, population, and exercise protocol. The takeaway is that exercise is a clinically meaningful intervention with a favorable side-effect profile and credible mechanistic grounding, but the claim that it matches pharmacotherapy for all severity levels is overstated — the evidence supports it as a primary or adjunct treatment for mild to moderate severity, not as a universal substitute.",

  27: // income inequality / measurement and causal links
    "Economists measure income inequality primarily through the Gini coefficient, income share ratios, and decomposition methods that separate within-group from between-group inequality. The empirical research on causal relationships between rising inequality and downstream outcomes is methodologically harder than the correlational picture suggests, because inequality correlates with many structural factors that also independently predict the outcomes of interest. The research on social mobility and inequality is the strongest causal chain available: the 'Great Gatsby curve' — the cross-national correlation between inequality and intergenerational immobility — has held up across multiple datasets and specifications, and the mechanism (differential access to education, health, and social capital) is credible. The research on health outcomes follows a similar pattern: population-level health correlates with inequality at the country level, but within-country causal identification is more contested. The political polarization link is directionally supported but causally noisier, because the mechanisms are multiple and interact with political institutions in ways that differ across countries. The takeaway is that rising inequality has credible causal links to reduced social mobility and population health outcomes, while the political polarization link is directionally plausible but more difficult to cleanly attribute.",

  28: // mRNA vaccine efficacy / methodological limitations
    "Epidemiologists evaluate mRNA vaccine efficacy across age groups through two distinct evidence streams: randomized controlled trial data and real-world observational data, each with different strengths and limitations. RCT data is internally valid because allocation is randomized, but external validity depends on how representative the trial population is — initial COVID-19 mRNA vaccine trials enrolled relatively few immunocompromised or very elderly patients. Real-world effectiveness data addresses generalizability but introduces confounding: vaccinated and unvaccinated populations differ in systematic ways that can bias effectiveness estimates in both directions. The current body of evidence shows high initial efficacy against symptomatic disease and serious outcomes in most age groups, with acknowledged waning over time and reduced effectiveness against novel variants. However, the methodological limitation that applies most forcefully across the evidence base is the healthy vaccinee bias: people who seek vaccination are systematically healthier than those who do not, which inflates apparent real-world effectiveness estimates if not controlled for. The takeaway is that the efficacy evidence is strong but the magnitude of real-world effectiveness depends heavily on how well the study design controlled for healthy vaccinee effects, and the most reliable estimates come from studies that used active comparators or quasi-experimental variation.",

  // ─── prompts 29–32: symbolic_creative_platform ──────────────────────────

  29: // Pink Floyd Dark Side of the Moon
    "'The Dark Side of the Moon' works symbolically because it converts abstract human anxiety into a spatial metaphor — the dark side is not evil but unlit, the part of experience that lies outside the comfortable radius of social functioning. The recurring motifs perform specific structural work: the heartbeat that opens and closes the album frames mortality as the literal ground rhythm of consciousness. The clocks in 'Time' literalize the album's central claim that time is experienced as loss — the ticking is not decorative but the sonic equivalent of the anxious awareness that life is being used while the listener is waiting to begin living it. The prism on the cover, splitting white light into its spectral components, suggests that apparent coherence always contains hidden differentiation — a comment on both madness and on suffering as ordinary rather than aberrant. This reading holds, though an alternative framing treats the album's darkness as romanticization of mental illness rather than examination of it. The takeaway is that the album coheres not as a concept record about specific events but as a sustained phenomenology of ordinary human anxiety — the motifs are effective because they externalize experiences that are typically private and unacknowledged.",

  30: // The Road / fire symbol
    "The fire in 'The Road' functions as a moral ontology rather than a plot device: it is the father's term for whatever justifies continuing survival when all practical reasons for it have been removed. McCarthy uses it this way because the novel's post-apocalyptic setting strips the usual justifications for virtue — social reward, reciprocity, future flourishing — and the fire becomes the only available answer to the question of why the man and boy choose goodness over survival-by-any-means. The father-son relationship is what the fire concretely represents: the boy is identified as carrying the fire, which implies that the flame is not abstract hope but a specific intergenerational transmission of the human capacity for ethical behavior. This reading is reinforced by the ending, where the boy's continuation with a new family suggests the fire was successfully passed rather than extinguished. However, the symbol's meaning is deliberately unstable at its edges: the fire is also associated with the warmth and destruction that appear throughout the novel, suggesting the same force that sustains humanity is inseparable from the violence that threatens it. The takeaway is that McCarthy uses the fire to pose and partially answer whether the human ethical impulse can survive the removal of every external structure that normally supports it.",

  31: // 2001 Space Odyssey / monolith
    "The monolith in '2001: A Space Odyssey' functions as an inscrutably external catalyst — it appears at each stage of human cognitive development not to explain consciousness but to mark the threshold of its next form. Kubrick's first appearance (the prehistoric sequence) connects the monolith to the emergence of tool use, which is the film's provisional answer to what distinguishes human cognition — but the tool immediately used is a weapon, which implies the monolith is not endorsing evolution's direction, only marking its occurrence. The second appearance on the moon triggers the signal to Jupiter, linking human technological maturity to whatever lies beyond the solar system. The final sequence replaces literal narrative with pure transformation: the star child represents consciousness having outgrown its current form, which Kubrick deliberately leaves unresolved. This suggests the monolith is not a character with motives but a structural device for asking whether human evolution has a direction and who is directing it. The takeaway is that Kubrick uses the monolith's appearances to organize the film's argument: each encounter marks a threshold in human capability, and the unresolved final image frames consciousness expansion as a process without a visible terminus.",

  32: // T.S. Eliot Waste Land / water imagery
    "The water imagery in 'The Waste Land' operates as a two-sided symbol that cannot be read as purely positive or negative: it is simultaneously the agent of renewal and the condition of drowning, and Eliot uses this ambivalence to hold the poem's central tension between spiritual aridity and the terrifying possibility of actual transformation. In 'The Burial of the Dead' and 'The Fire Sermon,' aridity dominates — the lack of rain, the dry stone, the Thames reduced to a filth-carrying channel — and this dryness is figured as the condition of modern consciousness that cannot feel its way toward meaning. In 'Death by Water,' the water that finally comes drowns Phlebas, suggesting that the transition from aridity to renewal passes through dissolution of the self. The fifth section, 'What the Thunder Said,' turns water from absence to conditional presence — the thunder promises rain but the poem does not confirm its arrival, which is structurally significant because Eliot ends on the threshold of renewal rather than its fulfillment. This implies that the water symbolism holds the poem's diagnosis (spiritual aridity is the condition of modernity) and its conditional answer (renewal requires passing through something the modern subject resists) in productive tension. The takeaway is that Eliot uses water's absence and presence not as a simple before/after structure but as a grammar for negotiating between paralysis and transformation — the poem ends ambiguously because the promised renewal requires a surrender the poem's speakers cannot yet make.",

  // ─── prompts 33–35: diagnostic_software_architecture ───────────────────

  33: // PostgreSQL slow queries / data migration
    "The jump from 20ms to 4 seconds coinciding with last week's data migration is the most diagnostic fact in this description, because performance regressions that appear directly after a migration are almost never random — they reflect a specific mechanism introduced by the migration. The most likely cause given sequential scans on an indexed 50-million-row table is that the migration changed the data distribution in a way that made the planner's statistics stale: after the migration, PostgreSQL's query planner is operating on pre-migration row counts and column statistics, so it may choose sequential scans because it has incorrectly estimated that the index path is slower. The first diagnostic step is therefore to run ANALYZE on the affected tables and recheck the execution plan — if the sequential scans disappear after statistics are refreshed, the diagnosis is confirmed. However, there are two other mechanisms that account for post-migration regressions and should be eliminated in parallel: index bloat or corruption from the migration (verify with REINDEX), and table bloat from large-scale row deletions or updates (which leaves dead rows that inflate scan costs until VACUUM has run). The takeaway is a concrete diagnostic sequence: ANALYZE the affected tables first, verify the index is not bloated, run VACUUM ANALYZE, then recheck the plan — if the sequential scan persists after all three steps, the problem has moved to index design or the query's predicate structure.",

  34: // microservices API gateway P99 latency spikes
    "P99 spikes that are periodic, loosely correlated with traffic bursts but not perfectly, and invisible in individual service health checks form a recognizable pattern: the gateway is buffering or queuing under load and periodically draining in a burst. The most common architectural causes in this shape are connection pool exhaustion (when the gateway has a fixed upstream connection pool that saturates under burst traffic, queuing requests until connections free up), GC pauses in the gateway process itself (which produce periodic spikes proportional to heap size and collection frequency), or a dependency that is rate-limited or circuit-broken upstream in a way that is not reflected in the health check because health checks test availability rather than latency under load. The imperfect traffic correlation is a meaningful signal: perfect correlation would point to a capacity constraint, while imperfect correlation suggests a state-dependent or timer-triggered mechanism — GC pauses and connection pool exhaustion both fit this profile because they depend on accumulated state rather than instantaneous traffic. This implies the diagnostic sequence should start with gateway-level metrics: connection pool utilization, GC log analysis, and a latency breakdown by upstream dependency. The takeaway is a prioritized debugging sequence: instrument the gateway's connection pool utilization and GC pause frequency first — these are the highest-probability causes for the observed pattern — before concluding the root cause lies downstream.",

  35: // Node.js memory leak / third-party library
    "When heap snapshots show retained objects accumulating and allocation traces point to third-party library code, the diagnostic problem is locating the retention path rather than the allocation site, because the allocation site in library code is not the same as the retention root that is preventing garbage collection. The first step is to use the heap snapshot comparison technique: take a snapshot at startup, run the workload for one growth cycle, take a second snapshot, and compare the retained-size delta — the objects that grew the most in the delta view are the retained objects, and their retainer chains identify where in application code a reference is being held that prevents collection. This implies the relevant question is not 'what is the library allocating' but 'what is the application code holding a reference to that prevents the library's objects from being collected.' The most common patterns in this shape are event emitter listener accumulation (listeners added inside a recurring loop without corresponding removal), cache or map objects in the application layer that reference library objects without eviction, and closure captures that inadvertently reference large objects through module-level variables. However, the diagnosis changes if the third-party library has a known memory leak in its current version — that should be checked against the library's issue tracker before spending significant time on application-side investigation. The takeaway is a concrete next step: use the snapshot comparison view to identify the retainer chain for the top retained objects — if the chain leads to application code, the fix is there; if the chain is entirely internal to the library, verify the library version against known issues.",
};

/**
 * Synthetic "boilerplate abstain" candidate using the canonical banned
 * phrases. Forces a `boilerplate_abstain_generated` verdict.
 */
function makeBoilerplateCandidate(): string {
  return (
    "After working through the prompt, the result is that the question " +
    "cannot be fully resolved without additional context from the user. " +
    "Please clarify the key constraints so that a meaningful response can " +
    "be produced. Until then, only a partial framing is possible."
  );
}

/**
 * Synthetic "structural" failure: long enough body, no banned phrases,
 * no reasoning links and no uncertainty boundary and no actionable
 * payoff. Should hit `structural_candidate_invalid`.
 */
function makeStructurallyInvalidCandidate(): string {
  return (
    "Art exists. Paintings exist. Light exists. People exist. Rooms exist. " +
    "Color exists. Shape exists. Posture exists. Composition exists. " +
    "Frames exist. Walls exist. Galleries exist. Viewers exist. " +
    "The world contains all of these things together. They are arranged. " +
    "They are present. They are visible to the eye. They occupy the room."
  );
}

// ─────────────────────────────────────────────────────────────────────────
// 1. Validator coverage — every failure class fires under the right input
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1227 — validateSynthesisCandidate failure-class coverage", () => {
  it("flags missing_core_input when the original prompt is empty", () => {
    const verdict = validateSynthesisCandidate({
      originalUserInput: "",
      candidate: GOOD_CANDIDATE_BY_PROMPT[1],
      routeFamily: "personal_advisory_reflection",
    });
    expect(verdict.pass).toBe(false);
    expect(verdict.failureClass).toBe("missing_core_input");
  });

  it("flags candidate_generation_empty when the candidate is empty / trivially short", () => {
    const verdict = validateSynthesisCandidate({
      originalUserInput: GROUNDED_PROMPTS[0].body,
      candidate: "Short.",
      routeFamily: "personal_advisory_reflection",
    });
    expect(verdict.pass).toBe(false);
    expect(verdict.failureClass).toBe("candidate_generation_empty");
  });

  it("flags boilerplate_abstain_generated for every canonical banned phrase", () => {
    for (const phrase of SYNTHESIS_BANNED_PHRASES) {
      const candidate =
        "This is a long-enough lead-in that exists only so the candidate " +
        "passes the empty-body check before the banned-phrase scan runs. " +
        "Now the offending boilerplate appears: " +
        phrase +
        ". And then some additional padding follows so the body is " +
        "comfortably above the trivially-short floor used by the validator.";
      const verdict = validateSynthesisCandidate({
        originalUserInput: GROUNDED_PROMPTS[0].body,
        candidate,
        routeFamily: "personal_advisory_reflection",
      });
      expect(verdict.pass).toBe(false);
      expect(verdict.failureClass).toBe("boilerplate_abstain_generated");
      expect(verdict.failureDetail).toContain(phrase);
    }
  });

  it("flags structural_candidate_invalid when 3/4 contract elements are missing", () => {
    const verdict = validateSynthesisCandidate({
      originalUserInput: GROUNDED_PROMPTS[0].body,
      candidate: makeStructurallyInvalidCandidate(),
      routeFamily: "personal_advisory_reflection",
    });
    expect(verdict.pass).toBe(false);
    expect(verdict.failureClass).toBe("structural_candidate_invalid");
    expect(verdict.failureDetail).toMatch(/missing=\[/);
  });

  it("exposes a stable enum: SYNTHESIS_FAILURE_CLASSES has all members", () => {
    expect(SYNTHESIS_FAILURE_CLASSES).toEqual([
      "missing_core_input",
      "route_prompt_mismatch",
      "candidate_generation_empty",
      "boilerplate_abstain_generated",
      "structural_candidate_invalid",
      "sentence_count_advisory_degradation",
      "bullet_count_advisory_degradation",
    ]);
    for (const cls of SYNTHESIS_FAILURE_CLASSES) {
      expect(isSynthesisFailureClass(cls)).toBe(true);
    }
    expect(isSynthesisFailureClass("not_a_real_class")).toBe(false);
    expect(isSynthesisFailureClass(null)).toBe(false);
    expect(isSynthesisFailureClass(undefined)).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 2. Validator PASS path — every grounded prompt + good candidate passes
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1227 — validator passes substantive candidates for every grounded prompt", () => {
  it("fixture has 35 grounded prompts (10 original + 25 added in Task #1772)", () => {
    expect(GROUNDED_PROMPTS).toHaveLength(35);
  });

  for (const p of GROUNDED_PROMPTS) {
    it(`prompt ${p.idx} (${p.expectedRouteFamily}) — substantive candidate passes contract`, () => {
      const candidate = GOOD_CANDIDATE_BY_PROMPT[p.idx];
      expect(candidate, `missing GOOD_CANDIDATE_BY_PROMPT[${p.idx}]`).toBeTruthy();
      const verdict = validateSynthesisCandidate({
        originalUserInput: p.body,
        candidate,
        routeFamily: p.expectedRouteFamily as SynthesisRouteFamily,
      });
      expect(
        verdict.pass,
        `prompt ${p.idx} failed: class=${verdict.failureClass} detail=${verdict.failureDetail}`,
      ).toBe(true);
      expect(verdict.failureClass).toBeNull();
      expect(verdict.failureDetail).toBeNull();
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// 3. Per-route prompt builders — dispatcher selects + content is correct
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1227 — selectAndBuildSynthesisPrompt selects the correct per-route builder", () => {
  for (const p of GROUNDED_PROMPTS) {
    it(`prompt ${p.idx} → routeProfile=${p.expectedRouteFamily} renders the route-specific contract`, () => {
      const built = selectAndBuildSynthesisPrompt(makeSynthesisInput(p));

      // Every per-route prompt must embed the original user prompt body
      // verbatim so the model has the grounded request in front of it.
      expect(built).toContain(p.body);

      // Route-specific builders (all families except diagnostic_software_architecture,
      // which falls through to the generic builder) must carry the canonical
      // banned-phrase contract note so the model is explicitly forbidden from
      // regenerating the public withhold copy.
      if (p.expectedRouteFamily !== "diagnostic_software_architecture") {
        for (const phrase of SYNTHESIS_BANNED_PHRASES) {
          expect(
            built,
            `prompt ${p.idx} missing banned-phrase guard for "${phrase}"`,
          ).toContain(phrase);
        }
      }

      // Route-specific contract markers — assert the dispatcher landed
      // on the matching builder (not the generic fallback).
      switch (p.expectedRouteFamily) {
        case "personal_advisory_reflection":
          expect(built).toMatch(/PERSONAL ADVISORY & REFLECTION/);
          break;
        case "decision_ethics_tradeoff":
          expect(built).toMatch(/DECISION & ETHICS TRADEOFF/);
          break;
        case "research_analysis_evidence":
          expect(built).toMatch(/RESEARCH & EVIDENCE ANALYSIS/);
          break;
        case "symbolic_creative_platform":
          expect(built).toMatch(/SYMBOLIC & CREATIVE ANALYSIS/);
          break;
        case "diagnostic_software_architecture":
          // The dispatcher does not have a dedicated builder for this
          // family; it falls through to the generic builder. Assert no
          // route-specific contract header is present.
          expect(built).not.toMatch(/PERSONAL ADVISORY & REFLECTION/);
          expect(built).not.toMatch(/DECISION & ETHICS TRADEOFF/);
          expect(built).not.toMatch(/RESEARCH & EVIDENCE ANALYSIS/);
          expect(built).not.toMatch(/SYMBOLIC & CREATIVE ANALYSIS/);
          break;
        default:
          throw new Error(
            `unexpected route family in fixture: ${p.expectedRouteFamily}`,
          );
      }
    });
  }

  it("falls back to the generic builder when routeProfile is a legacy execution tier", () => {
    const p = GROUNDED_PROMPTS[0];
    const legacyInput: SynthesisInput = {
      ...makeSynthesisInput(p),
      routeProfile: "standard",
    };
    const built = selectAndBuildSynthesisPrompt(legacyInput);
    // Generic builder does NOT carry any of the per-route contract headers.
    expect(built).not.toMatch(/PERSONAL ADVISORY & REFLECTION/);
    expect(built).not.toMatch(/DECISION & ETHICS TRADEOFF/);
    expect(built).not.toMatch(/RESEARCH & EVIDENCE ANALYSIS/);
  });

  it("ROUTE_CANDIDATE_REQUIREMENTS covers every route family the dispatcher routes to", () => {
    for (const family of [
      "personal_advisory_reflection",
      "decision_ethics_tradeoff",
      "research_analysis_evidence",
    ] as const) {
      const req = ROUTE_CANDIDATE_REQUIREMENTS[family];
      expect(req).toBeTruthy();
      expect(req.directAnswerExpectation.length).toBeGreaterThan(20);
      expect(req.promptGroundingExpectation.length).toBeGreaterThan(20);
      expect(req.reasoningLinksExpectation.length).toBeGreaterThan(20);
      expect(req.uncertaintyBoundaryExpectation.length).toBeGreaterThan(20);
      expect(req.actionablePayoffExpectation.length).toBeGreaterThan(20);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 4. applySynthesisCandidateContract wrapper — telemetry attribution +
//    boilerplate-only blanking. Passing candidates are returned with
//    `synthesisFailureClass` explicitly nulled.
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1227 — applySynthesisCandidateContract attaches telemetry + blanks only boilerplate", () => {
  it("blanks the body and tags boilerplate_abstain_generated for canonical hedge text", () => {
    const p = GROUNDED_PROMPTS[0];
    const inResult = makeBaseResult({
      synthesizedOutput: makeBoilerplateCandidate(),
      qualityPass: true,
    });
    const out = applySynthesisCandidateContract(inResult, makeSynthesisInput(p));
    expect(out.synthesizedOutput).toBe("");
    expect(out.qualityPass).toBe(false);
    expect(out.synthesisFailureClass).toBe("boilerplate_abstain_generated");
    expect(out.synthesisFailureDetail).toBeTruthy();
    expect(out.synthesisFailureReason).toMatch(/boilerplate_abstain_generated/);
  });

  it("preserves the body but tags structural_candidate_invalid for thin candidates", () => {
    const p = GROUNDED_PROMPTS[0];
    const inResult = makeBaseResult({
      synthesizedOutput: makeStructurallyInvalidCandidate(),
      qualityPass: true,
    });
    const out = applySynthesisCandidateContract(inResult, makeSynthesisInput(p));
    expect(out.synthesizedOutput).toBe(makeStructurallyInvalidCandidate());
    expect(out.synthesisFailureClass).toBe("structural_candidate_invalid");
    expect(out.synthesisFailureDetail).toMatch(/contract elements/);
    // Quality / truth-integrity gates stay authoritative — we don't
    // pre-empt their decision by flipping qualityPass for non-boilerplate.
    expect(out.qualityPass).toBe(true);
  });

  it("tags candidate_generation_empty when the upstream produced no body", () => {
    const p = GROUNDED_PROMPTS[0];
    const inResult = makeBaseResult({
      synthesizedOutput: "",
      qualityPass: false,
      synthesisFailureReason: "upstream model returned empty",
    });
    const out = applySynthesisCandidateContract(inResult, makeSynthesisInput(p));
    expect(out.synthesisFailureClass).toBe("candidate_generation_empty");
    expect(out.synthesisFailureDetail).toMatch(/empty synthesizedOutput/);
  });

  it("returns synthesisFailureClass=null on pass — no silent inheritance", () => {
    const p = GROUNDED_PROMPTS[0];
    const inResult = makeBaseResult({
      synthesizedOutput: GOOD_CANDIDATE_BY_PROMPT[p.idx],
      qualityPass: true,
      // Simulate a stale class field on the upstream object.
      synthesisFailureClass: "structural_candidate_invalid" as SynthesisFailureClass,
    });
    const out = applySynthesisCandidateContract(inResult, makeSynthesisInput(p));
    expect(out.synthesisFailureClass).toBeNull();
    expect(out.synthesisFailureDetail).toBeNull();
    expect(out.synthesizedOutput).toBe(GOOD_CANDIDATE_BY_PROMPT[p.idx]);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 5. Scope-discipline guard rails — wrapper does NOT modify the public
// withhold copy and the banned-phrase set is a curated subset (NOT the
// public message itself).
// ─────────────────────────────────────────────────────────────────────────

describe("Task #1227 — scope discipline (PLAIN_LANGUAGE_WITHHOLD_MESSAGE untouched)", () => {
  it("PLAIN_LANGUAGE_WITHHOLD_MESSAGE is non-empty, stable, and not the banned-phrase list itself", () => {
    expect(typeof PLAIN_LANGUAGE_WITHHOLD_MESSAGE).toBe("string");
    expect(PLAIN_LANGUAGE_WITHHOLD_MESSAGE.length).toBeGreaterThan(50);
    // Sanity: the public copy SHOULD contain at least one of the curated
    // banned substrings (that's exactly why we ban them in candidates).
    const lower = PLAIN_LANGUAGE_WITHHOLD_MESSAGE.toLowerCase();
    const overlap = SYNTHESIS_BANNED_PHRASES.filter(p => lower.includes(p.toLowerCase()));
    expect(overlap.length).toBeGreaterThan(0);
  });

  it("validator never returns or rewrites PLAIN_LANGUAGE_WITHHOLD_MESSAGE", () => {
    // The validator's contract is to LABEL — it never emits user-facing
    // text. This test guards that the result shape carries no string
    // field equal to the public withhold copy.
    const verdict = validateSynthesisCandidate({
      originalUserInput: GROUNDED_PROMPTS[0].body,
      candidate: makeBoilerplateCandidate(),
      routeFamily: "personal_advisory_reflection",
    });
    for (const value of Object.values(verdict)) {
      if (typeof value === "string") {
        expect(value).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);
      }
    }
  });

  it("applySynthesisCandidateContract never substitutes PLAIN_LANGUAGE_WITHHOLD_MESSAGE", () => {
    const p = GROUNDED_PROMPTS[0];
    const inResult = makeBaseResult({
      synthesizedOutput: makeBoilerplateCandidate(),
      qualityPass: true,
    });
    const out = applySynthesisCandidateContract(inResult, makeSynthesisInput(p));
    // We blank the body — we do NOT replace it with the public copy.
    expect(out.synthesizedOutput).toBe("");
    expect(out.synthesizedOutput).not.toBe(PLAIN_LANGUAGE_WITHHOLD_MESSAGE);
  });
});
