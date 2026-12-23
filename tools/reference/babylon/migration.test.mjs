import assert from "node:assert/strict";
import { test } from "node:test";
import { getEventListeners } from "node:events";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "vite";
import { recorded } from "../recorded.mjs";
import { createRig, showInspector } from "./port-debug.mjs";

const reference = recorded(import.meta.url);

// Minimal ParameterElement host. Retain removed inputs to check for stale callbacks.
class Element extends EventTarget {
  children = [];
  ownerDocument = { createElement: () => new Element() };
  append(...items) {
    for (const item of items) {
      this.children.push(item);
      item.parent = this;
    }
  }
  remove() {
    if (this.parent) {
      this.parent.children = this.parent.children.filter((c) => c !== this);
      this.parent = null;
    }
  }
  setAttribute() {}
}

test("port moves the two targets, edits speed and releases the overlay twice", async (t) => {
  const frames = reference("target positions");
  assert.equal(frames.length, 61);
  const rig = await createRig();
  t.after(() => rig.dispose());
  const host = new Element();
  const baseline = rig.app.listenerCountAll();
  function compare() {
    const expected = frames.shift();
    const actual = rig.positions();
    for (let i = 0; i < 2; i++)
      for (let j = 0; j < 3; j++)
        assert.ok(Math.abs(expected[i][j] - actual[i][j]) < 1e-6);
  }
  compare();
  for (const speed of [0.5, 1.5]) {
    const hide = showInspector(rig, host);
    assert.equal(rig.app.listenerCountAll(), baseline + 1);
    const row = host.children[0].children[1];
    const input = row.children[0].children[1],
      slider = row.children[1];
    slider.value = String(speed);
    slider.dispatchEvent(new Event("input"));
    assert.equal(rig.controls.speed, speed);
    for (let i = 0; i < 30; i++) {
      rig.app.step(1 / 60);
      compare();
    }
    assert.equal(input.value, String(speed));
    hide();
    assert.deepEqual(host.children, []);
    assert.equal(rig.app.listenerCountAll(), baseline);
    assert.deepEqual(getEventListeners(input, "change"), []);
    assert.deepEqual(getEventListeners(slider, "input"), []);
    input.value = "0";
    input.dispatchEvent(new Event("change"));
    assert.equal(rig.controls.speed, speed);
  }
  assert.equal(rig.renderer.renderCount, 60);
  assert.equal(rig.renderer.lastRenderRoot, rig.app.scene);
  assert.ok(Math.abs(rig.positions()[0][0] - 3) < 1e-6);
  rig.dispose();
  assert.equal(rig.app.listenerCountAll(), 0);
  assert.ok(rig.renderer.disposed);
  for (const node of rig.nodes)
    assert.ok(node.material.disposed && node.geometry.disposed);
});

async function measure(entry) {
  const output = await build({
    configFile: false,
    logLevel: "error",
    define: { __FOUR_DEV__: "false" },
    build: {
      target: "es2022",
      minify: true,
      write: false,
      rolldownOptions: {
        input: fileURLToPath(new URL(entry, import.meta.url)),
        preserveEntrySignatures: "strict",
      },
    },
  });
  const chunks = output.output;
  assert.equal(chunks.length, 1);
  const [chunk] = chunks;
  assert.ok(chunk.exports.includes("createRig"));
  assert.deepEqual(chunk.imports, []);
  assert.deepEqual(chunk.dynamicImports, []);
  const modules = Object.keys(chunk.modules);
  assert.ok(!modules.some((id) => id.includes("/node_modules/")));
  assert.equal(
    modules.some((id) => id.endsWith("/inspector-parameters.js")),
    entry.includes("debug"),
  );
  return {
    bytes: Buffer.byteLength(chunk.code),
    gzip: gzipSync(chunk.code, { level: 9 }).length,
  };
}
test("native app bundles independently with and without the inspector", async (t) => {
  const base = await measure("./port.mjs");
  const debug = await measure("./port-debug.mjs");
  t.diagnostic(
    JSON.stringify({ base, debug, addedGzip: debug.gzip - base.gzip }),
  );
  assert.ok(debug.gzip > base.gzip);
});
