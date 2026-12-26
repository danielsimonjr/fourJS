import test from "node:test";
import assert from "node:assert/strict";
import {
  checkedPass,
  checkGeometry,
  checkAllocation,
} from "../../benchmarks/lib/checked-pass.mjs";

test("a skipped warmup, intermediate or final draw cannot hide behind a later pass", () => {
  for (let skipped = 0; skipped < 4; skipped++) {
    let frame = 0,
      draws = 0;
    assert.throws(
      () =>
        checkedPass(
          () => {
            if (frame++ !== skipped) draws++;
          },
          {
            warmupIterations: 1,
            measuredIterations: 3,
            prepare() {
              draws = 0;
            },
          },
          () => assert.equal(draws, 1, "missing draw"),
        ),
      /missing draw/,
    );
  }
});
test("missing streams, incomplete payloads and prohibited allocations invalidate results", () => {
  checkGeometry({ uploadedBytes: 64, bufferData: 2 }, 64, 2);
  assert.throws(
    () => checkGeometry({ uploadedBytes: 64, bufferData: 1 }, 64, 2),
    /stream count/,
  );
  assert.throws(
    () => checkGeometry({ uploadedBytes: 60, bufferData: 2 }, 64, 2),
    /payload/,
  );
  assert.throws(() => checkAllocation("compose", 1), /compose allocated/);
});

test("text draws split at the default vertex limit even with a shared atlas", async () => {
  const { Text } = await import("fourJS");
  const { buildGlyphAtlas } = await import("@fourjs/text");
  const { Texture } = await import("@fourjs/render");
  const { UnlitMaterial } = await import("@fourjs/materials");
  const { textDraws } = await import("../../benchmarks/lib/text-draws.mjs");
  const atlas = buildGlyphAtlas();
  const map = new Texture({ ...atlas, filter: "nearest" });
  const material = new UnlitMaterial({ map, transparent: true });
  const nodes = Array.from(
    { length: 800 },
    () => new Text(atlas, material, { text: "A".repeat(25), size: 0.25 }),
  );
  try {
    assert.deepEqual(textDraws(nodes.slice(0, 40)), {
      drawCallsUnbatched: 40,
      drawCallsBatched: 1,
    });
    assert.deepEqual(textDraws(nodes), {
      drawCallsUnbatched: 800,
      drawCallsBatched: 2,
    });
  } finally {
    for (const node of nodes) node.dispose();
    material.dispose();
    map.dispose();
  }
});
