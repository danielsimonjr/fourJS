// Record meshoptimizer's results for the simplifier and glTF decoder tests. The
// repository does not install the package. Run this from the repository root
// after a one-off `bun add --no-save meshoptimizer@1.3.0`.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import {
  meshoptCases,
  meshoptRuns,
} from "../../packages/geometry/tests/meshopt-cases.mjs";
import { encode } from "./codec.mjs";
import { compress } from "./record-pages.mjs";

const SOURCE = "meshoptimizer 1.3.0";
const root = new URL("../../", import.meta.url);
const { version } = JSON.parse(
  readFileSync(
    new URL("package.json", import.meta.resolve("meshoptimizer")),
    "utf8",
  ),
);
assert.equal(`meshoptimizer ${version}`, SOURCE);
const { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } =
  await import("meshoptimizer");
await Promise.all([
  MeshoptDecoder.ready,
  MeshoptEncoder.ready,
  MeshoptSimplifier.ready,
]);

function save(path, text) {
  writeFileSync(new URL(path, root), text);
  console.log(`${path}: ${text.length} bytes`);
}

const meshes = meshoptCases().map((mesh) => {
  const { name, indices, positions } = mesh;
  const recording = {};
  for (const { label, attributes, weights, target } of meshoptRuns(mesh)) {
    const [result] = weights.length
      ? MeshoptSimplifier.simplifyWithAttributes(
          indices,
          positions,
          3,
          attributes,
          weights.length,
          weights,
          null,
          target,
          1,
        )
      : MeshoptSimplifier.simplify(indices, positions, 3, target, 1);
    recording[label] = Uint16Array.from(result);
  }
  const [result] = MeshoptSimplifier.simplify(indices, positions, 3, 90, 1);
  const [remap, unique] = MeshoptSimplifier.compactMesh(result);
  const order = new Uint16Array(unique);
  remap.forEach((to, from) => {
    if (to !== 0xffffffff) order[to] = from;
  });
  recording.compact = { indices: Uint16Array.from(result), order };
  return `${JSON.stringify(name)}:${JSON.stringify(compress(encode(recording)))}`;
});
save(
  "packages/geometry/tests/recorded/meshopt-simplifier.test.json",
  `{"source":${JSON.stringify(SOURCE)},"values":{\n${meshes.join(",\n")}\n}}\n`,
);

/** Decodes every compressed view of a GLB file. */
function glbViews(name) {
  const file = readFileSync(
      new URL(`tests/fixtures/gltf/meshopt/${name}`, root),
    ),
    jsonLength = file.readUInt32LE(12),
    document = JSON.parse(file.toString("utf8", 20, 20 + jsonLength)),
    binary = file.subarray(28 + jsonLength);
  return document.bufferViews.flatMap(({ extensions = {} }) => {
    const view =
      extensions.KHR_meshopt_compression ?? extensions.EXT_meshopt_compression;
    if (!view) return [];
    const {
        byteOffset = 0,
        byteLength,
        count,
        byteStride: stride,
        mode,
      } = view,
      filter = view.filter ?? "NONE",
      encoded = Uint8Array.from(
        binary.subarray(byteOffset, byteOffset + byteLength),
      ),
      decoded = new Uint8Array(count * stride);
    MeshoptDecoder.decodeGltfBuffer(
      decoded,
      count,
      stride,
      encoded,
      mode,
      filter,
    );
    return [{ count, stride, mode, filter, encoded, decoded }];
  });
}

/** Encodes the two positions of the loader tests. */
function encodedPair(version) {
  const decoded = new Uint8Array(Float32Array.of(1, -2, 3, 4, 5, 6).buffer),
    encoded = MeshoptEncoder.encodeGltfBuffer(
      decoded,
      2,
      12,
      "ATTRIBUTES",
      version,
    ),
    check = new Uint8Array(24);
  MeshoptDecoder.decodeGltfBuffer(check, 2, 12, encoded, "ATTRIBUTES", "NONE");
  assert.deepEqual(check, decoded);
  return {
    count: 2,
    stride: 12,
    mode: "ATTRIBUTES",
    filter: "NONE",
    encoded,
    decoded,
  };
}

const views = [
  encodedPair(0),
  encodedPair(1),
  ...glbViews("ext-cube.glb"),
  ...glbViews("khr-cube.glb"),
];
save(
  "tests/fixtures/gltf/meshopt/recorded/codec.json",
  `{"page":"codec","source":${JSON.stringify(SOURCE)},"values":{"views":[\n${views
    .map((view) => JSON.stringify(encode(view)))
    .join(",\n")}\n]}}\n`,
);
