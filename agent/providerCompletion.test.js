import test from "node:test";
import assert from "node:assert/strict";
import { annotate } from "./agent.js";
import { validateResponse } from "./contract.js";
import { readProviderEnvelope, readAnnotationCompletion } from "./providerCompletion.js";

const encode = value => Buffer.from(JSON.stringify(value));
const stop = content => ({ finish_reason: "stop", message: { content } });
const complete = stop('{"ner":[]}');

test("damaged or ambiguous provider envelopes cannot consume a repair", async () => {
  for (const bytes of [
    Buffer.from('{"choices":['), Buffer.from('{"choices":[],"choices":[]}'), Buffer.from([0xff]),
    encode(null), encode([]), encode({ error: { message: "sensitive" }, choices: [complete] }),
    encode({ choices: [] }), encode({ choices: [null] }), encode({ choices: [complete, complete] }),
  ]) {
    const input = { requestId: "r", revisionId: "v", text: "日落。", tasks: ["ner"] };
    const cfg = { id: "fixture", baseUrl: "https://example.org", model: "fixture",
      apiKey: "fixture-only", timeoutSeconds: 60 };
    const result = await annotate(input, cfg, { autoRepair: true, useCache: false,
      providerCall: async () => readProviderEnvelope(bytes) });
    assert.equal(result.execution.networkCalls, 1);
    assert.equal(result.execution.repairCalls, 0);
    assert.equal(result.layers.ner.error.code, "invalidProviderResponse");
    validateResponse(input, result);
  }
});

test("truncation, refusal, unsupported or missing output remain failures even if content parses", () => {
  for (const [choice, code, category] of [
    [{ ...complete, finish_reason: "length" }, "incompleteCompletion", "length"],
    [{ ...complete, finish_reason: "content_filter" }, "providerRefusal", "refusal"],
    [{ ...complete, finish_reason: "sensitive" }, "incompleteCompletion", "other"],
    [{ ...complete, message: { ...complete.message, refusal: "sensitive" } }, "providerRefusal", "refusal"],
    [{ ...complete, message: { ...complete.message, tool_calls: [{}] } }, "invalidProviderResponse", "stop"],
    [stop(null), "invalidProviderResponse", "stop"],
    [{ finish_reason: "stop" }, "invalidProviderResponse", "stop"],
  ]) {
    const log = {};
    assert.throws(() => readAnnotationCompletion(choice, log), { code });
    assert.deepEqual(log, { finishCategory: category });
  }
});

test("only ordinary completed text is parsed; strict JSON checks and empty results are preserved", () => {
  const data = readProviderEnvelope(encode({ choices: [complete], usage: { completion_tokens: 4 } }));
  assert.deepEqual(readAnnotationCompletion(data.choices[0], {}), { ner: [] });
  assert.equal(data.usage.completion_tokens, 4);
  assert.throws(() => readAnnotationCompletion(stop(""), {}), { code: "emptyCompletion" });
  for (const bad of ['{"ner":[],"ner":[]}', '["ner"]', '{"ner":[', '~~~json\n{"ner":[]}\n~~~'])
    assert.throws(() => readAnnotationCompletion(stop(bad), {}), { code: "invalidJson" });
});
