import { expect, it } from "vitest";
import { validateBytes } from "gltf-validator";

// Khronos 2.0.0-dev.3.10 verdicts for comparison with a future validator (#1795).
const cases = [
  ["valid", 0, 0, []],
  ["schema", 1, 0, ["UNDEFINED_PROPERTY"]],
  ["link", 1, 0, ["UNRESOLVED_REFERENCE"]],
  ["semantic", 1, 0, ["MESH_PRIMITIVE_POSITION_ACCESSOR_WITHOUT_BOUNDS"]],
  ["data", 1, 0, ["ACCESSOR_MAX_MISMATCH"]],
  ["container", 1, 0, ["GLB_LENGTH_MISMATCH"]],
  ["warning", 0, 1, ["UNEXPECTED_PROPERTY"]],
  [
    "multiple",
    2,
    0,
    ["UNRESOLVED_REFERENCE", "MESH_PRIMITIVE_POSITION_ACCESSOR_WITHOUT_BOUNDS"],
  ],
] as const;

// Build bytes independently of the exporter so the same defect cannot affect both.
function triangle(fault: (typeof cases)[number][0]) {
  const doc = {
    asset: fault === "schema" ? {} : { version: "2.0" },
    scene: fault === "link" || fault === "multiple" ? 5 : 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: "VEC3",
        min:
          fault === "semantic" || fault === "multiple" ? undefined : [0, 0, 0],
        max: [fault === "data" ? 2 : 1, 1, 0],
      },
    ],
    bufferViews: [{ buffer: 0, byteLength: 36, target: 34962 }],
    buffers: [{ byteLength: 36 }],
    unexpected: fault === "warning" ? true : undefined,
  };
  const json = Buffer.from(JSON.stringify(doc));
  const padded = Math.ceil(json.length / 4) * 4;
  const bytes = Buffer.alloc(20 + padded + 8 + 36);
  bytes.write("glTF");
  bytes.writeUInt32LE(2, 4);
  bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(padded, 12);
  bytes.write("JSON", 16);
  bytes.fill(32, 20, 20 + padded);
  json.copy(bytes, 20);
  const bin = 20 + padded;
  bytes.writeUInt32LE(36, bin);
  bytes.write("BIN\0", bin + 4);
  bytes.writeFloatLE(1, bin + 8 + 12);
  bytes.writeFloatLE(1, bin + 8 + 28);
  if (fault === "container") bytes.writeUInt32LE(bytes.length + 4, 8);
  return bytes;
}
for (const [name, errors, warnings, codes] of cases) {
  it(`matches the Khronos GLB verdict for the ${name} fixture`, async () => {
    const { issues } = await validateBytes(triangle(name));
    expect(issues.numErrors).toBe(errors);
    expect(issues.numWarnings).toBe(warnings);
    expect(issues.messages).toHaveLength(codes.length);
    for (const code of codes)
      expect(issues.messages).toContainEqual(expect.objectContaining({ code }));
  });
}
