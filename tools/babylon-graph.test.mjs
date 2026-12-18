import assert from "node:assert/strict";
import { test } from "node:test";
import { render, scene, renderWebgl } from "fourJS";

test("graph traces transient lifetimes, resize and release", () => {
  const graph = new render.RenderGraph();
  const pool = new render.RenderTargetPool();
  const renderer = new render.NullRenderer();
  renderer.transientTargetPool = () => pool;
  const pass = { root: new scene.Scene(), views: [] };
  const transient = { scale: 1, depth: false };
  for (const [name, inputs] of [
    ["a", []],
    ["b", ["a"]],
    ["c", ["b"]],
  ])
    graph.addPass(name, pass, { transient, inputs });
  const first = graph.compile(renderer, { width: 16, height: 8 });
  assert.deepEqual(
    first.slots.map((slot) => slot.names),
    [["a", "c"], ["b"]],
  );
  assert.equal(first.byteLength, 1024);
  assert.equal(first.unaliasedByteLength, 1536);
  assert.deepEqual(
    graph.usageTransitions().map(({ pass, from, to }) => [pass, from, to]),
    [
      ["a", "none", "attachment"],
      ["b", "attachment", "texture"],
      ["b", "none", "attachment"],
      ["c", "attachment", "texture"],
      ["c", "texture", "attachment"],
    ],
  );
  const next = graph.compile(renderer, { width: 32, height: 8 });
  assert.equal(next.byteLength, 2048);
  assert.equal(pool.byteLength, 3072);
  graph.compile(renderer, { width: 16, height: 8 });
  assert.equal(pool.byteLength, 3072);
  graph.dispose();
  assert.equal(pool.byteLength, 3072);
  pool.dispose();
  assert.equal(pool.byteLength, 0);
});

test("feedback, late writes and missing writes are distinct", () => {
  const graph = new render.RenderGraph();
  const target = new render.RenderTarget({ width: 16, height: 8 });
  const effect = {
    kind: "effect",
    source: target.colorTexture,
    effect: render.COPY_EFFECT,
  };
  graph.addPass("early", effect);
  graph.addPass("cycle", { ...effect, target });
  assert.deepEqual(
    graph.validate().map((i) => [i.pass, i.code]),
    [
      ["early", "order"],
      ["cycle", "feedback"],
    ],
  );
  graph.setPassEnabled("cycle", false);
  assert.deepEqual(
    graph.validate().map((i) => i.code),
    ["unwritten"],
  );
  graph.dispose();
  target.dispose();
});

test("WebGL2 has no native compute dispatch", () => {
  const renderer = new renderWebgl.WebglRenderer();
  assert.equal(render.supportsCompute(renderer), false);
  renderer.dispose();
});
