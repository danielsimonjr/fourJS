// RFC0008. Measure WASM initialization after imports and I/O. A child never writes a record.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { HarfBuzzShapingEngine } from "../packages/text/dist/harfbuzz/index.js";
import { hostRecord, measure, summarize, writeResult } from "./harness.mjs";

const wasm = readFileSync(
  new URL("../packages/text/node_modules/harfbuzzjs/hb.wasm", import.meta.url),
);
async function initialize() {
  const start = performance.now();
  const engine = await HarfBuzzShapingEngine.create({ wasm });
  const duration = performance.now() - start;
  engine.dispose();
  return duration;
}

if (process.argv[2] === "--first-init") {
  console.log(await initialize());
} else {
  const fresh = [],
    same = [];
  for (let i = 0; i < 5; i++) {
    const duration = Number(
      execFileSync(
        process.execPath,
        [fileURLToPath(import.meta.url), "--first-init"],
        { encoding: "utf8", timeout: 30000 },
      ).trim(),
    );
    assert.ok(Number.isFinite(duration) && duration > 0);
    fresh.push(duration);
  }
  for (let i = 0; i < 5; i++) same.push(await initialize());

  const scenarios = [];
  const engine = await HarfBuzzShapingEngine.create({ wasm });
  try {
    for (const [language, file, text, direction] of [
      ["en", "NotoSans-Regular.ttf", "The quick brown fox", "ltr"],
      ["el", "NotoSans-Regular.ttf", "Καλημέρα κόσμε", "ltr"],
      ["ar", "NotoSansArabic-Regular.ttf", "مرحبا بالعالم", "rtl"],
    ]) {
      const font = readFileSync(
        new URL("../tests/fixtures/fonts/" + file, import.meta.url),
      );
      const registration = [];
      for (let i = 0; i < 30; i++) {
        const start = performance.now();
        const id = engine.addFont(font);
        registration.push(performance.now() - start);
        engine.removeFont(id);
      }
      const fontId = engine.addFont(font);
      const shape = () =>
        engine.shape({
          text,
          fontId,
          language,
          direction: direction === "rtl" ? "rtl" : "ltr",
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
        scenario: language,
        language,
        direction,
        text,
        font: file,
        payloadBytes: font.byteLength,
        glyphCount: glyphs.length,
        registration: summarize(registration),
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
    _note:
      "First initialization in each of five new processes vs five sequential instances in one process. Excludes startup, imports and file I/O. OS caches may persist. Registration measures addFont alone. Warm shaping excludes registration and 100 warmups.",
    fresh: { milliseconds: fresh, timing: summarize(fresh) },
    sameProcess: { milliseconds: same, timing: summarize(same) },
    scenarios,
  };
  writeResult(record.benchmark, record);
  console.log(JSON.stringify(record, null, 2));
}
