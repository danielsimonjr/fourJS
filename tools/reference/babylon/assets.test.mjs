import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateBytes } from "gltf-validator";
import {
  assets,
  instantiateGltf,
  exportMeshSceneGlb,
  scene,
  math,
} from "fourJS";
import { fixture } from "./scene.mjs";

const extension = "KHR_materials_variants";
const motion = [0, 0, 0, 0, 1, 0, 0, 2, 0];
function makeGlb(required = true, edit) {
  const { parent, targets, positions, times, materials } = fixture;
  const accessors = [],
    bufferViews = [],
    chunks = [];
  let size = 0;
  function field(type, data, count = 3, extra = {}, byte = false) {
    const chunk = Buffer.from(
      (byte ? new Uint8Array(data) : new Float32Array(data)).buffer,
    );
    chunks.push(chunk);
    const bufferView =
      bufferViews.push({
        buffer: 0,
        byteOffset: size,
        byteLength: chunk.length,
      }) - 1;
    size += chunk.length;
    return (
      accessors.push({
        type,
        count,
        componentType: byte ? 5121 : 5126,
        bufferView,
        ...extra,
      }) - 1
    );
  }
  const attributes = {
    POSITION: field("VEC3", positions, 3, { min: [-1, -1, 0], max: [2, 1, 0] }),
    NORMAL: field("VEC3", [0, 0, 1, 0, 0, 1, 0, 0, 1]),
    JOINTS_0: field("VEC4", Array(12).fill(0), 3, {}, true),
    WEIGHTS_0: field("VEC4", [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
  };
  const delta = field("VEC3", [0, 0, 0, 0, 0, 0, 0, 0, 1], 3, {
    min: [0, 0, 0],
    max: [0, 0, 1],
  });
  const input = field("SCALAR", times, 3, { min: [0], max: [1] });
  const output = field("VEC3", motion);
  const weights = field("SCALAR", [0, 1, 0]);
  const inverseBindMatrices = field(
    "MAT4",
    [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    1,
  );
  const doc = {
    asset: { version: "2.0" },
    extensionsUsed: [extension],
    ...(required && { extensionsRequired: [extension] }),
    extensions: { [extension]: { variants: [{ name: "summer" }] } },
    accessors,
    bufferViews,
    buffers: [{ byteLength: size }],
    materials: materials.map((name, i) => ({
      name,
      pbrMetallicRoughness: {
        baseColorFactor: [1 - i, i, 0, 1],
        metallicFactor: 0.25,
        roughnessFactor: 0.75,
      },
    })),
    meshes: [
      {
        weights: [0],
        primitives: [
          {
            attributes,
            targets: [{ POSITION: delta }],
            material: 0,
            extensions: {
              [extension]: { mappings: [{ material: 1, variants: [0] }] },
            },
          },
        ],
      },
    ],
    nodes: [
      { ...parent, children: [1, 2] },
      { name: targets[0], mesh: 0, skin: 0 },
      { name: targets[1] },
    ],
    skins: [{ joints: [2], inverseBindMatrices }],
    animations: [
      {
        name: "walk",
        samplers: [
          { input, output },
          { input, output: weights },
        ],
        channels: [
          { sampler: 0, target: { node: 2, path: "translation" } },
          { sampler: 1, target: { node: 1, path: "weights" } },
        ],
      },
    ],
    scene: 0,
    scenes: [{ nodes: [0] }],
  };
  edit?.(doc);
  const json = JSON.stringify(doc);
  const text = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4));
  const header = (...fields) => Buffer.from(new Uint32Array(fields).buffer);
  return Uint8Array.from(
    Buffer.concat([
      header(0x46546c67, 2, 28 + text.length + size, text.length, 0x4e4f534a),
      text,
      header(size, 0x004e4942),
      ...chunks,
    ]),
  ).buffer;
}
function parse(buffer, options) {
  return assets
    .createGltfLoader(options)
    .load(
      { ok: true, status: 200, arrayBuffer: async () => buffer },
      "/model.glb",
    );
}
function check(asset) {
  const instance = instantiateGltf(asset);
  const i = asset.nodes.findIndex(
    (n) => n.name === fixture.targets[0] && n.mesh !== null,
  );
  const arm = instance.nodes[i];
  scene.resolveWorldTransforms(instance.scene);
  assert.equal(arm.material.metalness, 0.25);
  assert.equal(arm.material.roughness, 0.75);
  assert.equal(asset.skins.length, 1);
  assert.equal(instance.morphWeights[i].length, 1);
  const animation = asset.animations[0];
  for (const [path, expected] of [
    ["translation", motion],
    ["weights", [0, 1, 0]],
  ]) {
    const channel = animation.channels.find((c) => c.path === path);
    assert.deepEqual([...channel.times], fixture.times);
    assert.deepEqual([...channel.values], expected);
  }
  const point = new math.Vector3(...fixture.positions.slice(0, 3)).applyMatrix4(
    arm.transform.worldMatrix,
  );
  assert.deepEqual([point.x, point.y, point.z], [-1, 1, -3]);
  return instance;
}
for (const required of [true, false])
  test(
    "GLB material variants and interchange, required=" + required,
    async (t) => {
      const source = await parse(makeGlb(required));
      t.after(() => source.dispose());
      const native = check(source);
      // Babylon.js 9.40.0 reports this variant and these albedo colors.
      assert.deepEqual(native.materialVariants, ["summer"]);
      for (const [name, albedo] of [
        ["summer", [0, 1, 0]],
        [null, [1, 0, 0]],
      ]) {
        native.selectMaterialVariant(name);
        assert.deepEqual(
          native.nodes[1].material.baseColor.slice(0, 3),
          albedo,
        );
      }
      if (!required) return;
      const glb = exportMeshSceneGlb(native.scene, {
        materials: true,
        trs: true,
        animations: native.animations.map((clip) => ({
          clip,
          nodes: native.nodes,
        })),
      });
      const { issues } = await validateBytes(new Uint8Array(glb));
      assert.equal(issues.numErrors, 0, JSON.stringify(issues.messages));
      // Babylon.js 9.40.0 imported this GLB with the same readings.
      const exported = await parse(glb);
      t.after(() => exported.dispose());
      check(exported);
      assert.equal(exported.skins[0].joints.length, 1);
      assert.equal(exported.animations.length, 1);
      assert.equal(exported.animations[0].channels.length, 2);
    },
  );

test("GLB written by Babylon.js 9.40.0", async () => {
  // GLTF2Export output for the scene above, imported and exported by Babylon.js.
  const bytes = readFileSync(
    new URL("./recorded/roundtrip.glb", import.meta.url),
  );
  const asset = await parse(Uint8Array.from(bytes).buffer);
  try {
    check(asset);
  } finally {
    asset.dispose();
  }
  assert.ok(asset.isDisposed);
});

test("unsafe GLB references fail before transport", async () => {
  await assert.rejects(
    parse(
      makeGlb(true, (d) => {
        d.bufferViews[0].byteOffset = 50000;
      }),
    ),
    /bufferViews/,
  );
  await assert.rejects(
    parse(makeGlb(), { maximumBytes: 32 }),
    /limit|exceed|budget/,
  );
  let calls = 0;
  await assert.rejects(
    parse(
      makeGlb(true, (d) => {
        d.buffers[0].uri = "https://assets.invalid/data.bin";
      }),
      {
        fetch: () => {
          calls++;
          throw new Error("unexpected fetch");
        },
      },
    ),
    /allowAbsoluteUris/,
  );
  assert.equal(calls, 0);
});
