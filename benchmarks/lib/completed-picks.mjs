import { summarize, summaryFields } from "../harness.mjs";

// Observe each completion before awaiting the group. A slow sibling must not
// inflate the other siblings' latencies. Validation is outside the timed path.
/** Measure submission and resolution separately, checking every result against the expected scene frame. */
export async function completedPicks(
  pick,
  expected,
  { warmup, samples, width = 1, now = () => performance.now() },
) {
  if (
    ![warmup, samples, width].every(Number.isSafeInteger) ||
    width < 1 ||
    samples < 1 ||
    warmup < 0 ||
    warmup % width ||
    samples % width
  )
    throw new Error("Invalid pick group size");
  const dispatch = [],
    completion = [];
  for (let i = -warmup; i < samples; i += width) {
    const group = [];
    for (let j = 0; j < width; j++) {
      const start = now();
      const promise = pick();
      const elapsed = now() - start;
      group.push(
        promise.then((result) => ({ elapsed, result, latency: now() - start })),
      );
    }
    for (const { elapsed, result, latency } of await Promise.all(group)) {
      if (
        expected.nodeId === undefined ||
        expected.nodeId !== result.nodeId ||
        expected.frame !== result.frame
      )
        throw new Error("Pick returned the wrong ID or scene frame");
      if (i >= 0) {
        dispatch.push(elapsed);
        completion.push(latency);
      }
    }
  }
  return {
    completed: completion.length,
    width,
    warmup,
    dispatch: summaryFields(summarize(dispatch), "Pick"),
    ...summaryFields(summarize(completion), "Pick"),
  };
}
