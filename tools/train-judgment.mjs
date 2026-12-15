// No I/O except this aggregate report. The agent fits the same tiny model once
// in memory; training never reads a profile, screenshot or evaluation fixture.
import { createHash } from "node:crypto";
import { fitJudgmentSources } from "../agent/judgmentSources.js";

const { samples, weights } = fitJudgmentSources();
const digest = createHash("sha256").update(JSON.stringify([...weights])).digest("hex");
console.log(JSON.stringify({ corpus: "synthetic-speech-cues", samples, features: weights.size, digest }));
