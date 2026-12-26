import { expect, it } from "vitest";
import { validateBytes } from "gltf-validator";

// Khronos 2.0.0-dev.3.10 verdicts for comparison with a future validator (#1795).
// Build raw bytes independently of the exporter. All chunks are four-byte
// aligned. JSON uses space padding and binary data uses zero padding.
function chunk(type: string, payload: Buffer) {
  const length = Math.ceil(payload.length / 4) * 4;
  const bytes = Buffer.alloc(8 + length, type === "JSON" ? 32 : 0);
  bytes.writeUInt32LE(length);
  bytes.write(type, 4);
  payload.copy(bytes, 8);
  return bytes;
}

function glb(doc: object, ...chunks: Buffer[]) {
  const bytes = Buffer.concat([
    Buffer.alloc(12),
    chunk("JSON", Buffer.from(JSON.stringify(doc))),
    ...chunks,
  ]);
  bytes.write("glTF");
  bytes.writeUInt32LE(2, 4);
  bytes.writeUInt32LE(bytes.length, 8);
  return bytes;
}

function triangle() {
  const positions = Buffer.alloc(36);
  positions.writeFloatLE(1, 12);
  positions.writeFloatLE(1, 28);
  const doc = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: "VEC3",
        min: [0, 0, 0],
        max: [1, 1, 0],
      },
    ],
    bufferViews: [{ buffer: 0, byteLength: 36, target: 34962 }],
    buffers: [{ byteLength: 36 }],
  };
  return { doc, positions };
}

const missingBounds = {
  code: "MESH_PRIMITIVE_POSITION_ACCESSOR_WITHOUT_BOUNDS",
  severity: 0,
  pointer: "/meshes/0/primitives/0/attributes/POSITION",
};
const missingScene = {
  code: "UNRESOLVED_REFERENCE",
  severity: 0,
  pointer: "/scene",
};
const maxMismatch = {
  code: "ACCESSOR_MAX_MISMATCH",
  severity: 0,
  pointer: "/accessors/0/max/0",
};
const unexpected = {
  code: "UNEXPECTED_PROPERTY",
  severity: 1,
  pointer: "/unexpected",
};

interface Fixture {
  name: string;
  edit?: (input: ReturnType<typeof triangle>) => void;
  errors: number;
  warnings: number;
  messages: { code: string; severity: number; pointer: string }[];
}

const cases: Fixture[] = [
  { name: "valid", errors: 0, warnings: 0, messages: [] },
  {
    name: "schema",
    edit: ({ doc }) => Reflect.deleteProperty(doc.asset, "version"),
    errors: 1,
    warnings: 0,
    messages: [{ code: "UNDEFINED_PROPERTY", severity: 0, pointer: "/asset" }],
  },
  {
    name: "link",
    edit: ({ doc }) => {
      doc.scene = 5;
    },
    errors: 1,
    warnings: 0,
    messages: [missingScene],
  },
  {
    name: "semantic",
    edit: ({ doc }) => Reflect.deleteProperty(doc.accessors[0], "min"),
    errors: 1,
    warnings: 0,
    messages: [missingBounds],
  },
  {
    name: "data",
    edit: ({ doc }) => {
      doc.accessors[0].max[0] = 2;
    },
    errors: 1,
    warnings: 0,
    messages: [maxMismatch],
  },
  {
    name: "warning",
    edit: ({ doc }) => Object.assign(doc, { unexpected: true }),
    errors: 0,
    warnings: 1,
    messages: [unexpected],
  },
  {
    name: "multiple",
    edit: ({ doc }) => {
      doc.scene = 5;
      Reflect.deleteProperty(doc.accessors[0], "min");
    },
    errors: 2,
    warnings: 0,
    messages: [missingScene, missingBounds],
  },
  {
    name: "duplicate node",
    edit: ({ doc }) => {
      doc.scenes[0].nodes.push(0);
    },
    errors: 1,
    warnings: 0,
    messages: [
      { code: "DUPLICATE_ELEMENTS", severity: 0, pointer: "/scenes/0/nodes/1" },
    ],
  },
  {
    name: "cyclic node",
    edit: ({ doc }) => Object.assign(doc.nodes[0], { children: [0] }),
    errors: 2,
    warnings: 0,
    messages: [
      {
        code: "SCENE_NON_ROOT_NODE",
        severity: 0,
        pointer: "/scenes/0/nodes/0",
      },
      { code: "NODE_LOOP", severity: 0, pointer: "/nodes/0" },
    ],
  },
  {
    name: "oversized accessor",
    edit: ({ doc }) => {
      doc.bufferViews[0].byteLength = 24;
    },
    errors: 1,
    warnings: 0,
    messages: [
      { code: "ACCESSOR_TOO_LONG", severity: 0, pointer: "/accessors/0" },
    ],
  },
  {
    name: "short binary chunk",
    edit: ({ doc }) => {
      doc.buffers[0].byteLength = 40;
    },
    errors: 1,
    warnings: 0,
    messages: [
      {
        code: "BUFFER_BYTE_LENGTH_MISMATCH",
        severity: 0,
        pointer: "/buffers/0",
      },
    ],
  },
  {
    name: "out-of-bounds binary coordinate",
    edit: ({ positions }) => {
      positions.writeFloatLE(2, 12);
    },
    errors: 2,
    warnings: 0,
    messages: [
      maxMismatch,
      {
        code: "ACCESSOR_ELEMENT_OUT_OF_MAX_BOUND",
        severity: 0,
        pointer: "/accessors/0/max/0",
      },
    ],
  },
  {
    name: "nonfinite binary coordinate",
    edit: ({ positions }) => {
      positions.writeFloatLE(NaN, 0);
    },
    errors: 3,
    warnings: 0,
    messages: [
      { code: "ACCESSOR_INVALID_FLOAT", severity: 0, pointer: "/accessors/0" },
      {
        code: "ACCESSOR_MIN_MISMATCH",
        severity: 0,
        pointer: "/accessors/0/min/0",
      },
      maxMismatch,
    ],
  },
  {
    name: "missing target hint",
    edit: ({ doc }) => Reflect.deleteProperty(doc.bufferViews[0], "target"),
    errors: 0,
    warnings: 0,
    messages: [
      {
        code: "BUFFER_VIEW_TARGET_MISSING",
        severity: 3,
        pointer: "/meshes/0/primitives/0/attributes/POSITION",
      },
    ],
  },
  {
    name: "unsupported optional extension",
    edit: ({ doc }) =>
      Object.assign(doc, { extensionsUsed: ["VENDOR_unknown"] }),
    errors: 0,
    warnings: 0,
    messages: [
      {
        code: "UNSUPPORTED_EXTENSION",
        severity: 2,
        pointer: "/extensionsUsed/0",
      },
    ],
  },
  {
    name: "two warnings and independent link and data errors",
    edit: ({ doc }) => {
      Object.assign(doc, { unexpected: true });
      Object.assign(doc.nodes[0], { unexpected: true });
      doc.scene = 5;
      doc.accessors[0].max[0] = 2;
    },
    errors: 2,
    warnings: 2,
    messages: [
      unexpected,
      { ...unexpected, pointer: "/nodes/0/unexpected" },
      missingScene,
      maxMismatch,
    ],
  },
];
for (const { name, edit, errors, warnings, messages } of cases) {
  it(`matches the Khronos GLB verdict for the ${name} fixture`, async () => {
    const input = triangle();
    edit?.(input);
    const { issues } = await validateBytes(
      glb(input.doc, chunk("BIN\0", input.positions)),
    );
    expect(issues.numErrors).toBe(errors);
    expect(issues.numWarnings).toBe(warnings);
    expect(issues.messages).toHaveLength(messages.length);
    for (const message of messages)
      expect(issues.messages).toContainEqual(expect.objectContaining(message));
  });
}

it("identifies a container length error at the end of the supplied bytes", async () => {
  const { doc, positions } = triangle();
  const bytes = glb(doc, chunk("BIN\0", positions));
  bytes.writeUInt32LE(bytes.length + 4, 8);
  const { issues } = await validateBytes(bytes);
  expect(issues).toMatchObject({
    numErrors: 1,
    numWarnings: 0,
    messages: [
      { code: "GLB_LENGTH_MISMATCH", severity: 0, offset: bytes.length },
    ],
  });
});

it("distinguishes a valid JSON-only GLB, an unknown optional chunk and a duplicate JSON chunk", async () => {
  const doc = { asset: { version: "2.0" } };
  const clean = glb(doc);
  expect((await validateBytes(clean)).issues).toMatchObject({
    numErrors: 0,
    numWarnings: 0,
    messages: [],
  });
  const extra = Buffer.from("{}");
  const unknown = await validateBytes(glb(doc, chunk("TEST", extra)));
  expect(unknown.issues).toMatchObject({
    numErrors: 0,
    numWarnings: 1,
    messages: [
      { code: "GLB_UNKNOWN_CHUNK_TYPE", severity: 1, offset: clean.length },
    ],
  });
  const duplicate = await validateBytes(glb(doc, chunk("JSON", extra)));
  expect(duplicate.issues).toMatchObject({
    numErrors: 1,
    numWarnings: 0,
    messages: [
      { code: "GLB_DUPLICATE_CHUNK", severity: 0, offset: clean.length },
    ],
  });
});
