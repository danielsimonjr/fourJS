import assert from "node:assert/strict";
import { test } from "node:test";
import { getEventListeners } from "node:events";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "vite";
import {
  Camera,
  FreeCamera,
  Mesh,
  NullEngine,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
  VertexData,
} from "@babylonjs/core";
import { fixture } from "./babylon-scene.mjs";
import { createRig, showInspector } from "./babylon-port-debug.mjs";

function reference(t) {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const camera = new FreeCamera("view", Vector3.Zero(), scene);
  camera.setTarget(new Vector3(0, 0, -1));
  camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
  camera.orthoLeft = -4;
  camera.orthoRight = 6;
  camera.orthoBottom = -3;
  camera.orthoTop = 7;
  camera.minZ = 0.1;
  camera.maxZ = 20;
  const rig = new TransformNode(fixture.parent.name, scene);
  rig.position.set(...fixture.parent.translation);
  rig.scaling.set(...fixture.parent.scale);
  const meshes = fixture.targets.map((name, i) => {
    const mesh = new Mesh(name, scene);
    const data = new VertexData();
    data.positions = fixture.positions.slice();
    data.indices = [0, 1, 2];
    data.applyToMesh(mesh);
    mesh.material = new StandardMaterial(fixture.materials[i], scene);
    mesh.material.disableLighting = true;
    mesh.material.emissiveColor.set(1 - i, i, 0);
    mesh.parent = rig;
    mesh.position.z = i * 2;
    return mesh;
  });
  let speed = 1;
  scene.onBeforeRenderObservable.add(() => {
    meshes[0].position.x += speed / 60;
    meshes[1].position.x -= speed / 60;
  });
  return {
    advance(rate) {
      speed = rate;
      scene.render();
    },
    positions: () =>
      meshes.map((m) => m.computeWorldMatrix(true).getTranslation().asArray()),
  };
}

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
  const b = reference(t);
  const rig = await createRig();
  t.after(() => rig.dispose());
  const host = new Element();
  const baseline = rig.app.listenerCountAll();
  function compare() {
    const expected = b.positions();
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
      b.advance(speed);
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
  assert.ok(!modules.some((id) => id.includes("@babylonjs/")));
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
  const base = await measure("./babylon-port.mjs");
  const debug = await measure("./babylon-port-debug.mjs");
  t.diagnostic(
    JSON.stringify({ base, debug, addedGzip: debug.gzip - base.gzip }),
  );
  assert.ok(debug.gzip > base.gzip);
});
