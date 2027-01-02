import { readFileSync } from "node:fs";
/**
 * §78's glTF parse tier (A-19, 2026-08-29) — the unit half.
 *
 * Half of this suite is malformed files, deliberately: §96 says a glTF file
 * is untrusted input, and the loader's contract is that every malformed shape
 * is refused with a §85-precise error naming the exact location — never
 * accepted, never silently repaired. The other half proves the happy tier:
 * both containers, every attribute the geometry layer has, the sampler and
 * material mappings, skins, and animations, all as pure functions of the
 * input bytes (§33).
 */

import { isFourError, resetDevWarnings } from "@fourjs/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerBoundedImageDecoder } from "../src/image-memory.js";

import {
  createGltfLoader,
  type FetchResponse,
  type GltfAsset,
  type GltfLoaderOptions,
  type TextureAsset,
  type BasisTranscoder,
} from "../src/index.js";

/** Standard base64 of some bytes (tests run under Node). */
function b64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

/** An embedded glTF buffer. */
function dataUri(bytes: Uint8Array): string {
  return `data:application/octet-stream;base64,${b64(bytes)}`;
}

/** A response whose body is `bytes`. */
function bytesResponse(bytes: Uint8Array): FetchResponse {
  const buffer = bytes.slice().buffer;
  return {
    ok: true,
    status: 200,
    text: () => Promise.reject(new Error("not text")),
    json: () => Promise.reject(new Error("not json")),
    arrayBuffer: () => Promise.resolve(buffer),
  };
}

/** A response whose body is the JSON encoding of `document`. */
function jsonResponse(document: unknown): FetchResponse {
  return bytesResponse(new TextEncoder().encode(JSON.stringify(document)));
}

/** Concatenates typed arrays into one buffer, 4-byte aligned per part. */
function pack(...parts: ArrayBufferView[]): {
  bytes: Uint8Array;
  offsets: number[];
} {
  const offsets: number[] = [];
  let length = 0;
  for (const part of parts) {
    length = Math.ceil(length / 4) * 4;
    offsets.push(length);
    length += part.byteLength;
  }
  const bytes = new Uint8Array(length);
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    bytes.set(
      new Uint8Array(part.buffer, part.byteOffset, part.byteLength),
      offsets[i],
    );
  }
  return { bytes, offsets };
}

/** Loads a JSON document through a fresh loader. */
function load(
  document: unknown,
  options: GltfLoaderOptions = {},
): Promise<GltfAsset> {
  return createGltfLoader(options).load(jsonResponse(document), "/model.gltf");
}

/** Asserts a load refuses with `ASSET_LOAD_FAILED` matching `pattern`. */
async function expectRefusal(
  work: Promise<GltfAsset>,
  pattern: RegExp,
): Promise<void> {
  const error = await work.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeDefined();
  expect(isFourError(error)).toBe(true);
  if (isFourError(error)) {
    expect(error.code).toBe("ASSET_LOAD_FAILED");
    expect(error.message).toMatch(pattern);
  }
}

const TRI_POSITIONS = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
const TRI_INDICES = new Uint16Array([0, 1, 2]);

describe("relative glTF dependencies from network and virtual asset URLs", () => {
  it.each([
    [
      "https://cdn.example:9443/a/b/model.gltf?t=/x#one",
      "../mesh.bin?v=/a/../b",
      "https://cdn.example:9443/a/mesh.bin?v=/a/../b",
    ],
    ["//cdn.example/a.gltf", "./images/t.bin", "//cdn.example/images/t.bin"],
    ["https://example.test", "../../t.bin", "https://example.test/t.bin"],
    ["/a/model.gltf", "../../t.bin", "/t.bin"],
    ["a/model.gltf", "../../t.bin", "../t.bin"],
    ["model.gltf", "file.bin", "file.bin"],
    [
      "https://example.test/a/model.gltf?v=/bc",
      "?v=2",
      "https://example.test/a/model.gltf?v=2",
    ],
    [
      "https://example.test/a/model.gltf?v=1#old",
      "#new",
      "https://example.test/a/model.gltf?v=1#new",
    ],
    ["/a/b/model.gltf", "../c/", "/a/c/"],
  ])("loads %s + %s using %s", async (base, uri, expected) => {
    const fetch = vi.fn(() =>
      Promise.resolve(bytesResponse(new Uint8Array([1]))),
    );
    await createGltfLoader({ fetch }).load(
      jsonResponse({
        asset: { version: "2.0" },
        buffers: [{ uri, byteLength: 1 }],
      }),
      base,
    );
    expect(fetch).toHaveBeenCalledWith(expected, undefined);
  });
});

/** A minimal valid one-triangle document over an embedded buffer. */
function triangleDocument(): Record<string, unknown> {
  const { bytes, offsets } = pack(TRI_POSITIONS, TRI_INDICES);
  return {
    asset: { version: "2.0" },
    buffers: [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }],
    bufferViews: [
      { buffer: 0, byteOffset: offsets[0], byteLength: 36 },
      { buffer: 0, byteOffset: offsets[1], byteLength: 6 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
      { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  };
}

/** Deep-clones a document so a test can corrupt its own copy. */
function corrupt(
  document: Record<string, unknown>,
  edit: (copy: Record<string, unknown>) => void,
): Record<string, unknown> {
  const copy = JSON.parse(JSON.stringify(document)) as Record<string, unknown>;
  edit(copy);
  return copy;
}

/** Builds a GLB container; the knobs exist so tests can corrupt it. */
function glb(
  json: unknown,
  bin: Uint8Array | null = null,
  edit?: {
    version?: number;
    declaredLength?: number;
    firstChunkType?: number;
    extraChunk?: { type: number; bytes: Uint8Array };
    secondBin?: boolean;
    truncateTo?: number;
  },
): Uint8Array {
  const encoder = new TextEncoder();
  const jsonBytes = encoder.encode(JSON.stringify(json));
  const jsonPadded = new Uint8Array(
    Math.ceil(jsonBytes.byteLength / 4) * 4,
  ).fill(0x20);
  jsonPadded.set(jsonBytes);
  const chunks: { type: number; bytes: Uint8Array }[] = [
    { type: edit?.firstChunkType ?? 0x4e4f534a, bytes: jsonPadded },
  ];
  if (bin !== null) {
    const binPadded = new Uint8Array(Math.ceil(bin.byteLength / 4) * 4);
    binPadded.set(bin);
    chunks.push({ type: 0x004e4942, bytes: binPadded });
    if (edit?.secondBin === true) {
      chunks.push({ type: 0x004e4942, bytes: binPadded });
    }
  }
  if (edit?.extraChunk !== undefined) {
    chunks.push(edit.extraChunk);
  }
  let total = 12;
  for (const chunk of chunks) {
    total += 8 + chunk.bytes.byteLength;
  }
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, edit?.version ?? 2, true);
  view.setUint32(8, edit?.declaredLength ?? total, true);
  let offset = 12;
  for (const chunk of chunks) {
    view.setUint32(offset, chunk.bytes.byteLength, true);
    view.setUint32(offset + 4, chunk.type, true);
    out.set(chunk.bytes, offset + 8);
    offset += 8 + chunk.bytes.byteLength;
  }
  return edit?.truncateTo === undefined
    ? out
    : out.subarray(0, edit.truncateTo);
}

/** Loads GLB bytes through a fresh loader. */
function loadGlb(
  bytes: Uint8Array,
  options: GltfLoaderOptions = {},
): Promise<GltfAsset> {
  return createGltfLoader(options).load(bytesResponse(bytes), "/model.glb");
}

/** A GLB whose JSON references the BIN chunk for the triangle. */
function triangleGlb(): Uint8Array {
  const { bytes } = pack(TRI_POSITIONS, TRI_INDICES);
  const document = corrupt(triangleDocument(), (copy) => {
    copy["buffers"] = [{ byteLength: bytes.byteLength }];
  });
  return glb(document, bytes);
}

/**
 * The fake codec of `texture-manifest.test.ts`: encoded bytes are
 * `[width, height, ...rgba top row first]`.
 */
const fakeDecode = (
  data: ArrayBuffer,
): {
  width: number;
  height: number;
  data: Uint8Array;
} => {
  const bytes = new Uint8Array(data);
  return { width: bytes[0], height: bytes[1], data: bytes.slice(2) };
};

/** A 1 × 2 fake-encoded image: top row 200s, bottom row 100s. */
const ENCODED_IMAGE = new Uint8Array([
  1, 2, 200, 200, 200, 200, 100, 100, 100, 100,
]);

/** A document whose one material samples a base-colour texture. */
function texturedDocument(): Record<string, unknown> {
  const base = triangleDocument();
  return corrupt(base, (copy) => {
    copy["images"] = [{ uri: dataUri(ENCODED_IMAGE), mimeType: "image/png" }];
    copy["samplers"] = [{ magFilter: 9728, wrapS: 33071, wrapT: 33071 }];
    copy["textures"] = [{ source: 0, sampler: 0 }];
    copy["materials"] = [
      { pbrMetallicRoughness: { baseColorTexture: { index: 0 } } },
    ];
    const meshes = copy["meshes"] as {
      primitives: { material?: number }[];
    }[];
    meshes[0].primitives[0].material = 0;
  });
}

/** A skinned two-bone document with one LINEAR rotation animation. */
function skinnedDocument(): Record<string, unknown> {
  const positions = new Float32Array([
    -0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0,
  ]);
  const joints = new Uint16Array([
    0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0,
  ]);
  const weights = new Float32Array([
    1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0,
  ]);
  const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
  const binds = new Float32Array(32);
  for (const base of [0, 16]) {
    binds[base] = 1;
    binds[base + 5] = 1;
    binds[base + 10] = 1;
    binds[base + 15] = 1;
  }
  binds[16 + 13] = -1;
  const times = new Float32Array([0, 1]);
  const rotations = new Float32Array([
    0,
    0,
    0,
    1,
    0,
    0,
    Math.SQRT1_2,
    Math.SQRT1_2,
  ]);
  const { bytes, offsets } = pack(
    positions,
    joints,
    weights,
    indices,
    binds,
    times,
    rotations,
  );
  return {
    asset: { version: "2.0" },
    buffers: [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }],
    bufferViews: [
      { buffer: 0, byteOffset: offsets[0], byteLength: positions.byteLength },
      { buffer: 0, byteOffset: offsets[1], byteLength: joints.byteLength },
      { buffer: 0, byteOffset: offsets[2], byteLength: weights.byteLength },
      { buffer: 0, byteOffset: offsets[3], byteLength: indices.byteLength },
      { buffer: 0, byteOffset: offsets[4], byteLength: binds.byteLength },
      { buffer: 0, byteOffset: offsets[5], byteLength: times.byteLength },
      { buffer: 0, byteOffset: offsets[6], byteLength: rotations.byteLength },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 4, type: "VEC3" },
      { bufferView: 1, componentType: 5123, count: 4, type: "VEC4" },
      { bufferView: 2, componentType: 5126, count: 4, type: "VEC4" },
      { bufferView: 3, componentType: 5123, count: 6, type: "SCALAR" },
      { bufferView: 4, componentType: 5126, count: 2, type: "MAT4" },
      { bufferView: 5, componentType: 5126, count: 2, type: "SCALAR" },
      { bufferView: 6, componentType: 5126, count: 2, type: "VEC4" },
    ],
    meshes: [
      {
        primitives: [
          {
            attributes: { POSITION: 0, JOINTS_0: 1, WEIGHTS_0: 2 },
            indices: 3,
          },
        ],
      },
    ],
    skins: [{ joints: [1, 2], inverseBindMatrices: 4 }],
    nodes: [
      { mesh: 0, skin: 0, name: "column" },
      { children: [2], name: "root" },
      { translation: [0, 1, 0], name: "elbow" },
    ],
    scenes: [{ nodes: [0, 1] }],
    scene: 0,
    animations: [
      {
        name: "bend",
        samplers: [{ input: 5, output: 6, interpolation: "LINEAR" }],
        channels: [{ sampler: 0, target: { node: 2, path: "rotation" } }],
      },
    ],
  };
}

beforeEach(() => {
  resetDevWarnings();
});

describe.each([
  ["EXT_texture_webp", "decodeWebp", "webp"],
  ["EXT_texture_avif", "decodeAvif", "avif"],
] as const)("%s source selection", (extension, option, suffix) => {
  const bytes = readFileSync(
    new URL(
      "../../../tests/fixtures/gltf/raster/green." + suffix,
      import.meta.url,
    ),
  );
  function document(required: boolean, fallback: boolean) {
    return {
      asset: { version: "2.0" },
      extensionsUsed: [extension],
      ...(required ? { extensionsRequired: [extension] } : {}),
      images: [
        { uri: "unused.png" },
        { uri: "data:image/" + suffix + ";base64," + bytes.toString("base64") },
      ],
      textures: [
        {
          ...(fallback ? { source: 0 } : {}),
          extensions: { [extension]: { source: 1 } },
        },
      ],
      materials: [
        {
          extensions: {
            KHR_materials_specular: {
              specularTexture: { index: 0 },
              specularColorTexture: { index: 0 },
            },
          },
          pbrMetallicRoughness: {
            baseColorTexture: { index: 0 },
            metallicRoughnessTexture: { index: 0 },
          },
          normalTexture: { index: 0 },
          occlusionTexture: { index: 0 },
          emissiveTexture: { index: 0 },
        },
      ],
    };
  }
  const decode = vi.fn(() => ({
    width: 8,
    height: 8,
    data: new Uint8Array(256),
  }));
  it("selects extension data for all material slots and probes it before decoding", async () => {
    decode.mockClear();
    const a = await load(document(true, true), { [option]: decode });
    expect(decode).toHaveBeenCalledTimes(1);
    const m = a.materials[0];
    expect([
      m.baseColorTexture,
      m.metallicRoughnessTexture,
      m.normalTexture,
      m.occlusionTexture,
      m.emissiveTexture,
      m.specularTexture,
      m.specularColorTexture,
    ]).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(a.textures[0]?.width).toBe(8);
    await expect(
      load(document(true, false), {
        [option]: decode,
        maximumDecodedBytes: 12,
      }),
    ).rejects.toThrow();
    expect(decode).toHaveBeenCalledTimes(1);
    const malformed = document(false, true);
    malformed.images[1].uri = "data:image/png;base64,AAAA";
    await expect(load(malformed, { [option]: decode })).rejects.toThrow();
    expect(decode).toHaveBeenCalledTimes(1);
  });
  it("honors required and optional capabilities and validates unused sources", async () => {
    await expect(load(document(true, true))).rejects.toThrow(extension);
    const fallback = document(false, true);
    fallback.images[0].uri = dataUri(new Uint8Array([42]));
    const a = await load(fallback, {
      decodeTexture: () => ({ width: 1, height: 1, data: new Uint8Array(4) }),
    });
    expect(a.textures[0]?.width).toBe(1);
    expect(
      (await load(document(false, false))).materials[0].ignoredTextures,
    ).toHaveLength(7);
    fallback.textures[0].extensions[extension].source = 5;
    await expect(load(fallback)).rejects.toThrow();
  });
});

describe("containers", () => {
  it("parses a .gltf JSON body with an embedded buffer", async () => {
    const asset = await load(triangleDocument());
    expect(asset.url).toBe("/model.gltf");
    expect(asset.meshes).toHaveLength(1);
    expect([...asset.meshes[0].primitives[0].positions]).toEqual([
      ...TRI_POSITIONS,
    ]);
    expect([...(asset.meshes[0].primitives[0].indices ?? [])]).toEqual([
      0, 1, 2,
    ]);
    expect(asset.defaultScene).toBe(0);
    expect(asset.scenes[0].nodes).toEqual([0]);
    expect(asset.ignored).toEqual([]);
  });

  it("parses a GLB whose buffer is the BIN chunk", async () => {
    const asset = await loadGlb(triangleGlb());
    expect([...asset.meshes[0].primitives[0].positions]).toEqual([
      ...TRI_POSITIONS,
    ]);
  });

  it("ignores an unknown trailing GLB chunk, with a record", async () => {
    const { bytes } = pack(TRI_POSITIONS, TRI_INDICES);
    const document = corrupt(triangleDocument(), (copy) => {
      copy["buffers"] = [{ byteLength: bytes.byteLength }];
    });
    const container = glb(document, bytes, {
      extraChunk: { type: 0x12345678, bytes: new Uint8Array(4) },
    });
    const asset = await loadGlb(container);
    expect(asset.ignored).toEqual(["1 unknown GLB chunk(s)"]);
  });

  it("refuses a truncated GLB", async () => {
    await expectRefusal(
      loadGlb(glb(triangleDocument(), null, { truncateTo: 16 })),
      /truncated/,
    );
  });

  it("refuses a GLB with the wrong container version", async () => {
    await expectRefusal(
      loadGlb(glb(triangleDocument(), null, { version: 1 })),
      /version 1 is not 2/,
    );
  });

  it("refuses a GLB whose declared length exceeds the body (§96)", async () => {
    await expectRefusal(
      loadGlb(glb(triangleDocument(), null, { declaredLength: 1 << 20 })),
      /declared length/,
    );
  });

  it("refuses a GLB chunk that overruns the container (§96)", async () => {
    const container = glb(triangleDocument());
    // Inflate the first chunk's length field past the container's end.
    new DataView(container.buffer).setUint32(12, 1 << 20, true);
    await expectRefusal(loadGlb(container), /overruns the container/);
  });

  it("refuses an unaligned GLB chunk length", async () => {
    const container = glb(triangleDocument());
    new DataView(container.buffer).setUint32(12, 13, true);
    await expectRefusal(loadGlb(container), /4-byte aligned/);
  });

  it("refuses a GLB whose first chunk is not JSON", async () => {
    await expectRefusal(
      loadGlb(glb(triangleDocument(), null, { firstChunkType: 0x004e4942 })),
      /first chunk must be JSON/,
    );
  });

  it("refuses a second JSON chunk", async () => {
    const document = triangleDocument();
    const jsonBytes = new TextEncoder().encode(JSON.stringify(document));
    const padded = new Uint8Array(Math.ceil(jsonBytes.byteLength / 4) * 4).fill(
      0x20,
    );
    padded.set(jsonBytes);
    await expectRefusal(
      loadGlb(
        glb(document, null, {
          extraChunk: { type: 0x4e4f534a, bytes: padded },
        }),
      ),
      /second JSON chunk/,
    );
  });

  it("refuses a second BIN chunk", async () => {
    const { bytes } = pack(TRI_POSITIONS, TRI_INDICES);
    const document = corrupt(triangleDocument(), (copy) => {
      copy["buffers"] = [{ byteLength: bytes.byteLength }];
    });
    await expectRefusal(
      loadGlb(glb(document, bytes, { secondBin: true })),
      /second BIN chunk/,
    );
  });

  it("refuses a GLB whose only chunk is an unknown type (no JSON chunk)", async () => {
    const container = glb(triangleDocument(), null, {
      firstChunkType: 0x12345678,
    });
    await expectRefusal(loadGlb(container), /no JSON chunk/);
  });

  it("refuses trailing bytes between the last chunk and the declared end", async () => {
    const container = glb(triangleDocument());
    const extended = new Uint8Array(container.byteLength + 4);
    extended.set(container);
    new DataView(extended.buffer).setUint32(8, container.byteLength + 4, true);
    await expectRefusal(loadGlb(extended), /trailing bytes/);
  });

  it("refuses a body that is not JSON, naming the document", async () => {
    await expectRefusal(
      loadGlb(new Uint8Array([0x7b, 0x6e, 0x6f, 0x70])),
      /not JSON/,
    );
  });

  it("refuses a runtime with no TextDecoder, naming the way out", async () => {
    vi.stubGlobal("TextDecoder", undefined);
    try {
      const loader = createGltfLoader();
      await expectRefusal(
        loader.load(jsonResponse(triangleDocument()), "/model.gltf"),
        /no TextDecoder/,
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("document shell", () => {
  it("refuses a missing asset record", async () => {
    await expectRefusal(
      load(corrupt(triangleDocument(), (c) => delete c["asset"])),
      /asset: expected an object/,
    );
  });

  it("refuses a non-2.x version", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => (c["asset"] = { version: "1.0" })),
      ),
      /expected a 2\.x version/,
    );
  });

  it("refuses every extensionsRequired entry by name", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          c["extensionsRequired"] = ["KHR_draco_mesh_compression"];
        }),
      ),
      /KHR_draco_mesh_compression/,
    );
  });

  it("loads dielectric IOR and scales linear emission for required material extensions", async () => {
    const asset = await load(
      corrupt(triangleDocument(), (c) => {
        c["extensionsRequired"] = c["extensionsUsed"] = [
          "KHR_materials_ior",
          "KHR_materials_emissive_strength",
        ];
        c["materials"] = [
          {
            emissiveFactor: [0.25, 0.5, 1],
            extensions: {
              KHR_materials_ior: { ior: 2.4 },
              KHR_materials_emissive_strength: { emissiveStrength: 4 },
            },
          },
        ];
      }),
    );
    expect(asset.materials[0].ior).toBe(2.4);
    expect(asset.materials[0].emissive).toEqual([1, 2, 4]);
    expect(asset.ignored).toEqual([]);
  });

  it("accepts required anisotropy, negative rotations and validates strength", async () => {
    const scene = (ext: Record<string, unknown>) =>
      corrupt(triangleDocument(), (c) => {
        c.extensionsUsed = c.extensionsRequired = ["KHR_materials_anisotropy"];
        c.materials = [{ extensions: { KHR_materials_anisotropy: ext } }];
      });
    expect((await load(scene({}))).materials[0]).toMatchObject({
      anisotropy: 0,
      anisotropyRotation: 0,
      anisotropyTexture: null,
    });
    expect(
      (await load(scene({ anisotropyStrength: 0.7, anisotropyRotation: -3 })))
        .materials[0],
    ).toMatchObject({ anisotropy: 0.7, anisotropyRotation: -3 });
    await expectRefusal(
      load(scene({ anisotropyStrength: -1 })),
      /Anisotropy strength/,
    );
  });
  it("loads required thin films with defaults and validates their finite domains", async () => {
    const scene = (film: Record<string, unknown>) =>
      corrupt(triangleDocument(), (c) => {
        c.extensionsUsed = c.extensionsRequired = ["KHR_materials_iridescence"];
        c.materials = [{ extensions: { KHR_materials_iridescence: film } }];
      });
    expect((await load(scene({}))).materials[0]).toMatchObject({
      iridescence: 0,
      iridescenceIOR: 1.3,
      iridescenceThicknessRange: [100, 400],
      iridescenceTexture: null,
      iridescenceThicknessTexture: null,
    });
    for (const ext of [
      { iridescenceFactor: 1.01 },
      { iridescenceIor: 0.9 },
      { iridescenceThicknessMinimum: -1 },
      { iridescenceThicknessMinimum: 410 },
    ]) {
      await expectRefusal(load(scene(ext)), /Invalid iridescence/);
    }
  });
  it("reads required sheen defaults and enforces factor ranges", async () => {
    const scene = (sheen: Record<string, unknown>) =>
      corrupt(triangleDocument(), (c) => {
        c["extensionsUsed"] = c["extensionsRequired"] = ["KHR_materials_sheen"];
        c["materials"] = [{ extensions: { KHR_materials_sheen: sheen } }];
      });
    expect((await load(scene({}))).materials[0]).toMatchObject({
      sheenColor: [0, 0, 0],
      sheenRoughness: 0,
    });
    for (const ext of [
      { sheenColorFactor: [0, 0, 1.1] },
      { sheenRoughnessFactor: -1 },
    ])
      await expectRefusal(load(scene(ext)), /Sheen factors/);
  });
  it("parses required diffuse roughness with its default and bounded factor", async () => {
    const scene = (ext: Record<string, unknown>) =>
      corrupt(triangleDocument(), (c) => {
        c.extensionsUsed = c.extensionsRequired = [
          "KHR_materials_diffuse_roughness",
        ];
        c.materials = [
          { extensions: { KHR_materials_diffuse_roughness: ext } },
        ];
      });
    expect((await load(scene({}))).materials[0]).toMatchObject({
      diffuseRoughness: 0,
      diffuseRoughnessTexture: null,
    });
    for (const value of [-0.1, 1.1])
      await expectRefusal(
        load(scene({ diffuseRoughnessFactor: value })),
        /Diffuse roughness/,
      );
    await expectRefusal(
      load(scene({ diffuseRoughnessTexture: { index: 2 } })),
      /texture/i,
    );
  });
  it("reads diffuse transmission defaults and validates the individual factors", async () => {
    const scene = (ext: Record<string, unknown>) =>
      corrupt(triangleDocument(), (c) => {
        c.extensionsUsed = c.extensionsRequired = [
          "KHR_materials_diffuse_transmission",
        ];
        c.materials = [
          { extensions: { KHR_materials_diffuse_transmission: ext } },
        ];
      });
    expect((await load(scene({}))).materials[0]).toMatchObject({
      diffuseTransmission: 0,
      diffuseTransmissionColor: [1, 1, 1],
      diffuseTransmissionTexture: null,
      diffuseTransmissionColorTexture: null,
    });
    for (const ext of [
      { diffuseTransmissionFactor: -1 },
      { diffuseTransmissionColorFactor: [0, 2, 1] },
    ])
      await expectRefusal(load(scene(ext)), /Diffuse transmission factors/);
  });
  it("loads required dispersion with a zero default and a nonnegative domain", async () => {
    const scene = (ext: Record<string, unknown>) =>
      corrupt(triangleDocument(), (c) => {
        c.extensionsUsed = c.extensionsRequired = ["KHR_materials_dispersion"];
        c.materials = [{ extensions: { KHR_materials_dispersion: ext } }];
      });
    expect((await load(scene({}))).materials[0].dispersion).toBe(0);
    expect((await load(scene({ dispersion: 2 }))).materials[0].dispersion).toBe(
      2,
    );
    await expectRefusal(load(scene({ dispersion: -1 })), /Dispersion/);
  });
  it("loads required optical volumes and rejects invalid optical domains", async () => {
    const scene = (volume: Record<string, unknown>) =>
      corrupt(triangleDocument(), (c) => {
        c.extensionsUsed = c.extensionsRequired = ["KHR_materials_volume"];
        c.materials = [{ extensions: { KHR_materials_volume: volume } }];
      });
    expect((await load(scene({}))).materials[0]).toMatchObject({
      thickness: 0,
      thicknessTexture: null,
      attenuationDistance: Infinity,
      attenuationColor: [1, 1, 1],
    });
    for (const volume of [
      { thicknessFactor: -1 },
      { attenuationDistance: 0 },
      { attenuationColor: [1, 1, 1.5] },
    ])
      await expectRefusal(load(scene(volume)), /Invalid volume/);
  });
  it("reads required transmission, its default, and its allowed range", async () => {
    const scene = (ext: Record<string, unknown>) =>
      corrupt(triangleDocument(), (c) => {
        c.extensionsUsed = c.extensionsRequired = [
          "KHR_materials_transmission",
        ];
        c.materials = [{ extensions: { KHR_materials_transmission: ext } }];
      });
    expect((await load(scene({}))).materials[0].transmission).toBe(0);
    expect(
      (await load(scene({ transmissionFactor: 0.5 }))).materials[0]
        .transmission,
    ).toBe(0.5);
    await expectRefusal(
      load(scene({ transmissionFactor: 1.3 })),
      /Transmission must/,
    );
  });

  it("accepts required dielectric specular and checks its distinct factor domains", async () => {
    const scene = (spec: Record<string, unknown>) =>
      corrupt(triangleDocument(), (c) => {
        c["extensionsUsed"] = c["extensionsRequired"] = [
          "KHR_materials_specular",
        ];
        c["materials"] = [{ extensions: { KHR_materials_specular: spec } }];
      });
    expect((await load(scene({}))).materials[0]).toMatchObject({
      specularIntensity: 1,
      specularColor: [1, 1, 1],
    });
    expect(
      (
        await load(
          scene({ specularFactor: 0.5, specularColorFactor: [5, 0.2, 1] }),
        )
      ).materials[0],
    ).toMatchObject({ specularIntensity: 0.5, specularColor: [5, 0.2, 1] });
    for (const spec of [
      { specularFactor: 1.01 },
      { specularColorFactor: [-0.1, 0, 1] },
    ])
      await expectRefusal(load(scene(spec)), /Specular strength/);
  });
  it("reads scalar clearcoat factors and rejects missing texture references", async () => {
    const fixture = (coat: Record<string, unknown>) =>
      corrupt(triangleDocument(), (c) => {
        c["extensionsUsed"] = c["extensionsRequired"] = [
          "KHR_materials_clearcoat",
        ];
        c["materials"] = [{ extensions: { KHR_materials_clearcoat: coat } }];
      });
    const asset = await load(
      fixture({ clearcoatFactor: 0.7, clearcoatRoughnessFactor: 0.25 }),
    );
    expect(asset.materials[0]).toMatchObject({
      clearcoat: 0.7,
      clearcoatRoughness: 0.25,
    });
    expect(asset.ignored).toEqual([]);
    await expectRefusal(
      load(fixture({ clearcoatFactor: 1.1 })),
      /Clearcoat factors/,
    );
    await expectRefusal(
      load(fixture({ clearcoatNormalTexture: { index: 0 } })),
      /index|texture/i,
    );
  });
  it("rejects invalid optical material factors", async () => {
    for (const extensions of [
      { KHR_materials_ior: { ior: 0.5 } },
      { KHR_materials_emissive_strength: { emissiveStrength: -1 } },
    ]) {
      await expectRefusal(
        load(
          corrupt(triangleDocument(), (c) => {
            c["materials"] = [{ extensions }];
          }),
        ),
        /ior must|emissiveStrength must/,
      );
    }
  });

  it("records extensionsUsed as ignored", async () => {
    const asset = await load(
      corrupt(triangleDocument(), (c) => {
        c["extensionsUsed"] = ["EXT_unrecognized_for_test"];
      }),
    );
    expect(asset.ignored).toEqual([
      "extensionsUsed (EXT_unrecognized_for_test)",
    ]);
  });

  it("carries document extras through, detached (§78 user metadata)", async () => {
    const asset = await load(
      corrupt(triangleDocument(), (c) => {
        c["extras"] = { author: "rig-dept", revision: 3 };
      }),
    );
    expect(asset.extras).toEqual({ author: "rig-dept", revision: 3 });
  });

  it("refuses a non-positive maximumBytes at construction", () => {
    expect(() => createGltfLoader({ maximumBytes: 0 })).toThrowError(
      /maximumBytes/,
    );
  });
});

describe("buffers (§96)", () => {
  it("refuses a uriless buffer without a BIN chunk", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          c["buffers"] = [{ byteLength: 48 }];
        }),
      ),
      /no BIN chunk/,
    );
  });

  it("refuses a buffer whose declared byteLength exceeds the BIN chunk", async () => {
    const { bytes } = pack(TRI_POSITIONS, TRI_INDICES);
    const document = corrupt(triangleDocument(), (copy) => {
      copy["buffers"] = [{ byteLength: bytes.byteLength + 64 }];
    });
    await expectRefusal(loadGlb(glb(document, bytes)), /BIN chunk holds/);
  });

  it("refuses an invalid byteLength", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["buffers"] as { byteLength: unknown }[])[0].byteLength = -1;
        }),
      ),
      /byteLength: expected a positive integer/,
    );
  });

  it("refuses a declared byteLength over the subresource limit (§96)", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["buffers"] as { byteLength: unknown }[])[0].byteLength = 1 << 30;
        }),
        { maximumBytes: 1024 },
      ),
      /subresource limit/,
    );
  });

  it("refuses a non-base64 data: URI by name", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["buffers"] as { uri: string }[])[0].uri = "data:text/plain,abc";
        }),
      ),
      /only base64 data: URIs/,
    );
  });

  it("refuses a base64 payload with a bad length", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["buffers"] as { uri: string }[])[0].uri =
            "data:application/octet-stream;base64,abc";
        }),
      ),
      /multiple of 4/,
    );
  });

  it("refuses a base64 payload with an invalid character", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["buffers"] as { uri: string }[])[0].uri =
            "data:application/octet-stream;base64,ab!=";
        }),
      ),
      /invalid character/,
    );
  });

  it.each(["éaaa", "aéaa", "aaéa", "aaaé", "éa==", "aé==", "aaé=", "a=aa"])(
    "reports the first invalid byte in a full or padded base64 quartet (%s)",
    async (quartet) => {
      const payload = "AAAA" + quartet;
      const document = corrupt(triangleDocument(), (c) => {
        (c["buffers"] as { uri: string }[])[0].uri =
          "data:application/octet-stream;base64," + payload;
      });
      await expect(load(document)).rejects.toMatchObject({
        code: "ASSET_LOAD_FAILED",
        context: { index: payload.search(/[^a-zA-Z]/) },
      });
    },
  );

  it("refuses a base64 payload whose decoded size is over budget before allocating (§96)", async () => {
    // The declared byteLength (42) passes the 45-byte limit; the padded
    // payload decodes to 48 bytes and is refused before allocation.
    const { bytes } = pack(TRI_POSITIONS, TRI_INDICES);
    const padded = new Uint8Array(48);
    padded.set(bytes);
    const document = corrupt(triangleDocument(), (c) => {
      (c["buffers"] as { uri: string }[])[0].uri = dataUri(padded);
    });
    await expectRefusal(
      load(document, { maximumBytes: 45 }),
      /decodes to 48 bytes, over the 45-byte limit/,
    );
  });

  it("refuses a buffer whose bytes fall short of its declared byteLength", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["buffers"] as { byteLength: number }[])[0].byteLength += 64;
        }),
        { maximumBytes: 1 << 20 },
      ),
      /yielded/,
    );
  });

  it("refuses a non-string uri", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["buffers"] as { uri: unknown }[])[0].uri = 7;
        }),
      ),
      /uri: expected a string/,
    );
  });

  it("loads an external buffer through the injected FetchLike, resolved relative", async () => {
    const { bytes } = pack(TRI_POSITIONS, TRI_INDICES);
    const seen: string[] = [];
    const document = corrupt(triangleDocument(), (c) => {
      (c["buffers"] as { uri: string }[])[0].uri = "./bin/../data.bin";
    });
    const loader = createGltfLoader({
      fetch: (url) => {
        seen.push(url);
        return Promise.resolve(bytesResponse(bytes));
      },
    });
    const asset = await loader.load(
      jsonResponse(document),
      "/models/robot/model.gltf",
    );
    expect(seen).toEqual(["/models/robot/data.bin"]);
    expect([...asset.meshes[0].primitives[0].positions]).toEqual([
      ...TRI_POSITIONS,
    ]);
  });

  it("refuses absolute, protocol-relative and root-relative uris by default (§96, 2026-09-11)", async () => {
    const { bytes } = pack(TRI_POSITIONS, TRI_INDICES);
    const seen: string[] = [];
    for (const uri of [
      "/abs/data.bin",
      "https://cdn.example/data.bin",
      "//cdn.example/data.bin",
      "file:///etc/data.bin",
    ]) {
      const document = corrupt(triangleDocument(), (c) => {
        (c["buffers"] as { uri: string }[])[0].uri = uri;
      });
      await expect(
        createGltfLoader({
          fetch: (url) => {
            seen.push(url);
            return Promise.resolve(bytesResponse(bytes));
          },
        }).load(jsonResponse(document), "/models/model.gltf"),
      ).rejects.toThrow(/allowAbsoluteUris/);
    }
    expect(seen).toEqual([]);
  });

  it("passes absolute and scheme-carrying uris through unresolved when opted in", async () => {
    const { bytes } = pack(TRI_POSITIONS, TRI_INDICES);
    const seen: string[] = [];
    for (const uri of ["/abs/data.bin", "https://cdn.example/data.bin"]) {
      const document = corrupt(triangleDocument(), (c) => {
        (c["buffers"] as { uri: string }[])[0].uri = uri;
      });
      await createGltfLoader({
        allowAbsoluteUris: true,
        fetch: (url) => {
          seen.push(url);
          return Promise.resolve(bytesResponse(bytes));
        },
      }).load(jsonResponse(document), "/models/model.gltf");
    }
    expect(seen).toEqual(["/abs/data.bin", "https://cdn.example/data.bin"]);
  });

  it("fetches a root-relative buffer from the external model's own host when opted in", async () => {
    const { bytes } = pack(TRI_POSITIONS, TRI_INDICES);
    const document = corrupt(triangleDocument(), (c) => {
      (c["buffers"] as { uri: string }[])[0].uri =
        "/shared/mesh.bin?q=1#geometry";
    });
    const seen: string[] = [];
    const asset = await createGltfLoader({
      allowAbsoluteUris: true,
      fetch: (url) => {
        seen.push(url);
        return Promise.resolve(bytesResponse(bytes));
      },
    }).load(
      jsonResponse(document),
      "https://cdn.example:8043/models/robot.gltf?revision=2",
    );
    expect(seen).toEqual([
      "https://cdn.example:8043/shared/mesh.bin?q=1#geometry",
    ]);
    expect(asset.meshes[0].primitives[0].positions).toEqual(TRI_POSITIONS);
  });

  it("clamps .. above the base's root and keeps the resolution lexical", async () => {
    const { bytes } = pack(TRI_POSITIONS, TRI_INDICES);
    const seen: string[] = [];
    const document = corrupt(triangleDocument(), (c) => {
      (c["buffers"] as { uri: string }[])[0].uri = "../../up.bin";
    });
    await createGltfLoader({
      fetch: (url) => {
        seen.push(url);
        return Promise.resolve(bytesResponse(bytes));
      },
    }).load(jsonResponse(document), "m/model.gltf");
    expect(seen).toEqual(["../up.bin"]);
  });

  it("falls back to globalThis.fetch when no transport is injected", async () => {
    // WP-11.2 already decided this for `AssetManager`: a no-options constructor
    // resolves `globalThis.fetch`, so the common case works. The loader did not,
    // and the asymmetry was the single most likely first-use failure -- the
    // manager fetched the .gltf and then the loader could not fetch the .bin
    // beside it. Found by building a consumer app, 2026-09-07.
    const { bytes } = pack(TRI_POSITIONS, TRI_INDICES);
    const calls: string[] = [];
    vi.stubGlobal("fetch", (url: string) => {
      calls.push(url);
      return Promise.resolve(bytesResponse(bytes));
    });
    try {
      const asset = await load(
        corrupt(triangleDocument(), (c) => {
          (c["buffers"] as { uri: string }[])[0].uri = "data.bin";
        }),
      );
      expect(calls, "the global transport was not used").toHaveLength(1);
      expect(calls[0]).toMatch(/data\.bin$/);
      expect([...asset.meshes[0].primitives[0].positions]).toEqual([
        ...TRI_POSITIONS,
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("still refuses an external uri when the runtime has no fetch at all", async () => {
    // The refusal stays for the case it was written for: a runtime with no
    // global transport. Presence is still the capability -- what changed is
    // that the loader now looks for one before giving up.
    vi.stubGlobal("fetch", undefined);
    try {
      await expectRefusal(
        load(
          corrupt(triangleDocument(), (c) => {
            (c["buffers"] as { uri: string }[])[0].uri = "data.bin";
          }),
        ),
        /without a transport/,
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("refuses a non-ok subresource response with its status", async () => {
    const document = corrupt(triangleDocument(), (c) => {
      (c["buffers"] as { uri: string }[])[0].uri = "data.bin";
    });
    await expectRefusal(
      load(document, {
        fetch: () =>
          Promise.resolve({
            ...bytesResponse(new Uint8Array(4)),
            ok: false,
            status: 404,
          }),
      }),
      /HTTP 404/,
    );
  });

  it("wraps a subresource transport failure with the resolved uri", async () => {
    const document = corrupt(triangleDocument(), (c) => {
      (c["buffers"] as { uri: string }[])[0].uri = "data.bin";
    });
    await expectRefusal(
      load(document, {
        fetch: () => Promise.reject(new Error("boom")),
      }),
      /fetching "\/data.bin" failed/,
    );
  });

  it("refuses an over-budget external subresource (§96)", async () => {
    // Declared 42 bytes fits the 50-byte limit; the transport answers 64.
    const document = corrupt(triangleDocument(), (c) => {
      (c["buffers"] as { uri: string }[])[0].uri = "data.bin";
    });
    await expectRefusal(
      load(document, {
        maximumBytes: 50,
        fetch: () => Promise.resolve(bytesResponse(new Uint8Array(64))),
      }),
      /is 64 bytes, over the 50-byte subresource limit/,
    );
  });

  it("refuses a base64 payload with a non-ASCII character", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["buffers"] as { uri: string }[])[0].uri =
            "data:application/octet-stream;base64,aé==";
        }),
      ),
      /invalid character/,
    );
  });

  it("resolves a relative uri against a base with no directory", async () => {
    const { bytes } = pack(TRI_POSITIONS, TRI_INDICES);
    const seen: string[] = [];
    const document = corrupt(triangleDocument(), (c) => {
      (c["buffers"] as { uri: string }[])[0].uri = "data.bin";
    });
    await createGltfLoader({
      fetch: (url) => {
        seen.push(url);
        return Promise.resolve(bytesResponse(bytes));
      },
    }).load(jsonResponse(document), "model.gltf");
    expect(seen).toEqual(["data.bin"]);
  });
});

describe("buffer views and accessors (§96 bounds checking)", () => {
  it("refuses a view spanning past its buffer", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["bufferViews"] as { byteLength: number }[])[0].byteLength = 4096;
        }),
      ),
      /spans bytes/,
    );
  });

  it("refuses a bad view byteStride", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["bufferViews"] as { byteStride?: number }[])[0].byteStride = 3;
        }),
      ),
      /multiple of 4 between 4 and 252/,
    );
  });

  it("refuses a view with an invalid byteLength", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["bufferViews"] as { byteLength: unknown }[])[0].byteLength = 0;
        }),
      ),
      /byteLength: expected a positive integer/,
    );
  });

  it("refuses a view naming a missing buffer", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["bufferViews"] as { buffer: number }[])[0].buffer = 5;
        }),
      ),
      /out of range/,
    );
  });

  it("refuses a sparse accessor without a patch count", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["accessors"] as Record<string, unknown>[])[0]["sparse"] = {};
        }),
      ),
      /sparse.count/,
    );
  });

  it("materializes bounded implicit-zero accessors and rejects a byte offset without storage", async () => {
    const doc = corrupt(triangleDocument(), (c) => {
      const accessors = c.accessors as Record<string, unknown>[];
      delete accessors[0].bufferView;
      delete accessors[1].bufferView;
    });
    const asset = await load(doc, { maximumSparseBytes: 42 });
    expect(asset.meshes[0].primitives[0].positions).toEqual(
      new Float32Array(9),
    );
    expect(asset.meshes[0].primitives[0].indices).toEqual(new Uint16Array(3));
    await expectRefusal(
      load(doc, { maximumSparseBytes: 41 }),
      /maximumSparseBytes/,
    );
    (doc.accessors as Record<string, unknown>[])[0].byteOffset = 0;
    await expectRefusal(load(doc), /byteOffset/);
  });

  it("refuses an unknown componentType", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["accessors"] as { componentType: number }[])[0].componentType =
            5124;
        }),
      ),
      /unknown component type 5124/,
    );
  });

  it("refuses an unknown accessor type", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["accessors"] as { type: string }[])[0].type = "VEC5";
        }),
      ),
      /unknown accessor type VEC5/,
    );
  });

  it("refuses a non-positive count", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["accessors"] as { count: number }[])[0].count = 0;
        }),
      ),
      /count: expected a positive integer/,
    );
  });

  it("refuses a negative byteOffset", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["accessors"] as { byteOffset?: number }[])[0].byteOffset = -4;
        }),
      ),
      /byteOffset: expected a non-negative integer/,
    );
  });

  it("refuses an accessor read past its view (§96)", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["accessors"] as { count: number }[])[0].count = 4;
        }),
      ),
      /reads .* bytes from a .*-byte buffer view/,
    );
  });

  it("refuses a byteStride smaller than one element", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["bufferViews"] as { byteStride?: number }[])[0].byteStride = 4;
        }),
      ),
      /smaller than one/,
    );
  });

  it("reads interleaved vertex data through an explicit byteStride", async () => {
    // (position vec3 | uv vec2) interleaved, 20-byte stride, 3 vertices.
    const interleaved = new Float32Array([
      0, 0, 0, 0.25, 1, 1, 0, 0, 0.5, 1, 0, 1, 0, 0.75, 0,
    ]);
    const document = corrupt(triangleDocument(), (c) => {
      c["buffers"] = [
        {
          byteLength: interleaved.byteLength,
          uri: dataUri(new Uint8Array(interleaved.buffer)),
        },
      ];
      c["bufferViews"] = [
        { buffer: 0, byteLength: interleaved.byteLength, byteStride: 20 },
      ];
      c["accessors"] = [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
        {
          bufferView: 0,
          byteOffset: 12,
          componentType: 5126,
          count: 3,
          type: "VEC2",
        },
      ];
      c["meshes"] = [
        { primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 } }] },
      ];
    });
    const asset = await load(document);
    const primitive = asset.meshes[0].primitives[0];
    expect([...primitive.positions]).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    // v is flipped to §7a's bottom-up convention at parse.
    expect([...(primitive.uvs ?? [])]).toEqual([0.25, 0, 0.5, 0, 0.75, 1]);
  });

  it("refuses a non-finite float in vertex data (§85, §96)", async () => {
    const positions = new Float32Array([0, 0, 0, 1, Number.NaN, 0, 0, 1, 0]);
    const document = corrupt(triangleDocument(), (c) => {
      const { bytes, offsets } = pack(positions, TRI_INDICES);
      c["buffers"] = [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }];
      (c["bufferViews"] as { byteOffset: number }[])[1].byteOffset = offsets[1];
    });
    await expectRefusal(load(document), /non-finite float/);
  });
});

describe("mesh primitives", () => {
  it("decodes every attribute the geometry layer has", async () => {
    const positions = TRI_POSITIONS;
    const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
    const uvs = new Float32Array([0, 0, 1, 0, 0, 1]);
    const colors = new Float32Array([1, 0, 0, 1, 0, 1, 0, 0.5, 0, 0, 1, 0.25]);
    const joints = new Uint16Array([0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
    const weights = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 0.5, 0.5, 0, 0]);
    const { bytes, offsets } = pack(
      positions,
      normals,
      uvs,
      colors,
      joints,
      weights,
      TRI_INDICES,
    );
    const views = [
      positions,
      normals,
      uvs,
      colors,
      joints,
      weights,
      TRI_INDICES,
    ];
    const document = corrupt(triangleDocument(), (c) => {
      c["buffers"] = [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }];
      c["bufferViews"] = views.map((part, i) => ({
        buffer: 0,
        byteOffset: offsets[i],
        byteLength: part.byteLength,
      }));
      c["accessors"] = [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
        { bufferView: 1, componentType: 5126, count: 3, type: "VEC3" },
        { bufferView: 2, componentType: 5126, count: 3, type: "VEC2" },
        { bufferView: 3, componentType: 5126, count: 3, type: "VEC4" },
        { bufferView: 4, componentType: 5123, count: 3, type: "VEC4" },
        { bufferView: 5, componentType: 5126, count: 3, type: "VEC4" },
        { bufferView: 6, componentType: 5123, count: 3, type: "SCALAR" },
      ];
      c["meshes"] = [
        {
          name: "tri",
          extras: { lod: 0 },
          primitives: [
            {
              attributes: {
                POSITION: 0,
                NORMAL: 1,
                TEXCOORD_0: 2,
                COLOR_0: 3,
                JOINTS_0: 4,
                WEIGHTS_0: 5,
              },
              indices: 6,
            },
          ],
        },
      ];
      // No skin: primitives may carry influences a node never uses.
      c["nodes"] = [{ mesh: 0 }];
    });
    const asset = await load(document);
    const primitive = asset.meshes[0].primitives[0];
    expect([...(primitive.normals ?? [])]).toEqual([...normals]);
    expect([...(primitive.uvs ?? [])]).toEqual([0, 1, 1, 1, 0, 0]);
    expect([...(primitive.colors ?? [])]).toEqual([...colors]);
    expect([...(primitive.joints ?? [])]).toEqual([...joints]);
    expect([...(primitive.weights ?? [])]).toEqual([...weights]);
    expect(asset.meshes[0].name).toBe("tri");
    expect(asset.meshes[0].extras).toEqual({ lod: 0 });
  });

  it("widens u8 joints and indices, keeps u32 indices wide", async () => {
    const joints8 = new Uint8Array([0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
    const weights = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
    const indices8 = new Uint8Array([0, 1, 2]);
    const indices32 = new Uint32Array([0, 1, 2]);
    const { bytes, offsets } = pack(
      TRI_POSITIONS,
      joints8,
      weights,
      indices8,
      indices32,
    );
    const parts = [TRI_POSITIONS, joints8, weights, indices8, indices32];
    const document = corrupt(triangleDocument(), (c) => {
      c["buffers"] = [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }];
      c["bufferViews"] = parts.map((part, i) => ({
        buffer: 0,
        byteOffset: offsets[i],
        byteLength: part.byteLength,
      }));
      c["accessors"] = [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
        { bufferView: 1, componentType: 5121, count: 3, type: "VEC4" },
        { bufferView: 2, componentType: 5126, count: 3, type: "VEC4" },
        { bufferView: 3, componentType: 5121, count: 3, type: "SCALAR" },
        { bufferView: 4, componentType: 5125, count: 3, type: "SCALAR" },
      ];
      c["meshes"] = [
        {
          primitives: [
            {
              attributes: { POSITION: 0, JOINTS_0: 1, WEIGHTS_0: 2 },
              indices: 3,
            },
            {
              attributes: { POSITION: 0 },
              indices: 4,
            },
          ],
        },
      ];
    });
    const asset = await load(document);
    const [first, second] = asset.meshes[0].primitives;
    expect(first.joints).toBeInstanceOf(Uint16Array);
    expect(first.indices).toBeInstanceOf(Uint16Array);
    expect(second.indices).toBeInstanceOf(Uint32Array);
  });

  it("converts normalized unsigned attributes to floats", async () => {
    const uvs = new Uint16Array([0, 0, 65535, 0, 0, 65535]);
    const colors = new Uint8Array([255, 0, 0, 51, 102, 0]);
    const { bytes, offsets } = pack(TRI_POSITIONS, uvs, colors, TRI_INDICES);
    const document = corrupt(triangleDocument(), (c) => {
      c["buffers"] = [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }];
      c["bufferViews"] = [
        {
          buffer: 0,
          byteOffset: offsets[0],
          byteLength: TRI_POSITIONS.byteLength,
        },
        { buffer: 0, byteOffset: offsets[1], byteLength: uvs.byteLength },
        { buffer: 0, byteOffset: offsets[2], byteLength: colors.byteLength },
        {
          buffer: 0,
          byteOffset: offsets[3],
          byteLength: TRI_INDICES.byteLength,
        },
      ];
      c["accessors"] = [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
        {
          bufferView: 1,
          componentType: 5123,
          normalized: true,
          count: 3,
          type: "VEC2",
        },
        // Structurally valid but unused by the primitive below.
        {
          bufferView: 2,
          componentType: 5121,
          normalized: true,
          count: 3,
          type: "VEC2",
        },
        { bufferView: 3, componentType: 5123, count: 3, type: "SCALAR" },
      ];
      c["meshes"] = [
        {
          primitives: [
            { attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 3 },
          ],
        },
      ];
    });
    const asset = await load(document);
    const primitive = asset.meshes[0].primitives[0];
    // Normalized 65535 → 1, then v flips: (0,0)→(0,1), (1,0)→(1,1), (0,1)→(0,0).
    expect([...(primitive.uvs ?? [])]).toEqual([0, 1, 1, 1, 0, 0]);
  });

  it("expands VEC3 colors to RGBA with alpha 1, converting normalized bytes", async () => {
    const colors = new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255]);
    const { bytes, offsets } = pack(TRI_POSITIONS, colors, TRI_INDICES);
    const document = corrupt(triangleDocument(), (c) => {
      c["buffers"] = [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }];
      c["bufferViews"] = [
        {
          buffer: 0,
          byteOffset: offsets[0],
          byteLength: TRI_POSITIONS.byteLength,
        },
        { buffer: 0, byteOffset: offsets[1], byteLength: colors.byteLength },
        {
          buffer: 0,
          byteOffset: offsets[2],
          byteLength: TRI_INDICES.byteLength,
        },
      ];
      c["accessors"] = [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
        {
          bufferView: 1,
          componentType: 5121,
          normalized: true,
          count: 3,
          type: "VEC3",
        },
        { bufferView: 2, componentType: 5123, count: 3, type: "SCALAR" },
      ];
      c["meshes"] = [
        {
          primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 }, indices: 2 }],
        },
      ];
    });
    const asset = await load(document);
    expect([...(asset.meshes[0].primitives[0].colors ?? [])]).toEqual([
      1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1,
    ]);
  });

  it("refuses an unnormalized integer attribute where floats are required", async () => {
    const document = corrupt(triangleDocument(), (c) => {
      (c["accessors"] as { componentType: number }[])[0].componentType = 5123;
    });
    await expectRefusal(load(document), /this use accepts FLOAT/);
  });

  it("parses a lines primitive", async () => {
    const positions = new Float32Array([0, 0, 0, 1, 0, 0]);
    const { bytes } = pack(positions);
    const document = corrupt(triangleDocument(), (c) => {
      c["buffers"] = [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }];
      c["bufferViews"] = [{ buffer: 0, byteLength: positions.byteLength }];
      c["accessors"] = [
        { bufferView: 0, componentType: 5126, count: 2, type: "VEC3" },
      ];
      c["meshes"] = [
        { primitives: [{ attributes: { POSITION: 0 }, mode: 1 }] },
      ];
    });
    const asset = await load(document);
    expect(asset.meshes[0].primitives[0].mode).toBe("lines");
  });

  it("loads indexed POINTS without changing their draw order", async () => {
    const fixture = corrupt(triangleDocument(), (c) => {
      const meshes = c["meshes"] as { primitives: { mode?: number }[] }[];
      meshes[0].primitives[0].mode = 0;
    });
    const asset = await load(fixture);
    const primitive = asset.meshes[0].primitives[0];
    expect(primitive.mode).toBe("points");
    expect(Array.from(primitive.indices ?? [])).toEqual(
      Array.from(TRI_INDICES),
    );
  });

  it("assembles indexed and sequential loops, strips and fans, preserving winding", async () => {
    for (const [mode, expected] of [
      [2, [3, 1, 1, 2, 2, 0, 0, 3]],
      [3, [3, 1, 1, 2, 2, 0]],
      [5, [3, 1, 2, 2, 1, 0]],
      [6, [3, 1, 2, 3, 2, 0]],
    ] as const) {
      for (const indexed of [true, false]) {
        const vertices = new Float32Array(12);
        const order = new Uint16Array([3, 1, 2, 0]);
        const { bytes } = pack(vertices, order);
        const document = corrupt(triangleDocument(), (c) => {
          c["buffers"] = [
            { byteLength: bytes.byteLength, uri: dataUri(bytes) },
          ];
          c["bufferViews"] = [
            { buffer: 0, byteLength: 48 },
            { buffer: 0, byteOffset: 48, byteLength: 8 },
          ];
          c["accessors"] = [
            { bufferView: 0, componentType: 5126, count: 4, type: "VEC3" },
            { bufferView: 1, componentType: 5123, count: 4, type: "SCALAR" },
          ];
          c["meshes"] = [
            {
              primitives: [
                {
                  attributes: { POSITION: 0 },
                  ...(indexed ? { indices: 1 } : {}),
                  mode,
                },
              ],
            },
          ];
        });
        const asset = await load(document);
        const result = asset.meshes[0].primitives[0];
        expect(result.mode).toBe(mode < 4 ? "lines" : "triangles");
        if (mode === 2 || mode === 3) {
          expect(result.authoredLine?.mode).toBe(mode);
          expect(result.authoredLine?.indices).toEqual(
            indexed ? order : undefined,
          );
        } else expect(result.authoredLine).toBeUndefined();
        expect(Array.from(result.indices!)).toEqual(
          indexed ? expected : expected.map((v) => order.indexOf(v)),
        );
        expect(result.positions).toHaveLength(12);
        asset.dispose();
      }
    }
  });

  it("bounds cumulative strip expansion before allocating a new index stream", async () => {
    const document = corrupt(triangleDocument(), (c) => {
      const mesh = (
        c["meshes"] as { primitives: Record<string, unknown>[] }[]
      )[0];
      const primitive = { ...mesh.primitives[0], mode: 2 };
      mesh.primitives = Array.from({ length: 100 }, () => primitive);
    });
    await expectRefusal(
      load(document, { maximumBytes: 512 }),
      /assembly byte budget/,
    );
  });

  it("refuses an unsupported primitive mode by name", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          const meshes = c["meshes"] as {
            primitives: { mode?: number }[];
          }[];
          meshes[0].primitives[0].mode = 7;
        }),
      ),
      /primitive mode 7 is refused/,
    );
  });

  it("refuses a primitive without POSITION", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          const meshes = c["meshes"] as {
            primitives: { attributes: Record<string, number> }[];
          }[];
          meshes[0].primitives[0].attributes = {};
        }),
      ),
      /POSITION is required/,
    );
  });

  it("refuses an attribute whose count differs from POSITION's", async () => {
    const normals = new Float32Array([0, 0, 1, 0, 0, 1]);
    const { bytes, offsets } = pack(TRI_POSITIONS, normals, TRI_INDICES);
    const document = corrupt(triangleDocument(), (c) => {
      c["buffers"] = [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }];
      c["bufferViews"] = [
        {
          buffer: 0,
          byteOffset: offsets[0],
          byteLength: TRI_POSITIONS.byteLength,
        },
        { buffer: 0, byteOffset: offsets[1], byteLength: normals.byteLength },
        {
          buffer: 0,
          byteOffset: offsets[2],
          byteLength: TRI_INDICES.byteLength,
        },
      ];
      c["accessors"] = [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
        { bufferView: 1, componentType: 5126, count: 2, type: "VEC3" },
        { bufferView: 2, componentType: 5123, count: 3, type: "SCALAR" },
      ];
      c["meshes"] = [
        {
          primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2 }],
        },
      ];
    });
    await expectRefusal(load(document), /POSITION has 3/);
  });

  it("refuses JOINTS_0 without WEIGHTS_0 (§54)", async () => {
    const joints = new Uint16Array(12);
    const { bytes, offsets } = pack(TRI_POSITIONS, joints, TRI_INDICES);
    const document = corrupt(triangleDocument(), (c) => {
      c["buffers"] = [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }];
      c["bufferViews"] = [
        {
          buffer: 0,
          byteOffset: offsets[0],
          byteLength: TRI_POSITIONS.byteLength,
        },
        { buffer: 0, byteOffset: offsets[1], byteLength: joints.byteLength },
        {
          buffer: 0,
          byteOffset: offsets[2],
          byteLength: TRI_INDICES.byteLength,
        },
      ];
      c["accessors"] = [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
        { bufferView: 1, componentType: 5123, count: 3, type: "VEC4" },
        { bufferView: 2, componentType: 5123, count: 3, type: "SCALAR" },
      ];
      c["meshes"] = [
        {
          primitives: [
            { attributes: { POSITION: 0, JOINTS_0: 1 }, indices: 2 },
          ],
        },
      ];
    });
    await expectRefusal(load(document), /come as a pair/);
  });

  it("refuses a joints accessor with the wrong shape", async () => {
    const document = corrupt(skinnedDocument(), (c) => {
      (c["accessors"] as { type: string }[])[1].type = "VEC3";
    });
    await expectRefusal(load(document), /joints accessor must be VEC4/);
  });

  it("refuses a joints accessor with a float component type", async () => {
    const document = corrupt(skinnedDocument(), (c) => {
      (c["accessors"] as { componentType: number }[])[1].componentType = 5126;
    });
    await expectRefusal(load(document), /UNSIGNED_BYTE or UNSIGNED_SHORT/);
  });

  it("refuses an out-of-range index (§85, §96)", async () => {
    const badIndices = new Uint16Array([0, 1, 9]);
    const { bytes, offsets } = pack(TRI_POSITIONS, badIndices);
    const document = corrupt(triangleDocument(), (c) => {
      c["buffers"] = [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }];
      (c["bufferViews"] as { byteOffset: number }[])[1].byteOffset = offsets[1];
    });
    await expectRefusal(load(document), /refers to vertex 9/);
  });

  it("refuses an indices accessor that is not SCALAR", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["accessors"] as { type: string }[])[1].type = "VEC2";
        }),
      ),
      /indices accessor must be SCALAR/,
    );
  });

  it("refuses a signed index component type", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["accessors"] as { componentType: number }[])[1].componentType =
            5122;
        }),
      ),
      /UNSIGNED_BYTE, UNSIGNED_SHORT, or UNSIGNED_INT/,
    );
  });

  it("refuses an index view carrying byteStride", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["bufferViews"] as { byteStride?: number }[])[1].byteStride = 4;
        }),
      ),
      /must not declare byteStride/,
    );
  });

  it("refuses a draw count that is not whole primitives", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["accessors"] as { count: number }[])[1].count = 2;
        }),
      ),
      /multiple of 3/,
    );
  });

  it("accepts one morph target as absolute positions1", async () => {
    const deltas = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]);
    const { bytes, offsets } = pack(TRI_POSITIONS, TRI_INDICES, deltas);
    const asset = await load({
      asset: { version: "2.0" },
      buffers: [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }],
      bufferViews: [
        { buffer: 0, byteOffset: offsets[0], byteLength: 36 },
        { buffer: 0, byteOffset: offsets[1], byteLength: 6 },
        { buffer: 0, byteOffset: offsets[2], byteLength: 36 },
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
        { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" },
        { bufferView: 2, componentType: 5126, count: 3, type: "VEC3" },
      ],
      meshes: [
        {
          weights: [0.5],
          primitives: [
            {
              attributes: { POSITION: 0 },
              indices: 1,
              targets: [{ POSITION: 2 }],
            },
          ],
        },
      ],
      nodes: [{ mesh: 0, weights: [0.25] }],
      scenes: [{ nodes: [0] }],
      scene: 0,
    });
    expect(Array.from(asset.meshes[0].primitives[0].positions1 ?? [])).toEqual([
      0, 1, 0, 1, 1, 0, 0, 2, 0,
    ]);
    expect(Array.from(asset.meshes[0].morphWeights ?? [])).toEqual([0.5]);
    expect(Array.from(asset.nodes[0].morphWeights ?? [])).toEqual([0.25]);
  });

  it("adds morph normals onto the base normal and ignores unknown target keys", async () => {
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
    const positionDelta = new Float32Array(9);
    const normalDelta = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]);
    const { bytes, offsets } = pack(
      positions,
      TRI_INDICES,
      positionDelta,
      normals,
      normalDelta,
    );
    const asset = await load({
      asset: { version: "2.0" },
      buffers: [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }],
      bufferViews: [
        { buffer: 0, byteOffset: offsets[0], byteLength: 36 },
        { buffer: 0, byteOffset: offsets[1], byteLength: 6 },
        { buffer: 0, byteOffset: offsets[2], byteLength: 36 },
        { buffer: 0, byteOffset: offsets[3], byteLength: 36 },
        { buffer: 0, byteOffset: offsets[4], byteLength: 36 },
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
        { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" },
        { bufferView: 2, componentType: 5126, count: 3, type: "VEC3" },
        { bufferView: 3, componentType: 5126, count: 3, type: "VEC3" },
        { bufferView: 4, componentType: 5126, count: 3, type: "VEC3" },
      ],
      meshes: [
        {
          primitives: [
            {
              attributes: { POSITION: 0, NORMAL: 3 },
              indices: 1,
              targets: [{ POSITION: 2, NORMAL: 4, COLOR: 0 }],
            },
          ],
        },
      ],
      nodes: [{ mesh: 0 }],
      scenes: [{ nodes: [0] }],
      scene: 0,
    });
    expect(Array.from(asset.meshes[0].primitives[0].normals1 ?? [])).toEqual([
      0, 1, 1, 0, 1, 1, 0, 1, 1,
    ]);
    expect(asset.ignored).toContain("meshes[0].primitives[0].targets[0].COLOR");
  });

  it("refuses a morph NORMAL when the primitive has no base normal", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          const meshes = c["meshes"] as {
            primitives: { targets?: Record<string, number>[] }[];
          }[];
          meshes[0].primitives[0].targets = [{ NORMAL: 0 }];
        }),
      ),
      /morph NORMAL requires attributes.NORMAL/,
    );
  });

  it("rejects a partial morph stream before expanding its vertex deltas", async () => {
    const document = triangleDocument();
    const accessors = document["accessors"] as {
      bufferView: number;
      componentType: number;
      count: number;
      type: string;
    }[];
    accessors.push({
      bufferView: 0,
      componentType: 5126,
      count: 2,
      type: "VEC3",
    });
    const meshes = document["meshes"] as {
      primitives: { targets?: { POSITION: number }[] }[];
    }[];
    meshes[0].primitives[0].targets = [{ POSITION: 2 }];
    await expectRefusal(load(document), /has 2 elements; POSITION has 3/);
  });

  it("refuses a fifth morph target and a target TANGENT", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          const meshes = c["meshes"] as {
            primitives: { targets?: unknown }[];
          }[];
          meshes[0].primitives[0].targets = [{}, {}, {}, {}, {}];
        }),
      ),
      /primitive\.targets must have length 1\.\.4/,
    );
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          const meshes = c["meshes"] as {
            primitives: { targets?: Record<string, number>[] }[];
          }[];
          meshes[0].primitives[0].targets = [{ TANGENT: 0 }];
        }),
      ),
      /morph TANGENT requires attributes.TANGENT/,
    );
  });

  it("refuses mesh-level morph weights outside length 1..4", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["meshes"] as Record<string, unknown>[])[0]["weights"] = [
            0.5, 0.5, 0.5, 0.5, 0.5,
          ];
        }),
      ),
      /meshes\.weights must have length 1\.\.4/,
    );
  });

  it("refuses non-finite and over-long node morph weights", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          c["nodes"] = [{ mesh: 0, weights: [0, "x"] }];
        }),
      ),
      /weights\[1\] must be a finite number|must be a finite number/,
    );
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          c["nodes"] = [{ mesh: 0, weights: [] }];
        }),
      ),
      /nodes\.weights must have length 1\.\.4/,
    );
  });

  it("converts four morph targets to absolute streams and keeps up to four weights", async () => {
    const deltas = [1, 2, 3, 4].map((k) => new Float32Array(9).fill(k));
    const normalDeltas = new Float32Array(9).fill(0.5);
    const { bytes, offsets } = pack(
      TRI_POSITIONS,
      TRI_INDICES,
      ...deltas,
      normalDeltas,
    );
    const views = [
      { buffer: 0, byteOffset: offsets[0], byteLength: 36 },
      { buffer: 0, byteOffset: offsets[1], byteLength: 6 },
      ...[2, 3, 4, 5, 6].map((i) => ({
        buffer: 0,
        byteOffset: offsets[i],
        byteLength: 36,
      })),
    ];
    const accessors = [
      { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
      { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" },
      ...[2, 3, 4, 5, 6].map((i) => ({
        bufferView: i,
        componentType: 5126,
        count: 3,
        type: "VEC3",
      })),
    ];
    const asset = await load({
      asset: { version: "2.0" },
      buffers: [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }],
      bufferViews: views,
      accessors,
      meshes: [
        {
          weights: [0.1, 0.2, 0.3, 0.4],
          primitives: [
            {
              attributes: { POSITION: 0, NORMAL: 0 },
              indices: 1,
              targets: [
                { POSITION: 2 },
                { POSITION: 3, NORMAL: 6 },
                { NORMAL: 6 },
                { POSITION: 5 },
              ],
            },
          ],
        },
      ],
      nodes: [{ mesh: 0, weights: [1, 0.5, 0.25] }],
      scenes: [{ nodes: [0] }],
      scene: 0,
    });
    const primitive = asset.meshes[0].primitives[0];
    const base = Array.from(TRI_POSITIONS);
    expect(Array.from(primitive.positions1 ?? [])).toEqual(
      base.map((v) => v + 1),
    );
    expect(primitive.normals1).toBeUndefined();
    const extra = primitive.extraMorphTargets ?? [];
    expect(extra).toHaveLength(3);
    expect(Array.from(extra[0].positions)).toEqual(base.map((v) => v + 2));
    expect(Array.from(extra[0].normals ?? [])).toEqual(
      base.map((v) => v + 0.5),
    );
    // A target without POSITION morphs from the base pose.
    expect(Array.from(extra[1].positions)).toEqual(base);
    expect(extra[1].normals).toBeDefined();
    expect(Array.from(extra[2].positions)).toEqual(base.map((v) => v + 4));
    expect(extra[2].normals).toBeUndefined();
    expect(Array.from(asset.meshes[0].morphWeights ?? [])).toEqual([
      expect.closeTo(0.1),
      expect.closeTo(0.2),
      expect.closeTo(0.3),
      expect.closeTo(0.4),
    ]);
    expect(Array.from(asset.nodes[0].morphWeights ?? [])).toEqual([
      1, 0.5, 0.25,
    ]);
  });

  it("refuses a mesh with no primitives", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["meshes"] as { primitives: unknown[] }[])[0].primitives = [];
        }),
      ),
      /at least one primitive/,
    );
  });

  it("records unrecognized attributes as ignored", async () => {
    const asset = await load(
      corrupt(triangleDocument(), (c) => {
        const meshes = c["meshes"] as {
          primitives: { attributes: Record<string, number> }[];
        }[];
        meshes[0].primitives[0].attributes["UNKNOWN"] = 0;
      }),
    );
    expect(asset.ignored).toEqual([
      "meshes[0].primitives[0].attributes.UNKNOWN",
    ]);
  });

  it("refuses a primitive naming a missing material", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          const meshes = c["meshes"] as {
            primitives: { material?: number }[];
          }[];
          meshes[0].primitives[0].material = 0;
        }),
      ),
      /material: index 0 is out of range/,
    );
  });
});

describe("materials (§59 tier)", () => {
  it("applies glTF's own defaults when pbrMetallicRoughness is absent", async () => {
    const asset = await load(
      corrupt(triangleDocument(), (c) => {
        c["materials"] = [{}];
      }),
    );
    const material = asset.materials[0];
    expect(material.baseColor).toEqual([1, 1, 1, 1]);
    expect(material.metalness).toBe(1);
    expect(material.roughness).toBe(1);
    expect(material.emissive).toEqual([0, 0, 0]);
    expect(material.transparent).toBe(false);
    expect(material.doubleSided).toBe(false);
    expect(material.baseColorTexture).toBeNull();
    expect(material.metallicRoughnessTexture).toBeNull();
    expect(material.emissiveTexture).toBeNull();
  });

  it("carries factors, alpha mode, double-sidedness, and extras", async () => {
    const asset = await load(
      corrupt(triangleDocument(), (c) => {
        c["materials"] = [
          {
            name: "shell",
            extras: { paint: "candy" },
            doubleSided: true,
            alphaMode: "BLEND",
            emissiveFactor: [0.1, 0.2, 0.3],
            pbrMetallicRoughness: {
              baseColorFactor: [1, 0.5, 0.25, 0.5],
              metallicFactor: 0.75,
              roughnessFactor: 0.25,
            },
          },
        ];
      }),
    );
    const material = asset.materials[0];
    expect(material.name).toBe("shell");
    expect(material.baseColor).toEqual([1, 0.5, 0.25, 0.5]);
    expect(material.metalness).toBe(0.75);
    expect(material.roughness).toBe(0.25);
    expect(material.emissive).toEqual([0.1, 0.2, 0.3]);
    expect(material.transparent).toBe(true);
    expect(material.doubleSided).toBe(true);
    expect(material.extras).toEqual({ paint: "candy" });
  });

  it("retains MASK thresholds, applies the glTF default and preserves opaque sorting", async () => {
    const asset = await load(
      corrupt(triangleDocument(), (c) => {
        c["materials"] = [
          { alphaMode: "MASK" },
          { alphaMode: "MASK", alphaCutoff: 0 },
          { alphaMode: "MASK", alphaCutoff: 1.5 },
          { alphaMode: "BLEND", alphaCutoff: 0.25 },
          {},
        ];
      }),
    );
    expect(asset.materials.map((m) => m.alphaCutoff)).toEqual([
      0.5,
      0,
      1.5,
      undefined,
      undefined,
    ]);
    expect(asset.materials.map((m) => m.transparent)).toEqual([
      false,
      false,
      false,
      true,
      false,
    ]);
  });

  it("rejects a negative glTF alpha cutoff", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          c["materials"] = [{ alphaMode: "MASK", alphaCutoff: -0.1 }];
        }),
      ),
      /alphaCutoff/,
    );
  });

  it("refuses an unknown alphaMode", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          c["materials"] = [{ alphaMode: "HAZY" }];
        }),
      ),
      /alphaMode HAZY/,
    );
  });

  it("refuses a wrong-length baseColorFactor", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          c["materials"] = [
            { pbrMetallicRoughness: { baseColorFactor: [1, 1, 1] } },
          ];
        }),
      ),
      /expected 4 numbers/,
    );
  });

  it("refuses a non-finite factor (§85)", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          c["materials"] = [{ pbrMetallicRoughness: { metallicFactor: null } }];
        }),
      ),
      /expected a finite number/,
    );
  });

  it("keeps the raw transform on each textureInfo and honors its texCoord override", async () => {
    const document = corrupt(texturedDocument(), (c) => {
      c["extensionsRequired"] = ["KHR_texture_transform"];
      c["materials"] = [
        {
          pbrMetallicRoughness: {
            baseColorTexture: {
              index: 0,
              texCoord: 1,
              extensions: {
                KHR_texture_transform: {
                  texCoord: 0,
                  offset: [0.2, 0.4],
                  scale: [2, 3],
                  rotation: 0.3,
                },
              },
            },
          },
          emissiveTexture: {
            index: 0,
            extensions: { KHR_texture_transform: {} },
          },
        },
      ];
    });
    const asset = await load(document, { decodeTexture: fakeDecode });
    expect(asset.materials[0].textureTransforms).toEqual({
      baseColorTexture: { offset: [0.2, 0.4], scale: [2, 3], rotation: 0.3 },
      emissiveTexture: { offset: [0, 0], scale: [1, 1], rotation: 0 },
    });
  });

  it.each([
    [{ scale: [1] }, /expected 2 numbers/],
    [{ texCoord: -1 }, /nonnegative integer/],
    [{ offset: [0, "bad"] }, /finite number/],
    [{ rotation: "bad" }, /finite number/],
  ] as const)(
    "refuses malformed or unsupported texture transforms",
    async (extension, reason) => {
      await expectRefusal(
        load(
          corrupt(texturedDocument(), (c) => {
            c["materials"] = [
              {
                normalTexture: {
                  index: 0,
                  extensions: { KHR_texture_transform: extension },
                },
              },
            ];
          }),
        ),
        reason,
      );
    },
  );

  it("refuses a missing selected UV stream by name", async () => {
    await expectRefusal(
      load(
        corrupt(texturedDocument(), (c) => {
          const materials = c["materials"] as {
            pbrMetallicRoughness: { baseColorTexture: { texCoord?: number } };
          }[];
          materials[0].pbrMetallicRoughness.baseColorTexture.texCoord = 1;
        }),
        { decodeTexture: fakeDecode },
      ),
      /TEXCOORD_1 is missing/,
    );
  });

  it("selects the effective UV stream independently for primitives sharing source positions", async () => {
    const document = texturedDocument();
    const raw = Float32Array.of(0.125, 0.25, 0.5, 0.625, 0.75, 0.875);
    const buffers = document.buffers as Record<string, unknown>[];
    buffers.push({
      byteLength: raw.byteLength,
      uri: dataUri(new Uint8Array(raw.buffer)),
    });
    buffers.push({ byteLength: 24, uri: dataUri(new Uint8Array(24)) });
    (document.bufferViews as unknown[]).push(
      {
        buffer: 1,
        byteOffset: 0,
        byteLength: raw.byteLength,
      },
      { buffer: 2, byteLength: 24 },
    );
    (document.accessors as unknown[]).push(
      { bufferView: 2, componentType: 5126, count: 3, type: "VEC2" },
      { bufferView: 3, componentType: 5126, count: 3, type: "VEC2" },
    );
    document.materials = [
      {
        normalTexture: {
          index: 0,
          texCoord: 0,
          extensions: { KHR_texture_transform: { texCoord: 1 } },
        },
      },
      { emissiveTexture: { index: 0 } },
    ];
    const attributes = { POSITION: 0, TEXCOORD_0: 3, TEXCOORD_1: 2 };
    document.meshes = [
      {
        primitives: [
          { attributes, material: 0, indices: 1 },
          { attributes, material: 1, indices: 1 },
        ],
      },
    ];
    const asset = await load(document, { decodeTexture: fakeDecode });
    const [first, second] = asset.meshes[0].primitives;
    expect(first.uvs).toEqual(
      Float32Array.of(0.125, 0.75, 0.5, 0.375, 0.75, 0.125),
    );
    expect(second.uvs).toEqual(Float32Array.of(0, 1, 0, 1, 0, 1));
    expect(second.uvs1).toEqual(first.uvs);
    expect(first.uvs1).toBeUndefined();
    expect(asset.materials[0].secondaryUvSlots).toBeUndefined();
    const editable = await load(document, {
      decodeTexture: fakeDecode,
      preserveUvSets: true,
    });
    expect(editable.materials[0].secondaryUvSlots).toEqual(["normalTexture"]);
    expect(editable.meshes[0].primitives[0].uvs).toEqual(second.uvs);
    expect(editable.meshes[0].primitives[0].uvs1).toEqual(first.uvs);
    await expectRefusal(
      load(
        {
          ...document,
          meshes: [
            {
              primitives: [
                {
                  attributes: { POSITION: 0, TEXCOORD_1: 2 },
                  material: 0,
                  indices: 1,
                },
              ],
            },
          ],
        },
        { decodeTexture: fakeDecode, preserveUvSets: true },
      ),
      /TEXCOORD_0 is missing/,
    );
    const compressed = {
      ...document,
      meshes: [
        {
          primitives: [
            {
              attributes,
              material: 0,
              indices: 1,
              extensions: {
                KHR_draco_mesh_compression: {
                  bufferView: 0,
                  attributes: { POSITION: 8, TEXCOORD_0: 10, TEXCOORD_1: 12 },
                },
              },
            },
          ],
        },
      ],
    };
    const decoded = await load(compressed, {
      decodeTexture: fakeDecode,
      dracoDecoder: (_bytes, ids) => {
        expect(ids.TEXCOORD_0).toBe(12);
        return { vertexCount: 3, positions: TRI_POSITIONS, uvs: raw };
      },
    });
    expect(decoded.meshes[0].primitives[0].uvs).toEqual(first.uvs);
    const editableDraco = await load(compressed, {
      decodeTexture: fakeDecode,
      preserveUvSets: true,
      dracoDecoder: (_bytes, ids) => {
        expect(ids).toMatchObject({ TEXCOORD_0: 10, TEXCOORD_1: 12 });
        return {
          vertexCount: 3,
          positions: TRI_POSITIONS,
          uvs: new Float32Array(6),
          uvs1: raw,
        };
      },
    });
    expect(editableDraco.meshes[0].primitives[0].uvs).toEqual(second.uvs);
    expect(editableDraco.meshes[0].primitives[0].uvs1).toEqual(first.uvs);
    document.materials = [
      {
        normalTexture: { index: 0, texCoord: 1 },
        emissiveTexture: { index: 0 },
      },
    ];
    document.meshes = [
      { primitives: [{ attributes, material: 0, indices: 1 }] },
    ];
    const mixed = await load(document, { decodeTexture: fakeDecode });
    expect(mixed.materials[0].secondaryUvSlots).toEqual(["normalTexture"]);
    expect(mixed.meshes[0].primitives[0].uvs).toEqual(second.uvs);
    expect(mixed.meshes[0].primitives[0].uvs1).toEqual(first.uvs);
    const dualCompressed = await load(
      { ...compressed, materials: document.materials },
      {
        decodeTexture: fakeDecode,
        dracoDecoder: (_bytes, ids) => {
          expect(ids).toMatchObject({ TEXCOORD_0: 10, TEXCOORD_1: 12 });
          return {
            vertexCount: 3,
            positions: TRI_POSITIONS,
            uvs: new Float32Array(6),
            uvs1: raw,
          };
        },
      },
    );
    expect(dualCompressed.meshes[0].primitives[0].uvs1).toEqual(first.uvs);
    await expectRefusal(
      load(
        {
          ...document,
          materials: [
            {
              normalTexture: { index: 0, texCoord: 1 },
              emissiveTexture: { index: 0 },
              occlusionTexture: { index: 0, texCoord: 2 },
            },
          ],
        },
        { decodeTexture: fakeDecode },
      ),
      /two simultaneous/,
    );
  });
  it("decodes default normal and occlusion maps as linear data", async () => {
    const asset = await load(
      corrupt(texturedDocument(), (c) => {
        const materials = c["materials"] as Record<string, unknown>[];
        const pbr = materials[0]["pbrMetallicRoughness"] as Record<
          string,
          unknown
        >;
        delete pbr["baseColorTexture"];
        materials[0]["normalTexture"] = { index: 0 };
        materials[0]["occlusionTexture"] = { index: 0 };
      }),
      { decodeTexture: fakeDecode },
    );
    expect(asset.materials[0].ignoredTextures).toEqual([]);
    expect(asset.materials[0].normalTexture).toBe(0);
    expect(asset.materials[0].occlusionTexture).toBe(0);
    expect(asset.textures[0]?.colorSpace).toBe("linear");
    expect(asset.ignored.join("\n")).not.toMatch(/texture slot/);
  });

  it("decodes a metallicRoughnessTexture and does not warn it ignored", async () => {
    const asset = await load(
      corrupt(texturedDocument(), (c) => {
        const materials = c["materials"] as Record<string, unknown>[];
        const pbr = materials[0]["pbrMetallicRoughness"] as Record<
          string,
          unknown
        >;
        delete pbr["baseColorTexture"];
        pbr["metallicRoughnessTexture"] = { index: 0 };
      }),
      { decodeTexture: fakeDecode },
    );
    expect(asset.materials[0].ignoredTextures).toEqual([]);
    expect(asset.materials[0].metallicRoughnessTexture).toBe(0);
    expect(asset.textures[0]).not.toBeNull();
    expect(asset.textures[0]?.colorSpace).toBe("linear");
    expect(asset.ignored.join("\n")).not.toMatch(/metallicRoughnessTexture/);
  });

  it("decodes an emissiveTexture as sRGB and does not warn it ignored", async () => {
    const asset = await load(
      corrupt(texturedDocument(), (c) => {
        const materials = c["materials"] as Record<string, unknown>[];
        const pbr = materials[0]["pbrMetallicRoughness"] as Record<
          string,
          unknown
        >;
        delete pbr["baseColorTexture"];
        materials[0]["emissiveTexture"] = { index: 0 };
      }),
      { decodeTexture: fakeDecode },
    );
    expect(asset.materials[0].ignoredTextures).toEqual([]);
    expect(asset.materials[0].emissiveTexture).toBe(0);
    expect(asset.textures[0]).not.toBeNull();
    expect(asset.textures[0]?.colorSpace).toBe("srgb");
    expect(asset.ignored.join("\n")).not.toMatch(/emissiveTexture/);
  });

  it("refuses an ignored slot naming a missing texture (§96)", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          c["materials"] = [{ normalTexture: { index: 3 } }];
        }),
      ),
      /out of range/,
    );
  });
});

describe("textures, images, samplers", () => {
  it("refuses an unbounded image decoder at construction despite a probe", () => {
    const decodeTexture = vi.fn(fakeDecode);
    expect(() =>
      createGltfLoader({
        decodeTexture,
        probeTexture: () => ({ width: 1, height: 2 }),
        maximumWorkingBytes: 65_536,
      }),
    ).toThrow(/no enforceable/);
    expect(decodeTexture).not.toHaveBeenCalled();
  });

  it("preserves bounded decoder identity through glTF and snapshots options", async () => {
    const decodeTexture = registerBoundedImageDecoder(
      (data: ArrayBuffer) => fakeDecode(data),
      65_536,
    );
    const unsafe = vi.fn(fakeDecode);
    const options: GltfLoaderOptions = {
      decodeTexture,
      maximumWorkingBytes: 65_536,
    };
    const loader = createGltfLoader(options);
    Object.assign(options, { decodeTexture: unsafe });
    const asset = await loader.load(
      jsonResponse(texturedDocument()),
      "/safe.gltf",
    );
    expect(asset.textures[0]?.width).toBe(1);
    expect(unsafe).not.toHaveBeenCalled();
    asset.dispose();
  });

  it("permits texture-free glTF with a valid cap and rejects invalid caps", async () => {
    await expect(
      load(triangleDocument(), { maximumWorkingBytes: 65_536 }),
    ).resolves.toBeDefined();
    expect(() => createGltfLoader({ maximumWorkingBytes: Infinity })).toThrow(
      /safe integer/,
    );
  });

  it("decodes a referenced base-colour texture through the injected seam", async () => {
    const asset = await load(texturedDocument(), {
      decodeTexture: fakeDecode,
    });
    const texture = asset.textures[0];
    expect(texture).not.toBeNull();
    expect(texture?.width).toBe(1);
    expect(texture?.height).toBe(2);
    expect(texture?.colorSpace).toBe("srgb");
    expect(texture?.filter).toBe("nearest");
    expect(texture?.wrap).toBe("clamp-to-edge");
    // Rows flipped to §7a's bottom-first order by the texture tier.
    expect([...(texture?.data ?? [])]).toEqual([
      100, 100, 100, 100, 200, 200, 200, 200,
    ]);
    expect(asset.materials[0].baseColorTexture).toBe(0);
  });

  it("defaults the sampler to linear/repeat when a texture has none", async () => {
    const asset = await load(
      corrupt(texturedDocument(), (c) => {
        c["textures"] = [{ source: 0 }];
      }),
      { decodeTexture: fakeDecode },
    );
    expect(asset.textures[0]?.filter).toBe("linear");
    expect(asset.textures[0]?.wrap).toBe("repeat");
  });

  it("reads an image out of a bufferView", async () => {
    const { bytes, offsets } = pack(TRI_POSITIONS, TRI_INDICES, ENCODED_IMAGE);
    const asset = await load(
      corrupt(texturedDocument(), (c) => {
        (c["buffers"] as { byteLength: number; uri: string }[])[0] = {
          byteLength: bytes.byteLength,
          uri: dataUri(bytes),
        };
        (c["bufferViews"] as unknown[]).push({
          buffer: 0,
          byteOffset: offsets[2],
          byteLength: ENCODED_IMAGE.byteLength,
        });
        c["images"] = [{ bufferView: 2, mimeType: "image/png" }];
      }),
      { decodeTexture: fakeDecode },
    );
    expect(asset.textures[0]?.width).toBe(1);
  });

  it.each([
    [undefined, "/crate.img"],
    ["https://cdn.example/textures", "https://cdn.example/textures/crate.img"],
  ])(
    "loads external images under resource directory %s",
    async (resourcePath, expected) => {
      const seen: string[] = [];
      const asset = await load(
        corrupt(texturedDocument(), (c) => {
          c["images"] = [{ uri: "crate.img" }];
        }),
        {
          resourcePath,
          decodeTexture: fakeDecode,
          fetch: (url) => {
            seen.push(url);
            return Promise.resolve(bytesResponse(ENCODED_IMAGE));
          },
        },
      );
      expect(seen).toEqual([expected]);
      expect(asset.textures[0]?.height).toBe(2);
    },
  );

  it("refuses a sampled texture without a decoder, naming the seam", async () => {
    await expectRefusal(load(texturedDocument()), /without a\s+decoder/);
  });

  it("refuses an image with both uri and bufferView", async () => {
    await expectRefusal(
      load(
        corrupt(texturedDocument(), (c) => {
          c["images"] = [{ uri: "a.png", bufferView: 0 }];
        }),
        { decodeTexture: fakeDecode },
      ),
      /not both/,
    );
  });

  it("refuses an image with neither uri nor bufferView", async () => {
    await expectRefusal(
      load(
        corrupt(texturedDocument(), (c) => {
          c["images"] = [{ mimeType: "image/png" }];
        }),
        { decodeTexture: fakeDecode },
      ),
      /needs a uri or a bufferView/,
    );
  });

  it("refuses a non-base64 image data URI", async () => {
    await expectRefusal(
      load(
        corrupt(texturedDocument(), (c) => {
          c["images"] = [{ uri: "data:image/png,abc" }];
        }),
        { decodeTexture: fakeDecode },
      ),
      /only base64/,
    );
  });

  it("decodes an image from a base64 data URI", async () => {
    const asset = await load(
      corrupt(texturedDocument(), (c) => {
        c["images"] = [{ uri: `data:image/png;base64,${b64(ENCODED_IMAGE)}` }];
      }),
      { decodeTexture: fakeDecode },
    );
    expect(asset.textures[0]?.width).toBe(1);
  });

  it("refuses a texture without a source", async () => {
    await expectRefusal(
      load(
        corrupt(texturedDocument(), (c) => {
          c["textures"] = [{ sampler: 0 }];
        }),
        { decodeTexture: fakeDecode },
      ),
      /without an image source/,
    );
  });

  it("refuses unknown sampler enums", async () => {
    await expectRefusal(
      load(
        corrupt(texturedDocument(), (c) => {
          c["samplers"] = [{ magFilter: 1 }];
        }),
        { decodeTexture: fakeDecode },
      ),
      /unknown magFilter 1/,
    );
    await expectRefusal(
      load(
        corrupt(texturedDocument(), (c) => {
          c["samplers"] = [{ wrapS: 2 }];
        }),
        { decodeTexture: fakeDecode },
      ),
      /unknown wrap mode 2/,
    );
    await expectRefusal(
      load(
        corrupt(texturedDocument(), (c) => {
          c["samplers"] = [{ minFilter: 7 }];
        }),
        { decodeTexture: fakeDecode },
      ),
      /minFilter: expected 9728, 9729/,
    );
  });

  it("preserves mip-selecting filters and distinct S and T wrapping", async () => {
    const asset = await load(
      corrupt(texturedDocument(), (c) => {
        c["samplers"] = [{ minFilter: 9987, wrapS: 10497, wrapT: 33071 }];
      }),
      { decodeTexture: fakeDecode },
    );
    expect(asset.textures[0]).toMatchObject({
      minFilter: "linear-mipmap-linear",
      mipmaps: true,
      wrap: "repeat",
      wrapT: "clamp-to-edge",
    });
    expect(asset.ignored).toEqual([]);
  });

  it("accepts a plain nearest minFilter without a record", async () => {
    const asset = await load(
      corrupt(texturedDocument(), (c) => {
        c["samplers"] = [{ minFilter: 9728 }];
      }),
      { decodeTexture: fakeDecode },
    );
    expect(asset.ignored).toEqual([]);
  });
});

describe("nodes and hierarchy", () => {
  it("carries TRS, names, and extras; defaults are glTF's", async () => {
    const asset = await load(
      corrupt(triangleDocument(), (c) => {
        c["nodes"] = [
          {
            mesh: 0,
            name: "root",
            translation: [1, 2, 3],
            rotation: [0, 0, 0.7071, 0.7071],
            scale: [2, 2, 2],
            extras: { tag: "hero" },
            children: [1],
          },
          {},
        ];
      }),
    );
    const [root, child] = asset.nodes;
    expect(root.name).toBe("root");
    expect(root.translation).toEqual([1, 2, 3]);
    expect(root.rotation).toEqual([0, 0, 0.7071, 0.7071]);
    expect(root.scale).toEqual([2, 2, 2]);
    expect(root.extras).toEqual({ tag: "hero" });
    expect(root.children).toEqual([1]);
    expect(child.translation).toEqual([0, 0, 0]);
    expect(child.rotation).toEqual([0, 0, 0, 1]);
    expect(child.scale).toEqual([1, 1, 1]);
    expect(child.matrix).toBeNull();
  });

  it("keeps a matrix-form node's matrix raw for the assembly tier", async () => {
    const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1];
    const asset = await load(
      corrupt(triangleDocument(), (c) => {
        c["nodes"] = [{ mesh: 0, matrix }];
      }),
    );
    expect([...(asset.nodes[0].matrix ?? [])]).toEqual(matrix);
  });

  it("refuses matrix beside TRS", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          c["nodes"] = [
            {
              mesh: 0,
              matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
              translation: [1, 0, 0],
            },
          ];
        }),
      ),
      /mutually exclusive/,
    );
  });

  it("refuses a non-finite transform component (§85, §96)", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          c["nodes"] = [{ mesh: 0, translation: [0, null, 0] }];
        }),
      ),
      /finite number/,
    );
  });

  it("refuses a child index out of range", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          c["nodes"] = [{ mesh: 0, children: [4] }];
        }),
      ),
      /out of range/,
    );
  });

  it("refuses a node with two parents (§85)", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          c["nodes"] = [{ children: [2] }, { children: [2] }, {}];
          c["scenes"] = [{ nodes: [0, 1] }];
        }),
      ),
      /second parent/,
    );
  });

  it("refuses a hierarchy cycle (§85)", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          c["nodes"] = [{ children: [1] }, { children: [0] }];
          c["scenes"] = [{ nodes: [] }];
        }),
      ),
      /cycle/,
    );
  });

  it("refuses a skin without a mesh", async () => {
    await expectRefusal(
      load(
        corrupt(skinnedDocument(), (c) => {
          const nodes = c["nodes"] as Record<string, unknown>[];
          delete nodes[0]["mesh"];
        }),
      ),
      /must also carry a mesh/,
    );
  });

  it("accepts node-level morph weights of length 1", async () => {
    const asset = await load(
      corrupt(triangleDocument(), (c) => {
        c["nodes"] = [{ mesh: 0, weights: [1] }];
      }),
    );
    expect(Array.from(asset.nodes[0].morphWeights ?? [])).toEqual([1]);
  });

  it("retains node camera references and projection definitions", async () => {
    const asset = await load(
      corrupt(triangleDocument(), (c) => {
        c["cameras"] = [
          { type: "perspective", perspective: { yfov: 1, znear: 0.5 } },
        ];
        c["nodes"] = [{ mesh: 0, camera: 0 }];
      }),
    );
    expect(asset.ignored).toEqual([]);
    expect(asset.nodes[0].camera).toBe(0);
    expect(asset.cameras).toEqual([
      { type: "perspective", name: "", yfov: 1, znear: 0.5 },
    ]);
  });

  it.each([
    [{ type: "unknown" }, "type"],
    [{ type: "perspective" }, "perspective"],
    [{ type: "perspective", perspective: { yfov: 1 } }, "znear"],
    [{ type: "perspective", perspective: { yfov: 1, znear: 0 } }, "znear"],
    [{ type: "perspective", perspective: { yfov: -1, znear: 1 } }, "yfov"],
    [
      { type: "perspective", perspective: { yfov: 1, znear: 2, zfar: 1 } },
      "zfar",
    ],
    [
      {
        type: "perspective",
        perspective: { yfov: 1, znear: 1, aspectRatio: 0 },
      },
      "aspectRatio",
    ],
    [
      { type: "orthographic", orthographic: { xmag: 1, ymag: 1, znear: 0 } },
      "zfar",
    ],
    [
      {
        type: "orthographic",
        orthographic: { xmag: 0, ymag: 1, znear: 0, zfar: 5 },
      },
      "magnifications",
    ],
  ])("refuses malformed camera definitions (%j)", async (camera, field) => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          c["cameras"] = [camera];
        }),
      ),
      new RegExp(String(field)),
    );
  });

  it("refuses a camera index out of range", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          c["nodes"] = [{ mesh: 0, camera: 0 }];
        }),
      ),
      /camera: index 0 is out of range/,
    );
  });
});

describe("scenes", () => {
  it("refuses a scene naming a non-root node", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          c["nodes"] = [{ children: [1] }, { mesh: 0 }];
          c["scenes"] = [{ nodes: [0, 1] }];
        }),
      ),
      /not a root/,
    );
  });

  it("refuses a scene listing a node twice", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          c["scenes"] = [{ nodes: [0, 0] }];
        }),
      ),
      /listed twice/,
    );
  });

  it("refuses a default scene index out of range", async () => {
    await expectRefusal(
      load(corrupt(triangleDocument(), (c) => (c["scene"] = 4))),
      /out of range/,
    );
  });

  it("reports no default scene as null, and reads nodeless scenes", async () => {
    const asset = await load(
      corrupt(triangleDocument(), (c) => {
        delete c["scene"];
        c["scenes"] = [{ name: "empty" }];
      }),
    );
    expect(asset.defaultScene).toBeNull();
    expect(asset.scenes[0]).toEqual({ name: "empty", nodes: [] });
  });
});

describe("skins", () => {
  it("parses joints and inverse binds, in file order", async () => {
    const asset = await load(skinnedDocument());
    const skin = asset.skins[0];
    expect(skin.joints).toEqual([1, 2]);
    expect(skin.inverseBindMatrices).toHaveLength(32);
    expect(skin.inverseBindMatrices?.[16 + 13]).toBe(-1);
  });

  it("reports an identity default when the file has no binds", async () => {
    const asset = await load(
      corrupt(skinnedDocument(), (c) => {
        const skins = c["skins"] as Record<string, unknown>[];
        delete skins[0]["inverseBindMatrices"];
      }),
    );
    expect(asset.skins[0].inverseBindMatrices).toBeNull();
  });

  it("refuses an empty joint list", async () => {
    await expectRefusal(
      load(
        corrupt(skinnedDocument(), (c) => {
          (c["skins"] as { joints: number[] }[])[0].joints = [];
        }),
      ),
      /at least one joint/,
    );
  });

  it("refuses a duplicate joint (§33)", async () => {
    await expectRefusal(
      load(
        corrupt(skinnedDocument(), (c) => {
          (c["skins"] as { joints: number[] }[])[0].joints = [1, 1];
        }),
      ),
      /appears twice/,
    );
  });

  it("refuses binds that are not float MAT4", async () => {
    await expectRefusal(
      load(
        corrupt(skinnedDocument(), (c) => {
          (c["accessors"] as { type: string }[])[4].type = "VEC4";
        }),
      ),
      /expected MAT4/,
    );
  });

  it("refuses fewer bind matrices than joints", async () => {
    await expectRefusal(
      load(
        corrupt(skinnedDocument(), (c) => {
          (c["accessors"] as { count: number }[])[4].count = 1;
        }),
      ),
      /1 matrices for 2 joints/,
    );
  });

  it("refuses a skinned primitive indexing past its skin (§96)", async () => {
    await expectRefusal(
      load(
        corrupt(skinnedDocument(), (c) => {
          (c["skins"] as { joints: number[] }[])[0].joints = [1];
          (c["accessors"] as { count: number }[])[4].count = 1;
        }),
      ),
      /indexes joint 1/,
    );
  });
});

describe("sparse accessor overlays", () => {
  /** Adds packed patch data to a fixture and returns the three sparse records for validation tests. */
  function patch(
    doc: Record<string, unknown>,
    index: number,
    indices: Uint8Array | Uint16Array | Uint32Array,
    values: ArrayBufferView,
    zeroBase = false,
  ) {
    const accessors = doc["accessors"] as Record<string, unknown>[];
    const views = doc["bufferViews"] as Record<string, unknown>[];
    const buffers = doc["buffers"] as Record<string, unknown>[];
    const { bytes, offsets } = pack(indices, values);
    const buffer = buffers.length;
    buffers.push({ byteLength: bytes.byteLength, uri: dataUri(bytes) });
    const first = views.length;
    views.push(
      { buffer, byteLength: indices.byteLength },
      { buffer, byteLength: values.byteLength, byteOffset: offsets[1] },
    );
    const indexRecord = {
      bufferView: first,
      componentType:
        indices instanceof Uint8Array
          ? 5121
          : indices instanceof Uint16Array
            ? 5123
            : 5125,
    } as Record<string, unknown>;
    const valueRecord = { bufferView: first + 1 } as Record<string, unknown>;
    const sparse: Record<string, unknown> = {
      count: indices.length,
      indices: indexRecord,
      values: valueRecord,
    };
    if (zeroBase) delete accessors[index]["bufferView"];
    accessors[index]["sparse"] = sparse;
    return {
      sparse,
      indexRecord,
      valueRecord,
      views,
      accessor: accessors[index],
    };
  }

  it("reads zero-based positions, normalized colors and triangle indices across the three sparse index widths", async () => {
    const doc = triangleDocument();
    patch(
      doc,
      0,
      new Uint8Array([1, 2]),
      new Float32Array([2, 0, 0, 0, 3, 0]),
      true,
    );
    patch(doc, 1, new Uint32Array([1, 2]), new Uint16Array([2, 1]), true);
    (doc["accessors"] as unknown[]).push({
      type: "VEC4",
      componentType: 5121,
      normalized: true,
      count: 3,
    });
    patch(
      doc,
      2,
      new Uint16Array([1]),
      new Uint8Array([255, 128, 64, 255]),
      true,
    );
    const prim = (
      doc["meshes"] as {
        primitives: { attributes: Record<string, number> }[];
      }[]
    )[0].primitives[0];
    prim.attributes["COLOR_0"] = 2;
    const result = (await load(doc)).meshes[0].primitives[0];
    expect([...result.positions]).toEqual([0, 0, 0, 2, 0, 0, 0, 3, 0]);
    expect([...result.indices!]).toEqual([0, 2, 1]);
    expect(result.colors![4]).toBe(1);
    expect(result.colors![5]).toBeCloseTo(128 / 255, 6);
    expect(result.colors![8]).toBe(0);
  });

  it("reads a strided dense base and sparse byte offsets, keeping the original views accessible", async () => {
    const doc = triangleDocument();
    const rows = new Float32Array([99, 1, 2, 3, 99, 4, 5, 6, 99, 7, 8, 9]);
    const { bytes, offsets } = pack(rows, TRI_INDICES);
    doc["buffers"] = [{ byteLength: bytes.length, uri: dataUri(bytes) }];
    doc["bufferViews"] = [
      { buffer: 0, byteLength: rows.byteLength, byteStride: 16 },
      { buffer: 0, byteLength: 6, byteOffset: offsets[1] },
    ];
    (doc["accessors"] as Record<string, unknown>[])[0]["byteOffset"] = 4;
    const { indexRecord, valueRecord, sparse } = patch(
      doc,
      0,
      new Uint16Array([99, 1]),
      new Float32Array([99, 99, 99, 10, 11, 12]),
    );
    indexRecord["byteOffset"] = 2;
    valueRecord["byteOffset"] = 12;
    sparse["count"] = 1;
    const result = (await load(doc)).meshes[0].primitives[0];
    expect([...result.positions]).toEqual([1, 2, 3, 10, 11, 12, 7, 8, 9]);
  });

  it("applies sparse joint, inverse bind, animation and morph values along the ordinary read paths", async () => {
    const doc = skinnedDocument();
    patch(doc, 1, new Uint8Array([0]), new Uint16Array([1, 0, 0, 0]));
    const matrix = new Float32Array(16);
    matrix[0] = matrix[5] = matrix[10] = matrix[15] = 1;
    matrix[12] = 4;
    patch(doc, 4, new Uint8Array([1]), matrix);
    patch(doc, 5, new Uint8Array([1]), new Float32Array([2]));
    patch(doc, 6, new Uint8Array([1]), new Float32Array([0, 0, 0, 1]));
    const target = (doc["accessors"] as unknown[]).length;
    (doc["accessors"] as unknown[]).push({
      componentType: 5126,
      type: "VEC3",
      count: 4,
    });
    patch(doc, target, new Uint8Array([1]), new Float32Array([0, 2, 0]), true);
    (
      doc["meshes"] as { primitives: Record<string, unknown>[] }[]
    )[0].primitives[0]["targets"] = [{ POSITION: target }];
    const asset = await load(doc);
    expect(asset.meshes[0].primitives[0].joints![0]).toBe(1);
    expect(asset.skins[0].inverseBindMatrices![28]).toBe(4);
    expect([...asset.animations[0].channels[0].times]).toEqual([0, 2]);
    expect([...asset.animations[0].channels[0].values.slice(-4)]).toEqual([
      0, 0, 0, 1,
    ]);
    expect(asset.meshes[0].primitives[0].positions1![4]).toBe(2);
  });

  it("bounds the aggregate expanded output, including repeated reads of one sparse accessor", async () => {
    const doc = triangleDocument();
    patch(doc, 0, new Uint8Array([1]), new Float32Array([1, 2, 3]), true);
    const primitives = (doc["meshes"] as { primitives: unknown[] }[])[0]
      .primitives;
    primitives.push(primitives[0]);
    await expectRefusal(
      load(doc, { maximumBytes: Infinity, maximumSparseBytes: 71 }),
      /maximumSparseBytes/,
    );
    expect(
      (await load(doc, { maximumSparseBytes: 72 })).meshes[0].primitives,
    ).toHaveLength(2);
    expect(() => createGltfLoader({ maximumSparseBytes: Infinity })).toThrow(
      "maximumSparseBytes",
    );
    expect(() => createGltfLoader({ maximumSparseBytes: 0 })).toThrow(
      "maximumSparseBytes",
    );
  });

  it("reads sparse cubic key values and leaves implicit tangents at zero", async () => {
    const doc = skinnedDocument();
    (doc["accessors"] as Record<string, unknown>[])[6]["count"] = 6;
    patch(
      doc,
      6,
      new Uint8Array([1, 4]),
      new Float32Array([0, 0, 0, 1, 0, 0, 1, 0]),
      true,
    );
    (
      doc["animations"] as { samplers: Record<string, unknown>[] }[]
    )[0].samplers[0]["interpolation"] = "CUBICSPLINE";
    const channel = (await load(doc)).animations[0].channels[0];
    expect(channel.interpolation).toBe("hermite");
    expect([...channel.values]).toEqual([
      0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0,
    ]);
  });

  it("includes normalized RGB-to-RGBA expansion in the aggregate bound", async () => {
    const doc = triangleDocument();
    (doc["accessors"] as unknown[]).push({
      type: "VEC3",
      componentType: 5121,
      count: 3,
      normalized: true,
    });
    patch(doc, 2, new Uint8Array([0]), new Uint8Array([255, 0, 0]), true);
    (
      doc["meshes"] as {
        primitives: { attributes: Record<string, number> }[];
      }[]
    )[0].primitives[0].attributes["COLOR_0"] = 2;
    await expectRefusal(
      load(doc, { maximumSparseBytes: 83 }),
      /maximumSparseBytes/,
    );
    const asset = await load(doc, { maximumSparseBytes: 84 });
    expect([...asset.meshes[0].primitives[0].colors!]).toEqual([
      1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1,
    ]);
  });

  it("uses a sparse Draco fallback only when the decoded attribute is unavailable", async () => {
    const doc = triangleDocument();
    patch(doc, 0, new Uint8Array([1]), new Float32Array([2, 3, 4]), true);
    const primitive = (
      doc["meshes"] as { primitives: Record<string, unknown>[] }[]
    )[0].primitives[0];
    primitive["extensions"] = {
      KHR_draco_mesh_compression: {
        attributes: { POSITION: 0 },
        bufferView: 0,
      },
    };
    const plain = await load(doc);
    expect([...plain.meshes[0].primitives[0].positions.slice(3, 6)]).toEqual([
      2, 3, 4,
    ]);
    const compressed = await load(doc, {
      maximumSparseBytes: 1,
      dracoDecoder: () => ({ vertexCount: 3, positions: TRI_POSITIONS }),
    });
    expect(compressed.meshes[0].primitives[0].positions).toEqual(TRI_POSITIONS);
  });

  it("rejects unsorted, duplicate or out-of-range sparse destinations", async () => {
    for (const values of [
      [2, 1],
      [1, 1],
      [3, 4],
    ]) {
      const doc = triangleDocument();
      patch(doc, 0, new Uint8Array(values), new Float32Array(6));
      await expectRefusal(load(doc), /increase strictly/);
    }
  });

  it("validates sparse view ranges, alignment, count, index type and absent base offsets", async () => {
    const edits: ((data: ReturnType<typeof patch>) => void)[] = [
      (x) => {
        x.sparse["count"] = 0;
      },
      (x) => {
        x.sparse["count"] = 4;
      },
      (x) => {
        x.indexRecord["componentType"] = 5126;
      },
      (x) => {
        x.indexRecord["byteOffset"] = 1;
      },
      (x) => {
        x.indexRecord["byteOffset"] = 2;
      },
      (x) => {
        x.valueRecord["byteOffset"] = 4;
      },
      (x) => {
        x.valueRecord["byteOffset"] = -1;
      },
      (x) => {
        x.views[2]["target"] = 34962;
      },
      (x) => {
        x.views[3]["byteStride"] = 12;
      },
      (x) => {
        x.accessor["byteOffset"] = 0;
      },
      (x) => {
        x.accessor["bufferView"] = 0;
        x.accessor["byteOffset"] = 1;
      },
      (x) => {
        x.valueRecord["bufferView"] = 4;
      },
    ];
    for (const edit of edits) {
      const doc = triangleDocument();
      edit(patch(doc, 0, new Uint16Array([1]), new Float32Array(3), true));
      await expectRefusal(
        load(doc),
        /sparse|out of range|byteOffset requires a base bufferView/,
      );
    }
    const bad = triangleDocument();
    patch(bad, 0, new Uint16Array([1]), new Float32Array([0, NaN, 0]), true);
    await expectRefusal(load(bad), /non-finite float/);
  });

  it("keeps the file's own bufferView index space when resolving independent accessors", async () => {
    const doc = triangleDocument();
    patch(doc, 0, new Uint8Array([1]), new Float32Array(3), true);
    (doc["accessors"] as Record<string, unknown>[])[1]["bufferView"] = 4;
    await expectRefusal(load(doc), /bufferView: index 4 is out of range/);
  });
});

describe("animations", () => {
  it("parses LINEAR and STEP channels for all three paths", async () => {
    const asset = await load(skinnedDocument());
    const [channel] = asset.animations[0].channels;
    expect(asset.animations[0].name).toBe("bend");
    expect(channel.node).toBe(2);
    expect(channel.path).toBe("rotation");
    expect(channel.interpolation).toBe("linear");
    expect([...channel.times]).toEqual([0, 1]);
    expect(channel.values).toHaveLength(8);
  });

  it("maps STEP and reads translation/scale as VEC3", async () => {
    const times = new Float32Array([0, 0.5]);
    const values = new Float32Array([0, 0, 0, 1, 2, 3]);
    const { bytes, offsets } = pack(TRI_POSITIONS, TRI_INDICES, times, values);
    const document = corrupt(triangleDocument(), (c) => {
      c["buffers"] = [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }];
      (c["bufferViews"] as { byteOffset: number }[])[1].byteOffset = offsets[1];
      (c["bufferViews"] as unknown[]).push(
        { buffer: 0, byteOffset: offsets[2], byteLength: times.byteLength },
        { buffer: 0, byteOffset: offsets[3], byteLength: values.byteLength },
      );
      (c["accessors"] as unknown[]).push(
        { bufferView: 2, componentType: 5126, count: 2, type: "SCALAR" },
        { bufferView: 3, componentType: 5126, count: 2, type: "VEC3" },
      );
      c["animations"] = [
        {
          samplers: [{ input: 2, output: 3, interpolation: "STEP" }],
          channels: [
            { sampler: 0, target: { node: 0, path: "translation" } },
            { sampler: 0, target: { node: 0, path: "scale" } },
          ],
        },
      ];
    });
    const asset = await load(document);
    const animation = asset.animations[0];
    expect(animation.name).toBe("");
    expect(animation.channels[0].interpolation).toBe("step");
    expect(animation.channels[1].path).toBe("scale");
    expect([...animation.channels[0].values]).toEqual([0, 0, 0, 1, 2, 3]);
  });

  it("refuses CUBICSPLINE without three output groups per key", async () => {
    await expectRefusal(
      load(
        corrupt(skinnedDocument(), (c) => {
          const animations = c["animations"] as {
            samplers: { interpolation: string }[];
          }[];
          animations[0].samplers[0].interpolation = "CUBICSPLINE";
        }),
      ),
      /CUBICSPLINE requires an incoming tangent/,
    );
  });

  it("requires at least two timestamps for a CUBICSPLINE sampler", async () => {
    await expectRefusal(
      load(
        corrupt(skinnedDocument(), (document) => {
          const animations = document["animations"] as {
            samplers: { input: number; interpolation: string }[];
          }[];
          const sampler = animations[0].samplers[0];
          sampler.interpolation = "CUBICSPLINE";
          (document["accessors"] as { count: number }[])[sampler.input].count =
            1;
        }),
      ),
      /CUBICSPLINE requires at least two keyframes/,
    );
  });

  it("refuses an unknown interpolation", async () => {
    await expectRefusal(
      load(
        corrupt(skinnedDocument(), (c) => {
          const animations = c["animations"] as {
            samplers: { interpolation: string }[];
          }[];
          animations[0].samplers[0].interpolation = "SMOOTH";
        }),
      ),
      /unknown interpolation SMOOTH/,
    );
  });

  it("parses a morph-weight channel (N scalars per key)", async () => {
    const delta = new Float32Array(9).fill(1);
    const times = new Float32Array([0, 1]);
    const weights = new Float32Array([0, 0, 0, 0, 1, 0.5, 0.25, 0]);
    const { bytes, offsets } = pack(
      TRI_POSITIONS,
      TRI_INDICES,
      delta,
      times,
      weights,
    );
    const asset = await load({
      asset: { version: "2.0" },
      buffers: [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }],
      bufferViews: [36, 6, 36, 8, 32].map((byteLength, i) => ({
        buffer: 0,
        byteOffset: offsets[i],
        byteLength,
      })),
      accessors: [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
        { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" },
        { bufferView: 2, componentType: 5126, count: 3, type: "VEC3" },
        { bufferView: 3, componentType: 5126, count: 2, type: "SCALAR" },
        { bufferView: 4, componentType: 5126, count: 8, type: "SCALAR" },
      ],
      meshes: [
        {
          primitives: [
            {
              attributes: { POSITION: 0 },
              indices: 1,
              targets: [
                { POSITION: 2 },
                { POSITION: 2 },
                { POSITION: 2 },
                { POSITION: 2 },
              ],
            },
          ],
        },
      ],
      nodes: [{ mesh: 0 }],
      scenes: [{ nodes: [0] }],
      scene: 0,
      animations: [
        {
          samplers: [{ input: 3, output: 4 }],
          channels: [{ sampler: 0, target: { node: 0, path: "weights" } }],
        },
      ],
    });
    const channel = asset.animations[0].channels[0];
    expect(channel.path).toBe("weights");
    expect(channel.node).toBe(0);
    expect(Array.from(channel.values)).toEqual(Array.from(weights));
    expect(channel.values.length / channel.times.length).toBe(4);
  });

  it("refuses an unknown target path", async () => {
    await expectRefusal(
      load(
        corrupt(skinnedDocument(), (c) => {
          const animations = c["animations"] as {
            channels: { target: { path: string } }[];
          }[];
          animations[0].channels[0].target.path = "visibility";
        }),
      ),
      /unknown target path/,
    );
  });

  it("refuses a channel without a target node", async () => {
    await expectRefusal(
      load(
        corrupt(skinnedDocument(), (c) => {
          const animations = c["animations"] as {
            channels: { target: Record<string, unknown> }[];
          }[];
          delete animations[0].channels[0].target["node"];
        }),
      ),
      /without a target node/,
    );
  });

  it("refuses an animation with no channels", async () => {
    await expectRefusal(
      load(
        corrupt(skinnedDocument(), (c) => {
          (c["animations"] as { channels: unknown[] }[])[0].channels = [];
        }),
      ),
      /at least one channel/,
    );
  });

  it("refuses non-increasing keyframe times (§17, §85)", async () => {
    // Rewrite the second keyframe time in the embedded buffer to 0, so the
    // sequence [0, 0] is no longer strictly increasing.
    const document = skinnedDocument();
    const buffers = document["buffers"] as { uri: string }[];
    const bytes = new Uint8Array(
      Buffer.from(buffers[0].uri.split(",")[1], "base64"),
    );
    const timesOffset = (document["bufferViews"] as { byteOffset: number }[])[5]
      .byteOffset;
    new DataView(bytes.buffer, bytes.byteOffset).setFloat32(
      timesOffset + 4,
      0,
      true,
    );
    buffers[0].uri = dataUri(bytes);
    await expectRefusal(load(document), /strictly increasing/);
  });

  it("refuses an output whose key count differs from the input's", async () => {
    await expectRefusal(
      load(
        corrupt(skinnedDocument(), (c) => {
          (c["accessors"] as { count: number }[])[6].count = 1;
        }),
      ),
      /1 keys for 2 times/,
    );
  });

  it("accepts a signed-normalized rotation output", async () => {
    const rotations16 = new Int16Array([0, 0, 0, 32767, 0, 0, 23170, 23170]);
    const document = corrupt(skinnedDocument(), (c) => {
      const positions = new Float32Array([
        -0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0,
      ]);
      const joints = new Uint16Array([
        0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0,
      ]);
      const weights = new Float32Array([
        1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0,
      ]);
      const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
      const binds = new Float32Array(32);
      for (const base of [0, 16]) {
        binds[base] = 1;
        binds[base + 5] = 1;
        binds[base + 10] = 1;
        binds[base + 15] = 1;
      }
      const times = new Float32Array([0, 1]);
      const { bytes, offsets } = pack(
        positions,
        joints,
        weights,
        indices,
        binds,
        times,
        rotations16,
      );
      c["buffers"] = [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }];
      const views = c["bufferViews"] as {
        byteOffset: number;
        byteLength: number;
      }[];
      const parts = [
        positions,
        joints,
        weights,
        indices,
        binds,
        times,
        rotations16,
      ];
      for (let i = 0; i < views.length; i += 1) {
        views[i].byteOffset = offsets[i];
        views[i].byteLength = parts[i].byteLength;
      }
      (
        c["accessors"] as { componentType: number; normalized?: boolean }[]
      )[6].componentType = 5122;
      (
        c["accessors"] as { componentType: number; normalized?: boolean }[]
      )[6].normalized = true;
    });
    const asset = await load(document);
    const values = asset.animations[0].channels[0].values;
    expect(values[3]).toBeCloseTo(1, 4);
    expect(values[6]).toBeCloseTo(23170 / 32767, 4);
  });
});

describe("remaining shapes and defaults", () => {
  it("refuses a non-array collection", async () => {
    await expectRefusal(
      load(corrupt(triangleDocument(), (c) => (c["scenes"] = {}))),
      /scenes: expected an array/,
    );
  });

  it("refuses a non-string name", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          (c["meshes"] as Record<string, unknown>[])[0]["name"] = 5;
        }),
      ),
      /name: expected a string/,
    );
  });

  it("refuses a non-integer index", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (c) => {
          c["nodes"] = [{ mesh: 0.5 }];
        }),
      ),
      /expected a non-negative integer index/,
    );
  });

  it("refuses a normalized signed integer where only unsigned is allowed", async () => {
    const uvs = new Int8Array([0, 0, 127, 0, 0, 127]);
    const { bytes, offsets } = pack(TRI_POSITIONS, uvs, TRI_INDICES);
    const document = corrupt(triangleDocument(), (c) => {
      c["buffers"] = [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }];
      c["bufferViews"] = [
        {
          buffer: 0,
          byteOffset: offsets[0],
          byteLength: TRI_POSITIONS.byteLength,
        },
        { buffer: 0, byteOffset: offsets[1], byteLength: uvs.byteLength },
        {
          buffer: 0,
          byteOffset: offsets[2],
          byteLength: TRI_INDICES.byteLength,
        },
      ];
      c["accessors"] = [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
        {
          bufferView: 1,
          componentType: 5120,
          normalized: true,
          count: 3,
          type: "VEC2",
        },
        { bufferView: 2, componentType: 5123, count: 3, type: "SCALAR" },
      ];
      c["meshes"] = [
        {
          primitives: [
            { attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2 },
          ],
        },
      ];
    });
    await expectRefusal(
      load(document),
      /\(normalized\); this use accepts FLOAT or normalized integers/,
    );
  });

  it("accepts a signed-byte normalized rotation output", async () => {
    const document = corrupt(skinnedDocument(), (c) => {
      const rotations8 = new Int8Array([0, 0, 0, 127, 0, 0, 90, 90]);
      // Rebuild the buffer with byte rotations in the last slot.
      const positions = new Float32Array([
        -0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0,
      ]);
      const joints = new Uint16Array([
        0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0,
      ]);
      const weights = new Float32Array([
        1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0,
      ]);
      const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
      const binds = new Float32Array(32);
      for (const base of [0, 16]) {
        binds[base] = 1;
        binds[base + 5] = 1;
        binds[base + 10] = 1;
        binds[base + 15] = 1;
      }
      const times = new Float32Array([0, 1]);
      const { bytes, offsets } = pack(
        positions,
        joints,
        weights,
        indices,
        binds,
        times,
        rotations8,
      );
      c["buffers"] = [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }];
      const views = c["bufferViews"] as {
        byteOffset: number;
        byteLength: number;
      }[];
      const parts = [
        positions,
        joints,
        weights,
        indices,
        binds,
        times,
        rotations8,
      ];
      for (let i = 0; i < views.length; i += 1) {
        views[i].byteOffset = offsets[i];
        views[i].byteLength = parts[i].byteLength;
      }
      const accessors = c["accessors"] as {
        componentType: number;
        normalized?: boolean;
      }[];
      accessors[6].componentType = 5120;
      accessors[6].normalized = true;
    });
    const asset = await load(document);
    const values = asset.animations[0].channels[0].values;
    expect(values[3]).toBeCloseTo(1, 4);
    expect(values[6]).toBeCloseTo(90 / 127, 4);
  });

  it("maps mirrored-repeat wrap", async () => {
    const asset = await load(
      corrupt(texturedDocument(), (c) => {
        c["samplers"] = [{ wrapS: 33648, wrapT: 33648 }];
      }),
      { decodeTexture: fakeDecode },
    );
    expect(asset.textures[0]?.wrap).toBe("mirrored-repeat");
  });

  it("rethrows the §96 JSON depth guard's own refusal", async () => {
    const deep = "[".repeat(2000) + "]".repeat(2000);
    const error = await createGltfLoader()
      .load(bytesResponse(new TextEncoder().encode(deep)), "/deep.gltf")
      .then(
        () => undefined,
        (thrown: unknown) => thrown,
      );
    expect(isFourError(error)).toBe(true);
    if (isFourError(error)) {
      expect(error.code).toBe("UNTRUSTED_INPUT_REJECTED");
    }
  });

  it("loads a skinned node whose primitive carries no influences", async () => {
    const asset = await load(
      corrupt(skinnedDocument(), (c) => {
        const meshes = c["meshes"] as {
          primitives: { attributes: Record<string, number> }[];
        }[];
        meshes[0].primitives[0].attributes = { POSITION: 0 };
      }),
    );
    expect(asset.meshes[0].primitives[0].joints).toBeUndefined();
  });

  it("defaults a sampler's interpolation to LINEAR", async () => {
    const asset = await load(
      corrupt(skinnedDocument(), (c) => {
        const animations = c["animations"] as {
          samplers: Record<string, unknown>[];
        }[];
        delete animations[0].samplers[0]["interpolation"];
      }),
    );
    expect(asset.animations[0].channels[0].interpolation).toBe("linear");
  });

  it("refuses a non-indexed vertex count that is not whole primitives", async () => {
    const positions = new Float32Array(12); // 4 vertices
    const { bytes } = pack(positions);
    const document = corrupt(triangleDocument(), (c) => {
      c["buffers"] = [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }];
      c["bufferViews"] = [{ buffer: 0, byteLength: positions.byteLength }];
      c["accessors"] = [
        { bufferView: 0, componentType: 5126, count: 4, type: "VEC3" },
      ];
      c["meshes"] = [{ primitives: [{ attributes: { POSITION: 0 } }] }];
    });
    await expectRefusal(load(document), /multiple of 3 vertices/);
  });
});

describe("disposal (§83)", () => {
  it("disposes decoded textures once, idempotently", async () => {
    const asset = await load(texturedDocument(), { decodeTexture: fakeDecode });
    const texture = asset.textures[0];
    expect(asset.isDisposed).toBe(false);
    asset.dispose();
    asset.dispose();
    expect(asset.isDisposed).toBe(true);
    expect((texture as TextureAsset).isDisposed).toBe(true);
    // Records stay readable — they are plain data.
    expect(asset.meshes).toHaveLength(1);
  });
});

describe("sub-resource abort signal (2026-09-11)", () => {
  it("forwards the parent request's signal to the injected transport, and nothing when there is none", async () => {
    const { bytes } = pack(TRI_POSITIONS, TRI_INDICES);
    const inits: unknown[] = [];
    const document = corrupt(triangleDocument(), (c) => {
      (c["buffers"] as { uri: string }[])[0].uri = "data.bin";
    });
    const loader = createGltfLoader({
      fetch: (_url, init) => {
        inits.push(init);
        return Promise.resolve(bytesResponse(bytes));
      },
    });
    const signal = { aborted: false };
    await loader.load(jsonResponse(document), "/m/model.gltf", { signal });
    await loader.load(jsonResponse(document), "/m/model.gltf");
    expect(inits).toEqual([{ signal }, undefined]);
  });
});

describe("KHR_texture_basisu routing (R-30c)", () => {
  /** A minimal one-level KTX2 whose key/value block carries `orientation`. */
  function ktxFile(orientation?: string): Uint8Array {
    const entry =
      orientation === undefined
        ? []
        : [
            ...Array.from("KTXorientation", (c) => c.charCodeAt(0)),
            0,
            ...Array.from(orientation, (c) => c.charCodeAt(0)),
            0,
          ];
    const kv: number[] =
      entry.length === 0 ? [] : [entry.length, 0, 0, 0, ...entry];
    while (kv.length % 4 !== 0) kv.push(0);
    const kvOffset = 104;
    const dataOffset = kvOffset + kv.length;
    const out = new Uint8Array(dataOffset + 16);
    const view = new DataView(out.buffer);
    out.set([
      0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    view.setUint32(16, 1, true);
    view.setUint32(20, 4, true);
    view.setUint32(24, 4, true);
    view.setUint32(36, 1, true);
    view.setUint32(40, 1, true);
    view.setUint32(56, kvOffset, true);
    view.setUint32(60, kv.length, true);
    out.set(kv, kvOffset);
    view.setBigUint64(80, BigInt(dataOffset), true);
    view.setBigUint64(88, 16n, true);
    view.setBigUint64(96, 16n, true);
    return out;
  }
  const KTX2 = ktxFile("ru");

  function basisDocument(
    edit?: (copy: Record<string, unknown>) => void,
  ): Record<string, unknown> {
    return corrupt(texturedDocument(), (copy) => {
      copy["images"] = [
        { uri: dataUri(ENCODED_IMAGE), mimeType: "image/png" },
        { uri: dataUri(KTX2), mimeType: "image/ktx2" },
      ];
      copy["textures"] = [
        {
          source: 0,
          sampler: 0,
          extensions: { KHR_texture_basisu: { source: 1 } },
        },
      ];
      copy["extensionsUsed"] = ["KHR_texture_basisu"];
      edit?.(copy);
    });
  }

  const requests: unknown[] = [];
  const seen: Uint8Array[] = [];
  const transcoder: BasisTranscoder = (ktx2, request) => {
    requests.push(request);
    seen.push(new Uint8Array(ktx2));
    return {
      width: 4,
      height: 4,
      format: "bc7-rgba-unorm",
      colorSpace: "linear",
      levels: [new Uint8Array(16)],
    };
  };

  it("routes the KTX2 image through the transcoder into a compressed source", async () => {
    requests.length = 0;
    seen.length = 0;
    const asset = await load(basisDocument(), {
      basisTranscoder: transcoder,
      supportedFormats: ["bc7-rgba-unorm"],
      // No decodeTexture: the basis path needs none.
    });
    const texture = asset.textures[0];
    expect(texture).toMatchObject({
      format: "bc7-rgba-unorm",
      width: 4,
      colorSpace: "srgb",
      filter: "nearest",
      wrap: "clamp-to-edge",
    });
    expect((texture as { levels: readonly unknown[] }).levels).toHaveLength(1);
    expect(Array.from(seen[0])).toEqual(Array.from(KTX2));
    expect(requests[0]).toMatchObject({ supportedFormats: ["bc7-rgba-unorm"] });
    asset.dispose();
  });

  it("handles mip-filtered Basis images for single-level, multilevel and RGBA fallbacks", async () => {
    const source = basisDocument((d) => {
      d["samplers"] = [{ minFilter: 9987, magFilter: 9728 }];
    });
    const single = await load(source, { basisTranscoder: transcoder });
    expect(single.textures[0]).toMatchObject({ minFilter: "nearest" });
    expect(single.ignored).toContain(
      "textures[0].minFilter (no compressed mip chain)",
    );
    const multiple = await load(source, {
      basisTranscoder: () => ({
        width: 4,
        height: 4,
        format: "bc7-rgba-unorm",
        colorSpace: "linear",
        levels: [new Uint8Array(16), new Uint8Array(16)],
      }),
    });
    expect(multiple.textures[0]).toMatchObject({
      minFilter: "linear-mipmap-linear",
    });
    const rgba = await load(source, {
      basisTranscoder: () => ({
        width: 4,
        height: 4,
        format: "rgba8unorm",
        colorSpace: "linear",
        data: new Uint8Array(64),
      }),
    });
    expect(rgba.textures[0]).toMatchObject({
      minFilter: "linear-mipmap-linear",
      mipmaps: true,
    });
  });

  it("passes no request when supportedFormats is absent", async () => {
    requests.length = 0;
    await load(basisDocument(), { basisTranscoder: transcoder });
    expect(requests[0]).not.toHaveProperty("supportedFormats");
  });

  it("falls back to textures[i].source without a transcoder", async () => {
    const asset = await load(basisDocument(), { decodeTexture: fakeDecode });
    expect(asset.textures[0]).toMatchObject({ width: 1, height: 2 });
  });

  it("records a fallback-less texture in ignoredTextures without a transcoder", async () => {
    const asset = await load(
      basisDocument((c) => {
        c["textures"] = [{ extensions: { KHR_texture_basisu: { source: 1 } } }];
      }),
    );
    expect(asset.textures[0]).toBeNull();
    expect(asset.materials[0].baseColorTexture).toBeNull();
    expect(asset.materials[0].ignoredTextures).toEqual([
      expect.stringMatching(/baseColorTexture .*KHR_texture_basisu/),
    ]);
  });

  it("retains diffuse roughness while dropping a fallback-less optional Basis map", async () => {
    const doc = basisDocument((c) => {
      c.extensionsUsed = [
        "KHR_texture_basisu",
        "KHR_materials_diffuse_roughness",
        "KHR_materials_diffuse_transmission",
        "KHR_materials_volume",
      ];
      c.textures = [{ extensions: { KHR_texture_basisu: { source: 1 } } }];
      c.materials = [
        {
          extensions: {
            KHR_materials_volume: {
              thicknessFactor: 1,
              thicknessTexture: { index: 0 },
            },
            KHR_materials_diffuse_transmission: {
              diffuseTransmissionFactor: 0.4,
              diffuseTransmissionTexture: { index: 0 },
            },
            KHR_materials_diffuse_roughness: {
              diffuseRoughnessFactor: 0.8,
              diffuseRoughnessTexture: { index: 0 },
            },
          },
        },
        { extensions: { KHR_materials_diffuse_roughness: {} } },
      ];
    });
    const fallback = await load(doc);
    expect(fallback.materials[0]).toMatchObject({
      diffuseRoughness: 0.8,
      diffuseRoughnessTexture: null,
      diffuseTransmissionTexture: null,
      thicknessTexture: null,
      ignoredTextures: expect.arrayContaining([
        expect.stringMatching(/diffuseRoughnessTexture/),
        expect.stringMatching(/thicknessTexture/),
        expect.stringMatching(/diffuseTransmissionTexture/),
      ]),
    });
    const full = await load(doc, { basisTranscoder: transcoder });
    expect(full.materials[0].diffuseRoughnessTexture).toBe(0);
    expect(full.textures[0]?.colorSpace).toBe("linear");
    fallback.dispose();
    full.dispose();
  });
  it("refuses extensionsRequired without a transcoder and accepts it with one", async () => {
    const required = basisDocument((c) => {
      c["extensionsRequired"] = ["KHR_texture_basisu"];
    });
    await expectRefusal(load(required), /GltfLoaderOptions\.basisTranscoder/);
    const asset = await load(required, { basisTranscoder: transcoder });
    expect((asset.textures[0] as { format: string }).format).toBe(
      "bc7-rgba-unorm",
    );
  });

  it("refuses an extension with no source index and a texture with neither", async () => {
    await expectRefusal(
      load(
        basisDocument((c) => {
          c["textures"] = [{ extensions: { KHR_texture_basisu: {} } }];
        }),
      ),
      /source/,
    );
    await expectRefusal(
      load(
        basisDocument((c) => {
          c["textures"] = [{}];
        }),
      ),
      /without an image source/,
    );
  });

  const withKtx = (orientation: string | undefined, basisOnly = false) =>
    basisDocument((c) => {
      (c["images"] as { uri: string }[])[1].uri = dataUri(ktxFile(orientation));
      if (basisOnly) {
        c["textures"] = [
          { sampler: 0, extensions: { KHR_texture_basisu: { source: 1 } } },
        ];
      }
    });

  it("falls back to textures[i].source for a top-down (rd) KTX2", async () => {
    requests.length = 0;
    const asset = await load(withKtx("rd"), {
      basisTranscoder: transcoder,
      decodeTexture: fakeDecode,
    });
    expect(requests).toHaveLength(0);
    expect(asset.textures[0]).toMatchObject({ width: 1, height: 2 });
    expect(asset.materials[0].ignoredTextures).toEqual([]);
  });

  it("ignores a basisu-only rd texture with the orientation reason", async () => {
    requests.length = 0;
    const asset = await load(withKtx("rd", true), {
      basisTranscoder: transcoder,
    });
    expect(requests).toHaveLength(0);
    expect(asset.textures[0]).toBeNull();
    expect(asset.materials[0].baseColorTexture).toBeNull();
    expect(asset.materials[0].ignoredTextures).toEqual([
      expect.stringMatching(
        /baseColorTexture .*KHR_texture_basisu: KTX2 orientation 'rd' would sample mirrored; re-encode with rows bottom-up or set basisOrientation/,
      ),
    ]);
  });

  it("counts a missing KTXorientation key as rd", async () => {
    requests.length = 0;
    const asset = await load(withKtx(undefined, true), {
      basisTranscoder: transcoder,
    });
    expect(requests).toHaveLength(0);
    expect(asset.materials[0].ignoredTextures[0]).toMatch(/orientation 'rd'/);
  });

  it("routes an rd KTX2 when basisOrientation is 'trust'", async () => {
    requests.length = 0;
    const asset = await load(withKtx("rd", true), {
      basisTranscoder: transcoder,
      basisOrientation: "trust",
    });
    expect(requests).toHaveLength(1);
    expect(asset.textures[0]).toMatchObject({ format: "bc7-rgba-unorm" });
  });

  it("caps each transcode by maximumDecodedBytes and the document by maximumWorkingBytes", async () => {
    requests.length = 0;
    await load(basisDocument(), {
      basisTranscoder: transcoder,
      maximumDecodedBytes: 1000,
    });
    expect(requests[0]).toMatchObject({ maximumDecodedBytes: 1000 });
    // Two textures of 16 transcoded bytes each; the working budget admits one.
    const two = basisDocument((c) => {
      c["textures"] = [
        { sampler: 0, extensions: { KHR_texture_basisu: { source: 1 } } },
        { sampler: 0, extensions: { KHR_texture_basisu: { source: 1 } } },
      ];
      (c["materials"] as Record<string, unknown>[])[0] = {
        pbrMetallicRoughness: { baseColorTexture: { index: 0 } },
        emissiveTexture: { index: 1 },
      };
    });
    const big: BasisTranscoder = () => ({
      width: 4,
      height: 4,
      format: "bc7-rgba-unorm",
      colorSpace: "linear",
      levels: [new Uint8Array(40_000)],
    });
    await expectRefusal(
      load(two, { basisTranscoder: big, maximumWorkingBytes: 65_536 }),
      /transcoded textures exceed the working-memory budget/,
    );
    await load(two, { basisTranscoder: big, maximumWorkingBytes: 200_000 });
  });
});

describe("morph weights channel and target-count uniformity (wave 11)", () => {
  function morphDocument(options: {
    weights: number[];
    times?: number[];
    secondPrimitiveTargets?: number;
  }): Record<string, unknown> {
    const delta = new Float32Array(9).fill(1);
    const times = new Float32Array(options.times ?? [0, 1]);
    const weights = new Float32Array(options.weights);
    const { bytes, offsets } = pack(
      TRI_POSITIONS,
      TRI_INDICES,
      delta,
      times,
      weights,
    );
    const primitive = (targets: number): Record<string, unknown> => ({
      attributes: { POSITION: 0 },
      indices: 1,
      targets: Array.from({ length: targets }, () => ({ POSITION: 2 })),
    });
    const primitives = [primitive(2)];
    if (options.secondPrimitiveTargets !== undefined) {
      primitives.push(primitive(options.secondPrimitiveTargets));
    }
    return {
      asset: { version: "2.0" },
      buffers: [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }],
      bufferViews: [36, 6, 36, times.byteLength, weights.byteLength].map(
        (byteLength, i) => ({
          buffer: 0,
          byteOffset: offsets[i],
          byteLength,
        }),
      ),
      accessors: [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
        { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" },
        { bufferView: 2, componentType: 5126, count: 3, type: "VEC3" },
        {
          bufferView: 3,
          componentType: 5126,
          count: times.length,
          type: "SCALAR",
        },
        {
          bufferView: 4,
          componentType: 5126,
          count: weights.length,
          type: "SCALAR",
        },
      ],
      meshes: [{ primitives }],
      nodes: [{ mesh: 0 }],
      scenes: [{ nodes: [0] }],
      scene: 0,
      animations: [
        {
          samplers: [{ input: 3, output: 4 }],
          channels: [{ sampler: 0, target: { node: 0, path: "weights" } }],
        },
      ],
    };
  }

  it("accepts a whole 1..4 component weights channel and records the mesh target count", async () => {
    const asset = await load(morphDocument({ weights: [0, 0, 1, 1] }));
    expect(asset.meshes[0].morphTargetCount).toBe(2);
  });

  it("refuses a weights channel with a fractional per-key component count", async () => {
    await expectRefusal(
      load(morphDocument({ weights: [0, 0, 1, 1, 1] })),
      /weights channel carries 2\.5 values per key/,
    );
  });

  it("refuses a weights channel wider than the morph-target ceiling", async () => {
    await expectRefusal(
      load(morphDocument({ weights: new Array<number>(10).fill(0) })),
      /weights channel carries 5 values per key/,
    );
  });

  it("refuses primitives of one mesh with differing target counts", async () => {
    await expectRefusal(
      load(morphDocument({ weights: [0, 0, 1, 1], secondPrimitiveTargets: 1 })),
      /primitives\[1\]\.targets.*same targets\.length/,
    );
    const ok = await load(
      morphDocument({ weights: [0, 0, 1, 1], secondPrimitiveTargets: 2 }),
    );
    expect(ok.meshes[0].primitives).toHaveLength(2);
  });
});

describe("Draco route primitive-size and weight rules (wave 11)", () => {
  const EXT = "KHR_draco_mesh_compression";
  const doc = (mode: number, skinned: boolean): Record<string, unknown> => ({
    asset: { version: "2.0" },
    extensionsUsed: [EXT],
    buffers: [{ byteLength: 8, uri: dataUri(new Uint8Array(8)) }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 8 }],
    accessors: [
      { componentType: 5126, count: 3, type: "VEC3" },
      { componentType: 5126, count: 3, type: "VEC4" },
      { componentType: 5121, count: 3, type: "VEC4" },
      { componentType: 5123, count: 3, type: "SCALAR" },
    ],
    meshes: [
      {
        primitives: [
          {
            mode,
            ...(skinned ? {} : { indices: 3 }),
            attributes: skinned
              ? { POSITION: 0, WEIGHTS_0: 1, JOINTS_0: 2 }
              : { POSITION: 0 },
            extensions: {
              [EXT]: {
                bufferView: 0,
                attributes: skinned
                  ? { POSITION: 0, WEIGHTS_0: 1, JOINTS_0: 2 }
                  : { POSITION: 0 },
              },
            },
          },
        ],
      },
    ],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  });
  const stub = (extra: Record<string, unknown>) => () => ({
    vertexCount: 3,
    positions: new Float32Array(9),
    ...extra,
  });

  it("refuses an index count that is not a whole number of triangles", async () => {
    await expectRefusal(
      load(doc(4, false), {
        dracoDecoder: stub({ indices: new Uint16Array([0, 1, 2, 0]) }),
      }),
      /4 indices; triangles need a multiple of 3/,
    );
    await load(doc(4, false), {
      dracoDecoder: stub({ indices: new Uint16Array([0, 1, 2]) }),
    });
  });

  it("refuses an odd index count for lines", async () => {
    await expectRefusal(
      load(doc(1, false), {
        dracoDecoder: stub({ indices: new Uint16Array([0, 1, 2]) }),
      }),
      /3 indices; lines need a multiple of 2/,
    );
  });

  it("refuses a negative Draco weight", async () => {
    await expectRefusal(
      load(doc(4, true), {
        dracoDecoder: stub({
          joints: new Uint16Array(12),
          weights: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, -0.5, 0, 0, 0]),
        }),
      }),
      /negative weight/,
    );
  });
});

describe("KHR_lights_punctual validation", () => {
  it.each([
    [{ type: "area" }, /directional, point or spot/],
    [{ type: "point", color: [1, 2, 1] }, /linear RGB/],
    [{ type: "point", intensity: -1 }, /intensity/],
    [{ type: "point", range: 0 }, /range/],
    [{ type: "spot", spot: { outerConeAngle: 0 } }, /innerConeAngle/],
  ])("rejects invalid light definitions", async (light, message) => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (doc) => {
          doc["extensions"] = { KHR_lights_punctual: { lights: [light] } };
        }),
      ),
      message,
    );
  });
  it("refuses an invalid node light index", async () => {
    await expectRefusal(
      load(
        corrupt(triangleDocument(), (doc) => {
          doc["nodes"] = [
            { extensions: { KHR_lights_punctual: { light: 1 } } },
          ];
        }),
      ),
      /light/,
    );
  });
});

it("accepts required KHR_materials_unlit and rejects malformed extension payloads", async () => {
  const extension = "KHR_materials_unlit";
  const header = {
    asset: { version: "2.0" },
    extensionsUsed: [extension],
    extensionsRequired: [extension],
  };
  const asset = await load({
    ...header,
    materials: [{ extensions: { [extension]: {} } }, {}],
  });
  expect(asset.materials[0].unlit).toBe(true);
  expect(asset.materials[1].unlit).toBeUndefined();
  await expectRefusal(
    load({ ...header, materials: [{ extensions: { [extension]: false } }] }),
    /KHR_materials_unlit/,
  );
  asset.dispose();
});

it("converts glTF tangent handedness and rejects incomplete tangent frames", async () => {
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const tangents = new Float32Array([1, 0, 0, -1, 1, 0, 0, 1, 1, 0, 0, -1]);
  function document(normal = true, type = "VEC4") {
    const { bytes, offsets } = pack(TRI_POSITIONS, normals, tangents);
    return {
      asset: { version: "2.0" },
      buffers: [{ uri: dataUri(bytes), byteLength: bytes.byteLength }],
      bufferViews: [TRI_POSITIONS, normals, tangents].map((s, i) => ({
        buffer: 0,
        byteOffset: offsets[i],
        byteLength: s.byteLength,
      })),
      accessors: ["VEC3", "VEC3", type].map((t, i) => ({
        bufferView: i,
        componentType: 5126,
        type: t,
        count: 3,
      })),
      meshes: [
        {
          primitives: [
            {
              attributes: {
                POSITION: 0,
                ...(normal ? { NORMAL: 1 } : {}),
                TANGENT: 2,
              },
            },
          ],
        },
      ],
    };
  }
  const mesh = (await load(document())).meshes[0].primitives[0];
  expect(mesh.tangents).toEqual(
    new Float32Array([1, 0, 0, 1, 1, 0, 0, -1, 1, 0, 0, 1]),
  );
  await expectRefusal(load(document(false)), /require NORMAL/);
  await expectRefusal(load(document(true, "VEC3")), /FLOAT VEC4/);
  tangents[3] = 0;
  await expectRefusal(load(document()), /unit XYZ and W/);
});

it("uses a bump texture as the base normal input and gives an authored normal texture precedence", async () => {
  const name = "EXT_materials_bump";
  const parse = (
    extension: Record<string, unknown>,
    normalTexture?: { index: number; scale: number },
  ) =>
    load(
      corrupt(texturedDocument(), (doc) => {
        doc.extensionsRequired = doc.extensionsUsed = [name];
        doc.materials = [{ extensions: { [name]: extension }, normalTexture }];
      }),
      { decodeTexture: fakeDecode },
    );
  const bump = await parse({ bumpTexture: { index: 0 } });
  expect(bump.materials[0]).toMatchObject({
    heightMapped: true,
    normalScale: 1,
    normalTexture: 0,
  });
  expect(bump.ignored).toEqual([]);
  const normal = await parse(
    { bumpTexture: { index: 0 }, bumpFactor: 0.5 },
    { index: 0, scale: -1 },
  );
  expect(normal.materials[0].heightMapped).toBeUndefined();
  expect(normal.materials[0].normalScale).toBe(-1);
  expect(
    (await parse({ bumpFactor: 0 })).materials[0].normalTexture,
  ).toBeNull();
  await expect(parse({ bumpFactor: "bad" })).rejects.toThrow(/finite number/);
});

describe("KHR_materials_variants", () => {
  const key = "KHR_materials_variants";
  function documentFor(variants: unknown, mappings: unknown) {
    return {
      ...triangleDocument(),
      extensionsUsed: [key],
      extensions: { [key]: { variants } },
      materials: [{}],
      meshes: [
        {
          primitives: [
            {
              attributes: { POSITION: 0 },
              extensions: { [key]: { mappings } },
            },
          ],
        },
      ],
    };
  }
  const names = [{ name: "summer" }];
  const valid = { material: 0, variants: [0] };
  it.each([
    [[], [valid]],
    [[{}], [valid]],
    [[...names, ...names], [valid]],
    [names, []],
    [names, [valid, valid]],
    [names, [{ material: 0, variants: [] }]],
    [names, [{ material: 1, variants: [0] }]],
    [names, [{ material: 0, variants: [-1] }]],
    [names, [{ material: 0, variants: [0.5] }]],
    [names, [{ material: 0, variants: [1] }]],
  ])("rejects invalid variants or mappings %#", async (variants, mappings) => {
    await expectRefusal(
      load(documentFor(variants, mappings)),
      /KHR_materials_variants/,
    );
  });
  it("requires root metadata even when no primitive selects a variant", async () => {
    await expectRefusal(
      load({ ...triangleDocument(), extensionsRequired: [key] }),
      /KHR_materials_variants/,
    );
  });
});
