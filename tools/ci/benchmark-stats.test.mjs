import test from "node:test";
import assert from "node:assert/strict";
import {
  measure,
  summarize,
  summaryFields,
  summaryLines,
} from "../../benchmarks/harness.mjs";
import { sampleSeries } from "../../benchmarks/lib/samples.mjs";
test("nearest rank omits tails that reduce to the maximum", () => {
  for (const n of [1, 5, 10, 19, 20, 30, 99, 100, 600]) {
    const values = Array.from({ length: n }, (_, i) => n - i);
    const stats = summarize(values);
    const fields = summaryFields(stats, "Frame");
    assert.equal(stats.medianMs, Math.ceil(n / 2));
    assert.equal(fields.samples, n);
    for (const p of [95, 99]) {
      const supported = n >= (p === 95 ? 20 : 100);
      assert.equal(
        fields[`p${p}MsPerFrame`],
        supported ? Math.ceil((p * n) / 100) : undefined,
      );
      assert.equal(
        summaryLines(stats, "Frame").some((s) => s.includes("p" + p)),
        supported,
      );
    }
    assert.equal(values[0], n);
  }
});
test("bad samples cannot quietly enter a report", () => {
  for (const values of [[], [NaN], [1, Infinity], [-2]])
    assert.throws(() => summarize(values));
  for (const measuredIterations of [-1, 0, 1.2, Infinity])
    assert.throws(() => measure(() => {}, { measuredIterations }));
});
test("raw series exclude warmups, preserving prepare order", (t) => {
  const previous = process.env.FOURJS_BENCH_SAMPLES;
  t.after(() => {
    sampleSeries.length = 0;
    if (previous === undefined) delete process.env.FOURJS_BENCH_SAMPLES;
    else process.env.FOURJS_BENCH_SAMPLES = previous;
  });
  process.env.FOURJS_BENCH_SAMPLES = "1";
  const calls = [];
  const { measured, warmup } = measure((i) => calls.push("run" + i), {
    warmupIterations: 1,
    measuredIterations: 2,
    prepare: (i) => calls.push("prep" + i),
  });
  assert.equal(warmup.length, 1);
  assert.equal(measured.length, 2);
  assert.deepEqual(calls, ["prep0", "run0", "prep1", "run1", "prep2", "run2"]);
  assert.deepEqual(sampleSeries, [Array.from(measured)]);
});
