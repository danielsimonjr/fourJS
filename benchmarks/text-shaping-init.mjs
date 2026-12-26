// RFC0008. Measure native shaping after imports and I/O. A child never writes a record.
import assert from "node:assert/strict";
import { measurementFlags } from "./lib/invocation.mjs";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NativeShapingEngine } from "../packages/text/dist/native.js";
import {
  MEASUREMENT_NOTE,
  hostRecord,
  measure,
  summarize,
  writeResult,
} from "./harness.mjs";

// Keep instances observable until the timer stops. Batch warm construction
// because one native constructor can take less than a timer tick.
function initialize(batchSize, warmupIterations, measuredIterations) {
  const instances = new Array(batchSize);
  function release() {
    for (const instance of instances) instance?.dispose();
  }
  try {
    const samples = measure(
      () => {
        for (let i = 0; i < batchSize; i++)
          instances[i] = new NativeShapingEngine();
      },
      { prepare: release, warmupIterations, measuredIterations },
    );
    return Array.from(samples.measured, (duration) => duration / batchSize);
  } finally {
    release();
  }
}

if (process.argv[2] === "--first-init") {
  console.log(initialize(1, 0, 1)[0]);
} else {
  const fresh = [];
  for (let i = 0; i < 5; i++) {
    const duration = Number(
      execFileSync(
        process.execPath,
        [...measurementFlags, fileURLToPath(import.meta.url), "--first-init"],
        { encoding: "utf8", timeout: 30000 },
      ).trim(),
    );
    assert.ok(Number.isFinite(duration) && duration > 0);
    fresh.push(duration);
  }
  const batchSize = 256,
    warmupBatches = 10;
  const same = initialize(batchSize, warmupBatches, 100);

  const scenarios = [];
  const engine = new NativeShapingEngine();
  try {
    const samples = /** @type {const} */ ([
      ["en", "NotoSans-Regular.ttf", "The quick brown fox", "ltr"],
      ["el", "NotoSans-Regular.ttf", "Καλημέρα κόσμε", "ltr"],
      ["ru", "NotoSans-Regular.ttf", "Привет, мир", "ltr"],
      ["ar", "NotoSansArabic-Regular.ttf", "مرحبا بالعالم", "rtl"],
    ]);
    for (const [language, file, text, direction] of samples) {
      const font = readFileSync(
        new URL("../tests/fixtures/fonts/" + file, import.meta.url),
      );
      let id;
      const registration = measure(
        () => {
          id = engine.addFont(font);
        },
        {
          prepare: () => {
            if (id !== undefined) engine.removeFont(id);
          },
          warmupIterations: 5,
          measuredIterations: 30,
        },
      );
      engine.removeFont(id);
      const fontId = engine.addFont(font);
      const shape = () =>
        engine.shape({
          text,
          fontId,
          language,
          direction,
        });
      const expected = shape();
      const glyphs = expected.flatMap((run) => run.glyphs);
      assert.ok(glyphs.length > 0 && glyphs.every((g) => g.glyphId > 0));
      let result;
      const warm = measure(
        () => {
          result = shape();
        },
        { warmupIterations: 100, measuredIterations: 1000 },
      );
      assert.deepEqual(result, expected);
      scenarios.push({
        scenario: `native-${language}`,
        language,
        direction,
        text,
        font: file,
        payloadBytes: font.byteLength,
        glyphCount: glyphs.length,
        registrationWarmup: summarize(registration.warmup),
        registration: summarize(registration.measured),
        shapeWarmup: summarize(warm.warmup),
        warm: summarize(warm.measured),
      });
      engine.removeFont(fontId);
    }
  } finally {
    engine.dispose();
  }
  const record = {
    benchmark: "text-shaping-init",
    recordedAt: new Date().toISOString(),
    ...hostRecord(),
    engine: engine.name,
    version: engine.version,
    _note:
      MEASUREMENT_NOTE +
      " First constructor in five fresh processes and warm batches normalized per instance. Excludes imports, startup, I/O, disposal and font removal. Registration measures addFont. Warm shaping reuses the same font and layout plan.",
    fresh: { milliseconds: fresh, timing: summarize(fresh) },
    sameProcess: {
      batchSize,
      warmupBatches,
      milliseconds: same,
      timing: summarize(same),
    },
    scenarios,
  };
  writeResult(record.benchmark, record);
  console.log(JSON.stringify(record, null, 2));
}
