import test from "node:test";
import assert from "node:assert/strict";
import { groupJobs } from "../src/jobGroups.js";

test("a sole accepted document links to its job even when the batch owner failed",()=>{
  const row={id:"second",batchId:"first",state:"partialFailure"};
  assert.equal(groupJobs([row])[0].id,row.id);
});
test("batch progress counts settled documents and partial chunks, retries stay independent",()=>{
  const rows=[{id:"a",batchId:"a",state:"failed"},{id:"b",batchId:"a",state:"running",progress:{completedChunks:1,totalChunks:2}},
    {id:"c",previousJobId:"a",batchId:"a",state:"success"}];
  const [batch,retry]=groupJobs(rows);
  assert.equal(batch.percent,75);
  assert.equal(retry.id,"c");
  rows[1].state="success";
  assert.equal(groupJobs(rows)[0].state,"partialFailure");
});
