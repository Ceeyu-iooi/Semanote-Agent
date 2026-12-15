export const activeJob = job => ["queued", "running"].includes(job.state);
export function groupJobs(jobs) {
  const batches = new Map();
  for (const job of jobs) {
    const id = job.previousJobId ? job.id : job.batchId || job.id;
    if (!batches.has(id)) batches.set(id, []);
    batches.get(id).push(job);
  }
  return Array.from(batches, ([id, items]) => {
    const live = items.filter(activeJob);
    const done = items.length - live.length;
    const complete = items.every(j=>j.state==="success");
    const state = live.length ? (live.some(j=>j.state==="running") ? "running" : "queued")
      : complete ? "success" : items.length===1 ? items[0].state
      : items.every(j=>j.state==="failed") ? "failed" : "partialFailure";
    const fraction = live.reduce((n,{progress:p}) => n + (p?.totalChunks ? (p.completedChunks||0)/p.totalChunks : 0),0);
    return { ...items[0], id: items.length===1 ? items[0].id : id, items, done, state, title:items.length===1 ? items[0].title : "批量标注 · "+items.length+" 份文本",
      percent:live.length ? Math.min(99,Math.floor(100*(done+fraction)/items.length)) : 100 };
  });
}
