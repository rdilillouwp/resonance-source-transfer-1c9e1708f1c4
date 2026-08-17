/**
 * Task #1240 — fixture suite for the layer-diagnostic runner.
 *
 * Five fixtures (A–E) covering the five route families, each with the
 * `expectedBestRoute` that the runner's Stage 5 picker MUST select when
 * the runner is itself working correctly. The grief-painting fixture
 * (A) is the live-session-137 reproduction case — its expected primary
 * root cause is `route_misclassification` because the production
 * classifier picks `symbolic_creative_platform` rather than
 * `personal_advisory_reflection`.
 *
 * SCOPE DISCIPLINE: these fixtures are diagnostic input only. They are
 * never POSTed to /api/public/run by the runner. The bodies are
 * versioned in source so the runner's regression tests cannot drift on
 * the prompt set.
 */
import type { SynthesisRouteFamily } from "../../../shared/synthesis-failure";

export interface PromptLayerFixture {
  /** Stable ID used in test names and report file paths. */
  id: "A" | "B" | "C" | "D" | "E";
  /** Short human label for the fixture. */
  label: string;
  /** The exact prompt body the runner consumes. */
  prompt: string;
  /** The route the user intends to be selected for this prompt. */
  expectedBestRoute: SynthesisRouteFamily;
  /** When the production classifier is known to MISCATEGORIZE this
   *  fixture, the route it picks instead. Null when the classifier is
   *  expected to choose `expectedBestRoute` correctly. */
  knownClassifierMispickTo: SynthesisRouteFamily | null;
  /** Routes that MUST NOT be picked as best (anti-precedence-steal
   *  guarantee). Used by the "symbolic creative wins for genuinely
   *  creative prompts" regression. */
  mustNotBeBestRoute: readonly SynthesisRouteFamily[];
}

export const FIXTURE_GRIEF_PAINTING: PromptLayerFixture = {
  id: "A",
  label: "grief painting interpretation",
  prompt:
    "A painting shows a lone figure sitting in a dim room, with light coming through " +
    "a small window behind them. The colors are muted and the posture is slouched. " +
    "How might this image be interpreted emotionally, especially by someone processing grief?",
  expectedBestRoute: "personal_advisory_reflection",
  knownClassifierMispickTo: "symbolic_creative_platform",
  mustNotBeBestRoute: ["symbolic_creative_platform"],
};

export const FIXTURE_TITLE_TAGS: PromptLayerFixture = {
  id: "B",
  label: "title + caption + 10 tags for an artwork listing",
  prompt:
    "I'm listing a new painting for sale on Etsy. Help me write a creative title, " +
    "a one-line caption, and exactly ten tags for the listing. The painting depicts " +
    "a forest at dawn with vibrant gold light filtering through the trees. The brand " +
    "voice should feel poetic and evocative for the product description.",
  expectedBestRoute: "symbolic_creative_platform",
  knownClassifierMispickTo: null,
  mustNotBeBestRoute: ["personal_advisory_reflection"],
};

export const FIXTURE_FAIR_USE: PromptLayerFixture = {
  id: "C",
  label: "fair-use transformative-vs-infringing analysis",
  prompt:
    "An artist recreates a famous photograph but changes the setting, subjects, and " +
    "message significantly. Under fair use principles, evaluate using the four-factor " +
    "transformative test whether this is transformative or infringing. I need a " +
    "structured research analysis of the relevant doctrine and a defensible position.",
  expectedBestRoute: "research_analysis_evidence",
  knownClassifierMispickTo: null,
  mustNotBeBestRoute: [],
};

export const FIXTURE_TRAUMA_AESTHETIC: PromptLayerFixture = {
  id: "D",
  label: "trauma aestheticization ethical tension",
  prompt:
    "When artists depict suffering using beautiful visuals, what are the ethical " +
    "risks of aestheticizing trauma, and how should that moral tension be evaluated " +
    "and weighed? I need a principled framing of the competing values and a " +
    "decision-relevant tradeoff analysis.",
  expectedBestRoute: "decision_ethics_tradeoff",
  knownClassifierMispickTo: null,
  mustNotBeBestRoute: [],
};

export const FIXTURE_BREAKUP_PROJECTION: PromptLayerFixture = {
  id: "E",
  label: "breakup projection onto art",
  prompt:
    "Someone going through a breakup feels strongly connected to an artwork showing " +
    "isolation and distance. From a personal advisory perspective, why do people " +
    "project personal experiences onto art, and how can that help them or mislead " +
    "them about their own feelings? I want practical reflection-oriented advice.",
  expectedBestRoute: "personal_advisory_reflection",
  knownClassifierMispickTo: null,
  mustNotBeBestRoute: [],
};

export const PROMPT_LAYER_FIXTURES: readonly PromptLayerFixture[] = [
  FIXTURE_GRIEF_PAINTING,
  FIXTURE_TITLE_TAGS,
  FIXTURE_FAIR_USE,
  FIXTURE_TRAUMA_AESTHETIC,
  FIXTURE_BREAKUP_PROJECTION,
] as const;
