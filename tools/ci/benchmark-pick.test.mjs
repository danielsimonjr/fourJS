import assert from "node:assert/strict";
import test from "node:test";
import { completedPicks } from "../../benchmarks/lib/completed-picks.mjs";
const expected = { nodeId: "rectangle", frame: 2 };
test("delayed completion changes latency independently of dispatch", async () => {
  let clock = 0;
  const run = (delay) =>
    completedPicks(
      () => {
        clock += 1;
        return Promise.resolve().then(() => {
          clock += delay;
          return expected;
        });
      },
      expected,
      { samples: 100, warmup: 10, now: () => clock },
    );
  const fast = await run(0),
    slow = await run(3);
  assert.deepEqual(fast.dispatch, slow.dispatch);
  assert.equal(slow.medianMsPerPick - fast.medianMsPerPick, 3);
  assert.equal(slow.completed, 100);
});
test("queued completions validate IDs and frame even if resolved out of order", async () => {
  let resolve;
  const first = new Promise((r) => {
    resolve = r;
  });
  let calls = 0;
  const options = { warmup: 0, samples: 2, width: 2 };
  const group = completedPicks(
    () => (++calls === 1 ? first : Promise.resolve(expected)),
    expected,
    options,
  );
  assert.equal(calls, 2);
  resolve(expected);
  assert.equal((await group).completed, 2);
  for (const result of [
    { ...expected, frame: 3 },
    { ...expected, nodeId: "wrong" },
  ]) {
    await assert.rejects(
      completedPicks(async () => result, expected, options),
      /wrong ID/,
    );
  }
});
