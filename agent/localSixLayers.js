import {requireValue, validateCoverage} from "./contract.js";
import {localAssertionItems} from "./localAssertionItems.js";
import {localErrorsItems} from "./localErrors.js";
import {localIntentItems} from "./localIntent.js";
import {localSemanticItems} from "./localSemantic.js";
import {localSentimentItems} from "./localSentiment.js";

const analyzers = new Map([
  ["relations", (text, nlp) => localAssertionItems("relations", text, nlp)],
  ["events", (text, nlp) => localAssertionItems("events", text, nlp)],
  ["sentiment", localSentimentItems],
  ["intent", localIntentItems],
  ["semantic", localSemanticItems],
  ["errors", localErrorsItems],
]);

export const hasLocalSixLayer = task => analyzers.has(task);
const insufficient = new Set(["localEvidenceInsufficient", "localIntentUncertain", "localSentimentUncertain",
  "localSemanticUncertain", "localErrorsUncertain", "incompleteLayer"]);

// Only the pure-local route calls this dispatcher. Do not broaden the hybrid
// fallback set, mislabel a local error as a remote error, or fill an abstention.
export function localSixItems(task, text, nlp) {
  const analyze = analyzers.get(task);
  requireValue(analyze, "localTaskUnsupported");
  try {
    const items = analyze(text, nlp);
    requireValue(Array.isArray(items), "invalidAnnotation");
    requireValue(items.length > 0, "localNoEvidence");
    validateCoverage(task, items, text);
    return items;
  } catch (error) {
    if (insufficient.has(error.code)) requireValue(false, "localNoEvidence");
    throw error;
  }
}
