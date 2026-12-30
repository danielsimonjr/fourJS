/**
 * §78 assembly — `instantiateGltf` over the real parse tier (A-19,
 * 2026-08-29).
 *
 * Every asset here goes through `@fourjs/assets`' actual glTF loader, so the
 * suite proves the two tiers agree end to end: parse produces the records,
 * assembly produces live nodes, and §78's sharing sentence holds — geometry
 * and textures shared per asset, transforms and materials fresh per call.
 */

import {
  createGltfLoader,
  type FetchResponse,
  GltfAsset,
} from "@fourjs/assets";
import { AnimationMixer } from "@fourjs/animation";
import { resetDevWarnings } from "@fourjs/core";
import { createPickRay } from "@fourjs/input";
import { Frustum, Matrix4, Vector3 } from "@fourjs/math";
import { StandardMaterial, liveMaterialCount } from "@fourjs/materials";
import { boxGeometry, liveGeometryCount } from "@fourjs/geometry";
import { Mesh, Texture, liveTextureCount } from "@fourjs/render";
import {
  Bone,
  Group,
  MorphWeights,
  OrthographicCamera,
  PerspectiveCamera,
  createFullscreenViewport,
  PointLight,
  DirectionalLight,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Application, instantiateGltf } from "../src/index.js";

function liveResources() {
  return [liveGeometryCount(), liveMaterialCount(), liveTextureCount()];
}

function b64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

function dataUri(bytes: Uint8Array): string {
  return `data:application/octet-stream;base64,${b64(bytes)}`;
}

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

/** Loads a document through the real parse tier. */
function parse(
  document: unknown,
  decodeTexture?: (data: ArrayBuffer) => {
    width: number;
    height: number;
    data: Uint8Array;
  },
): Promise<GltfAsset> {
  return createGltfLoader({ decodeTexture }).load(
    jsonResponse(document),
    "/model.gltf",
  );
}

const TRI_POSITIONS = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
const TRI_INDICES = new Uint16Array([0, 1, 2]);

/** A one-triangle document; `edit` mutates before parse. */
function triangleDocument(
  edit?: (copy: Record<string, unknown>) => void,
): Record<string, unknown> {
  const { bytes, offsets } = pack(TRI_POSITIONS, TRI_INDICES);
  const document: Record<string, unknown> = {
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
  edit?.(document);
  return document;
}

/** A two-bone skinned document with one rotation clip (the assets fixture). */
function skinnedDocument(
  edit?: (copy: Record<string, unknown>) => void,
): Record<string, unknown> {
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
  const parts = [positions, joints, weights, indices, binds, times, rotations];
  const document: Record<string, unknown> = {
    asset: { version: "2.0" },
    buffers: [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }],
    bufferViews: parts.map((part, i) => ({
      buffer: 0,
      byteOffset: offsets[i],
      byteLength: part.byteLength,
    })),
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
  edit?.(document);
  return document;
}

beforeEach(() => {
  resetDevWarnings();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("instantiateGltf: nodes and scenes", () => {
  it("builds the default scene, nodes, transforms, and names", async () => {
    const asset = await parse(
      triangleDocument((c) => {
        c["nodes"] = [
          {
            mesh: 0,
            name: "tri",
            translation: [1, 2, 3],
            rotation: [0, 0, 0.6, 0.8],
            scale: [2, 2, 2],
            children: [1],
          },
          { name: "empty" },
        ];
      }),
    );
    const instance = instantiateGltf(asset);
    expect(instance.scene).toBe(instance.scenes[0]);
    expect(instance.nodes).toHaveLength(2);
    const [tri, empty] = instance.nodes;
    expect(tri).toBeInstanceOf(Mesh);
    expect(tri.name).toBe("tri");
    expect(tri.transform.position.y).toBe(2);
    expect(tri.transform.rotation.w).toBe(0.8);
    expect(tri.transform.scale.x).toBe(2);
    expect(empty).toBeInstanceOf(Group);
    expect(empty.parent).toBe(tri);
    expect(tri.parent).toBe(instance.scene);
  });

  it("isolates optional node extensions between live instances and the parsed asset", async () => {
    const asset = await parse(
      triangleDocument((doc) => {
        doc["nodes"] = [
          { mesh: 0, extensions: { VENDOR_sensor: { ports: [1, 2] } } },
        ];
        doc["extensionsUsed"] = ["VENDOR_sensor"];
      }),
    );
    const first = instantiateGltf(asset).nodes[0],
      second = instantiateGltf(asset).nodes[0];
    const metadata = first.metadata.gltfExtensions as {
      VENDOR_sensor: { ports: number[] };
    };
    metadata.VENDOR_sensor.ports.push(3);
    expect(second.metadata.gltfExtensions).toEqual({
      VENDOR_sensor: { ports: [1, 2] },
    });
    expect(asset.nodes[0].customExtensions).toEqual(
      second.metadata.gltfExtensions,
    );
  });

  it("reports null when the file has no default scene", async () => {
    const asset = await parse(triangleDocument((c) => delete c["scene"]));
    expect(instantiateGltf(asset).scene).toBeNull();
  });

  it("decomposes a matrix-form node", async () => {
    const asset = await parse(
      triangleDocument((c) => {
        c["nodes"] = [
          {
            mesh: 0,
            matrix: [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 5, 6, 7, 1],
          },
        ];
      }),
    );
    const [node] = instantiateGltf(asset).nodes;
    expect(node.transform.position.x).toBe(5);
    expect(node.transform.position.z).toBe(7);
    expect(node.transform.scale.y).toBeCloseTo(2, 12);
  });

  it("builds a Group with one Mesh child per primitive for a multi-primitive mesh", async () => {
    const asset = await parse(
      triangleDocument((c) => {
        const meshes = c["meshes"] as { primitives: unknown[] }[];
        const primitive = meshes[0].primitives[0];
        meshes[0].primitives = [primitive, primitive];
      }),
    );
    const [node] = instantiateGltf(asset).nodes;
    expect(node).toBeInstanceOf(Group);
    expect(node.children).toHaveLength(2);
    expect(node.children[0]).toBeInstanceOf(Mesh);
  });

  it("refuses a disposed asset (§83)", async () => {
    const asset = await parse(triangleDocument());
    asset.dispose();
    expect(() => instantiateGltf(asset)).toThrowError(/disposed/);
  });
});

describe("instantiateGltf: §78's sharing sentence", () => {
  it("shares geometry and clips across instantiations, never transforms or materials", async () => {
    const asset = await parse(skinnedDocument());
    const before = liveResources();
    const first = instantiateGltf(asset);
    const second = instantiateGltf(asset);

    const firstMesh = first.nodes[0] as Mesh<StandardMaterial>;
    const secondMesh = second.nodes[0] as Mesh<StandardMaterial>;
    // Immutable content is shared (one WeakMap entry per asset)…
    expect(firstMesh.bindGeometry).toBe(secondMesh.bindGeometry);
    expect(firstMesh.geometry).not.toBe(secondMesh.geometry);
    expect(first.animations[0]).toBe(second.animations[0]);
    // …while transforms and materials are per-instance.
    expect(firstMesh.material).not.toBe(secondMesh.material);
    first.nodes[2].transform.position.x = 9;
    expect(second.nodes[2].transform.position.x).toBe(0);
    const geometry = firstMesh.geometry;
    first.dispose();
    expect(geometry.disposed).toBe(true);
    expect(secondMesh.bindGeometry.disposed).toBe(false);
    expect(secondMesh.geometry.disposed).toBe(false);
    second.dispose();
    expect(liveResources()).toEqual(before);
    asset.dispose();
  });

  it("preserves replacement resources and releases failed assemblies without invalidating siblings", async () => {
    const asset = await parse(
      triangleDocument((doc) => {
        doc.scenes = [{ nodes: [0] }, { nodes: [0] }];
      }),
    );
    const before = liveResources();
    const reject = () => instantiateGltf(asset, { maximumSceneCopies: 0 });
    expect(reject).toThrow(/maximumSceneCopies/);
    expect(liveResources()).toEqual(before);
    const instance = instantiateGltf(asset);
    const mesh = instance.nodes[0] as Mesh<StandardMaterial>;
    const active = liveResources();
    expect(reject).toThrow(/maximumSceneCopies/);
    expect(liveResources()).toEqual(active);
    const { geometry, material } = mesh;
    expect(geometry.disposed).toBe(false);
    const external = boxGeometry();
    const replacement = new StandardMaterial();
    mesh.geometry = external;
    mesh.material = replacement;
    instance.dispose();
    instance.dispose();
    expect(() => instance.selectMaterialVariant(null)).toThrow(/disposed/);
    expect(geometry.disposed).toBe(true);
    expect(material.disposed).toBe(true);
    expect(external.disposed).toBe(false);
    expect(replacement.disposed).toBe(false);
    external.dispose();
    replacement.dispose();
    expect(liveResources()).toEqual(before);
    asset.dispose();
  });
});

describe("instantiateGltf: materials and textures", () => {
  it("maps factors onto StandardMaterial and shares the default material within a call", async () => {
    const asset = await parse(
      triangleDocument((c) => {
        c["materials"] = [
          {
            alphaMode: "BLEND",
            emissiveFactor: [0.1, 0.2, 0.3],
            pbrMetallicRoughness: {
              baseColorFactor: [1, 0.5, 0.25, 0.5],
              metallicFactor: 0.75,
              roughnessFactor: 0.25,
            },
          },
        ];
        const meshes = c["meshes"] as {
          primitives: Record<string, unknown>[];
        }[];
        const withMaterial = { ...meshes[0].primitives[0], material: 0 };
        const bare = { ...meshes[0].primitives[0] };
        meshes[0].primitives = [withMaterial, bare, { ...bare }];
      }),
    );
    const instance = instantiateGltf(asset);
    const material = instance.materials[0];
    expect(material).toBeInstanceOf(StandardMaterial);
    expect(material.vertexColors).toBe(true);
    expect([...material.baseColor]).toEqual([1, 0.5, 0.25, 0.5]);
    expect(material.metalness).toBe(0.75);
    expect(material.roughness).toBe(0.25);
    expect([...material.emissive]).toEqual([0.1, 0.2, 0.3]);
    expect(material.transparent).toBe(true);

    const group = instance.nodes[0];
    const meshes = group.children as Mesh<StandardMaterial>[];
    expect(meshes[0].material).toBe(material);
    // glTF's own default material: white, metallic 1, roughness 1 — one
    // instance per call, shared by every material-less primitive.
    expect(meshes[1].material.vertexColors).toBe(true);
    expect(meshes[1].material.metalness).toBe(1);
    expect(meshes[1].material).toBe(meshes[2].material);
    expect(meshes[1].material).not.toBe(material);
  });

  it("shares a masked material across primitives with and without normalized COLOR_0", async () => {
    const colors = new Uint8Array([
      255, 0, 0, 0, 0, 255, 0, 128, 0, 0, 255, 255,
    ]);
    const document = triangleDocument((gltf) => {
      (gltf["buffers"] as unknown[]).push({
        byteLength: colors.length,
        uri: dataUri(colors),
      });
      (gltf["bufferViews"] as unknown[]).push({
        buffer: 1,
        byteLength: colors.length,
      });
      (gltf["accessors"] as unknown[]).push({
        bufferView: 2,
        componentType: 5121,
        normalized: true,
        count: 3,
        type: "VEC4",
      });
      gltf["materials"] = [{ alphaMode: "MASK", alphaCutoff: 0.25 }];
      gltf["meshes"] = [
        {
          primitives: [
            {
              attributes: { POSITION: 0, COLOR_0: 2 },
              indices: 1,
              material: 0,
            },
            { attributes: { POSITION: 0 }, indices: 1, material: 0 },
          ],
        },
      ];
    });
    const [colored, plain] = instantiateGltf(await parse(document)).nodes[0]
      .children as Mesh<StandardMaterial>[];
    expect(colored.material).toBe(plain.material);
    expect(colored.material.vertexColors).toBe(true);
    expect(colored.material.alphaCutoff).toBe(0.25);
    expect(colored.geometry.colors).toEqual(
      Float32Array.from(colors, (component) => component / 255),
    );
    expect(plain.geometry.colors).toBeUndefined();
  });

  it("wraps a decoded texture once per asset and hands it to map", async () => {
    const encoded = new Uint8Array([1, 1, 9, 9, 9, 255]);
    const document = triangleDocument((c) => {
      c["images"] = [{ uri: `data:image/png;base64,${b64(encoded)}` }];
      c["textures"] = [{ source: 0 }];
      c["materials"] = [
        { pbrMetallicRoughness: { baseColorTexture: { index: 0 } } },
      ];
      const meshes = c["meshes"] as {
        primitives: { material?: number }[];
      }[];
      meshes[0].primitives[0].material = 0;
    });
    const asset = await parse(document, (data) => {
      const bytes = new Uint8Array(data);
      return { width: bytes[0], height: bytes[1], data: bytes.slice(2) };
    });
    const before = liveResources();
    const first = instantiateGltf(asset);
    const second = instantiateGltf(asset);
    expect(first.materials[0].map).not.toBeNull();
    expect(first.materials[0].map).toBe(second.materials[0].map);
    expect(first.materials[0].map?.colorSpace).toBe("srgb");
    const texture = first.materials[0].map as Texture;
    const replacement = new Texture({
      width: 1,
      height: 1,
      data: new Uint8Array(4),
    });
    first.materials[0].map = replacement;
    first.dispose();
    first.dispose();
    expect(texture.disposed).toBe(false);
    expect(second.materials[0].disposed).toBe(false);
    second.dispose();
    expect(texture.disposed).toBe(true);
    expect(replacement.disposed).toBe(false);
    replacement.dispose();
    expect(liveResources()).toEqual(before);
    const fresh = instantiateGltf(asset);
    expect(fresh.materials[0].map).not.toBe(texture);
    expect((fresh.materials[0].map as Texture).disposed).toBe(false);
    fresh.dispose();
    expect(liveResources()).toEqual(before);
    asset.dispose();
  });

  it("hands a metallicRoughnessTexture to metalRoughnessMap as linear", async () => {
    const encoded = new Uint8Array([1, 1, 9, 9, 9, 255]);
    const document = triangleDocument((c) => {
      c["images"] = [{ uri: `data:image/png;base64,${b64(encoded)}` }];
      c["textures"] = [{ source: 0 }];
      c["materials"] = [
        { pbrMetallicRoughness: { metallicRoughnessTexture: { index: 0 } } },
      ];
      const meshes = c["meshes"] as {
        primitives: { material?: number }[];
      }[];
      meshes[0].primitives[0].material = 0;
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const asset = await parse(document, (data) => {
      const bytes = new Uint8Array(data);
      return { width: bytes[0], height: bytes[1], data: bytes.slice(2) };
    });
    warn.mockClear();
    const instance = instantiateGltf(asset);
    expect(instance.materials[0].metalRoughnessMap).not.toBeNull();
    expect(instance.materials[0].metalRoughnessMap?.colorSpace).toBe("linear");
    expect(instance.materials[0].map).toBeNull();
    expect(
      warn.mock.calls.map((call) => String(call[0])).join("\n"),
    ).not.toMatch(/metallicRoughnessTexture/);
    warn.mockRestore();
  });

  it("hands an emissiveTexture to emissiveMap as sRGB", async () => {
    const encoded = new Uint8Array([1, 1, 9, 9, 9, 255]);
    const document = triangleDocument((c) => {
      c["images"] = [{ uri: `data:image/png;base64,${b64(encoded)}` }];
      c["textures"] = [{ source: 0 }];
      c["materials"] = [{ emissiveTexture: { index: 0 } }];
      const meshes = c["meshes"] as {
        primitives: { material?: number }[];
      }[];
      meshes[0].primitives[0].material = 0;
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const asset = await parse(document, (data) => {
      const bytes = new Uint8Array(data);
      return { width: bytes[0], height: bytes[1], data: bytes.slice(2) };
    });
    warn.mockClear();
    const instance = instantiateGltf(asset);
    expect(instance.materials[0].emissiveMap).not.toBeNull();
    expect(instance.materials[0].emissiveMap?.colorSpace).toBe("srgb");
    expect(instance.materials[0].map).toBeNull();
    expect(
      warn.mock.calls.map((call) => String(call[0])).join("\n"),
    ).not.toMatch(/emissiveTexture/);
    warn.mockRestore();
  });

  it("converts transformed glTF UVs to bottom-left sampling while sharing texture storage", async () => {
    const encoded = new Uint8Array([1, 1, 255, 255, 255, 255]);
    const document = triangleDocument((c) => {
      c["images"] = [{ uri: `data:image/png;base64,${b64(encoded)}` }];
      c["textures"] = [{ source: 0 }];
      c["materials"] = [
        {
          pbrMetallicRoughness: {
            baseColorTexture: {
              index: 0,
              extensions: {
                KHR_texture_transform: {
                  offset: [0.1, 0.2],
                  scale: [2, 3],
                  rotation: Math.PI / 2,
                },
              },
            },
          },
          emissiveTexture: { index: 0 },
        },
      ];
    });
    const asset = await parse(document, (data) => {
      const bytes = new Uint8Array(data);
      return { width: bytes[0], height: bytes[1], data: bytes.slice(2) };
    });
    const first = instantiateGltf(asset).materials[0];
    const second = instantiateGltf(asset).materials[0];
    expect(first.map).toBe(first.emissiveMap);
    expect(first.map).toBe(second.map);
    const rows = first.textureTransformRows!;
    // glTF (0.25,0.75) -> (-2.15,0.7); the loader flips V on both sides.
    const u = 0.25,
      v = 0.25;
    expect(u + rows[0] * u + rows[1] * v + rows[2]).toBeCloseTo(-2.15);
    expect(v + rows[4] * u + rows[5] * v + rows[6]).toBeCloseTo(0.3);
    expect(rows.slice(16, 24).every((value) => value === 0)).toBe(true);
    first.setTextureTransform("map", null);
    expect(second.textureTransformRows).not.toBeNull();
  });

  it("shares linear clearcoat, specular intensity, normal and occlusion maps across the material", async () => {
    const encoded = new Uint8Array([1, 1, 128, 128, 255, 255]);
    const document = triangleDocument((c) => {
      c["images"] = [{ uri: `data:image/png;base64,${b64(encoded)}` }];
      c["textures"] = [{ source: 0 }, { source: 0 }];
      c["materials"] = [
        {
          normalTexture: { index: 0, scale: 0.5 },
          occlusionTexture: { index: 0, strength: 0.25 },
          extensions: {
            KHR_materials_diffuse_transmission: {
              diffuseTransmissionFactor: 0.3,
              diffuseTransmissionColorFactor: [1, 0.2, 0.1],
              diffuseTransmissionTexture: { index: 0 },
              diffuseTransmissionColorTexture: { index: 1 },
            },
            KHR_materials_volume: {
              thicknessFactor: 0.32,
              thicknessTexture: { index: 0 },
              attenuationColor: [0.5, 1, 0.25],
              attenuationDistance: 4,
            },
            KHR_materials_transmission: {
              transmissionFactor: 0.8,
              transmissionTexture: { index: 0 },
            },
            KHR_materials_anisotropy: {
              anisotropyStrength: 0.6,
              anisotropyRotation: 0.4,
              anisotropyTexture: { index: 0 },
            },
            KHR_materials_iridescence: {
              iridescenceFactor: 0.7,
              iridescenceTexture: { index: 0 },
              iridescenceThicknessTexture: { index: 0 },
            },
            KHR_materials_specular: { specularTexture: { index: 0 } },
            KHR_materials_sheen: {
              sheenColorFactor: [1, 0, 0],
              sheenRoughnessFactor: 0.7,
              sheenColorTexture: { index: 1 },
              sheenRoughnessTexture: { index: 0 },
            },
            KHR_materials_clearcoat: {
              clearcoatFactor: 0.8,
              clearcoatRoughnessFactor: 0.4,
              clearcoatTexture: { index: 0 },
              clearcoatRoughnessTexture: { index: 0 },
              clearcoatNormalTexture: { index: 0, scale: 0.75 },
            },
          },
        },
      ];
    });
    const asset = await parse(document, (data) => {
      const bytes = new Uint8Array(data);
      return { width: bytes[0], height: bytes[1], data: bytes.slice(2) };
    });
    const instance = instantiateGltf(asset);
    const m = instance.materials[0];
    expect(m.anisotropyRotation).toBe(-0.4);
    expect(m.anisotropyMap).toBe(m.normalMap);
    expect(m.iridescence).toBe(0.7);
    expect(m.iridescenceThicknessRange).toEqual([100, 400]);
    expect(m.diffuseTransmission).toBe(0.3);
    expect(m.diffuseTransmissionColor).toEqual([1, 0.2, 0.1]);
    expect(m.diffuseTransmissionMap).toBe(m.normalMap);
    expect(m.diffuseTransmissionColorMap).toBe(m.sheenColorMap);
    expect(m.thickness).toBe(0.32);
    expect(m.attenuationDistance).toBe(4);
    expect(m.attenuationColor).toEqual([0.5, 1, 0.25]);
    expect(m.transmission).toBe(0.8);
    expect(m.sheenColorMap?.colorSpace).toBe("srgb");
    expect(m.sheenColor).toEqual([1, 0, 0]);
    expect(m.sheenRoughness).toBe(0.7);
    expect(m.clearcoat).toBe(0.8);
    expect(m.clearcoatRoughness).toBe(0.4);
    expect(m.clearcoatNormalScale).toBe(0.75);
    expect(m.normalMapFlipY).toBe(true);
    expect(m.clearcoatNormalMapFlipY).toBe(true);
    for (const map of [
      m.transmissionMap,
      m.thicknessMap,
      m.iridescenceMap,
      m.iridescenceThicknessMap,
      m.sheenRoughnessMap,
      m.clearcoatMap,
      m.clearcoatRoughnessMap,
      m.clearcoatNormalMap,
      m.specularIntensityMap,
    ])
      expect(map).toBe(m.normalMap);
    expect(instance.materials[0].normalScale).toBe(0.5);
    expect(instance.materials[0].occlusionStrength).toBe(0.25);
    expect(instance.materials[0].normalMap?.colorSpace).toBe("linear");
    expect(instance.materials[0].occlusionMap).toBe(
      instance.materials[0].normalMap,
    );
  });
});

describe("instantiateGltf: skins (§54)", () => {
  it("builds Bones, one Skeleton per instantiation, and unculled skinned meshes", async () => {
    const asset = await parse(skinnedDocument());
    const instance = instantiateGltf(asset);
    const [column, root, elbow] = instance.nodes;
    expect(column).toBeInstanceOf(Mesh);
    expect(root).toBeInstanceOf(Bone);
    expect(elbow).toBeInstanceOf(Bone);
    expect(elbow.parent).toBe(root);

    const mesh = column as Mesh<StandardMaterial>;
    const skeleton = mesh.skeleton;
    expect(skeleton?.bones).toEqual([root, elbow]);
    expect(skeleton?.inverseBindMatrices[16 + 13]).toBe(-1);
    expect(mesh.frustumCulled).toBe(false);

    const second = instantiateGltf(asset);
    expect((second.nodes[0] as Mesh<StandardMaterial>).skeleton).not.toBe(
      skeleton,
    );
  });

  it("binds shared skinned meshes to each scene's own animated joints", async () => {
    const asset = await parse(
      skinnedDocument((doc) => {
        doc["scenes"] = [{ nodes: [0, 1] }, { nodes: [1, 0] }];
        doc["scene"] = 1;
      }),
    );
    const instance = instantiateGltf(asset);
    const first = instance.getSceneAnimationTarget(0),
      second = instance.getSceneAnimationTarget(1);
    const a = first.nodes[0] as Mesh<StandardMaterial>,
      b = second.nodes[0] as Mesh<StandardMaterial>;
    expect(a.bindGeometry).toBe(b.bindGeometry);
    expect(a.material).toBe(b.material);
    expect(a.skeleton?.bones[1]).toBe(first.nodes[2]);
    expect(b.skeleton?.bones[1]).toBe(second.nodes[2]);
    const mixer = new AnimationMixer(first);
    mixer.play(instance.animations[0]);
    mixer.advance(1);
    expect(first.nodes[2].transform.rotation.z).toBeCloseTo(Math.SQRT1_2);
    expect(second.nodes[2].transform.rotation.z).toBe(0);
    asset.dispose();
  });

  it("defaults missing inverse binds to the identity", async () => {
    const asset = await parse(
      skinnedDocument((c) => {
        const skins = c["skins"] as Record<string, unknown>[];
        delete skins[0]["inverseBindMatrices"];
      }),
    );
    const mesh = instantiateGltf(asset).nodes[0] as Mesh<StandardMaterial>;
    expect(mesh.skeleton?.inverseBindMatrices[0]).toBe(1);
    expect(mesh.skeleton?.inverseBindMatrices[16 + 13]).toBe(0);
  });

  it("hangs a joint node's mesh under the Bone", async () => {
    const asset = await parse(
      skinnedDocument((c) => {
        // The elbow joint itself carries the (unskinned) triangle mesh.
        const { bytes, offsets } = pack(TRI_POSITIONS, TRI_INDICES);
        (c["buffers"] as unknown[])[1] = {
          byteLength: bytes.byteLength,
          uri: dataUri(bytes),
        };
        (c["bufferViews"] as unknown[]).push(
          { buffer: 1, byteOffset: offsets[0], byteLength: 36 },
          { buffer: 1, byteOffset: offsets[1], byteLength: 6 },
        );
        (c["accessors"] as unknown[]).push(
          { bufferView: 7, componentType: 5126, count: 3, type: "VEC3" },
          { bufferView: 8, componentType: 5123, count: 3, type: "SCALAR" },
        );
        (c["meshes"] as unknown[]).push({
          primitives: [{ attributes: { POSITION: 7 }, indices: 8 }],
        });
        const nodes = c["nodes"] as Record<string, unknown>[];
        nodes[2]["mesh"] = 1;
      }),
    );
    const elbow = instantiateGltf(asset).nodes[2];
    expect(elbow).toBeInstanceOf(Bone);
    expect(elbow.children).toHaveLength(1);
    expect(elbow.children[0]).toBeInstanceOf(Mesh);
  });

  it("applies animated morph displacements in bind space before the elbow rotates", async () => {
    const asset = await parse(
      skinnedDocument((doc) => {
        const delta = new Float32Array([0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0]);
        const { bytes, offsets } = pack(delta, new Float32Array([0, 1]));
        (doc["buffers"] as unknown[]).push({
          byteLength: bytes.length,
          uri: dataUri(bytes),
        });
        (doc["bufferViews"] as unknown[]).push(
          { buffer: 1, byteOffset: offsets[0], byteLength: delta.byteLength },
          { buffer: 1, byteOffset: offsets[1], byteLength: 8 },
        );
        (doc["accessors"] as unknown[]).push(
          { bufferView: 7, componentType: 5126, count: 4, type: "VEC3" },
          { bufferView: 8, componentType: 5126, count: 2, type: "SCALAR" },
        );
        const [mesh] = doc["meshes"] as {
          primitives: Record<string, unknown>[];
          weights?: number[];
        }[];
        mesh.weights = [0];
        mesh.primitives[0]["targets"] = [{ POSITION: 7 }];
        const [clip] = doc["animations"] as {
          channels: unknown[];
          samplers: unknown[];
        }[];
        clip.samplers.push({ input: 5, output: 8, interpolation: "LINEAR" });
        clip.channels.push({
          sampler: 1,
          target: { node: 0, path: "weights" },
        });
      }),
    );
    const instance = instantiateGltf(asset);
    const mesh = instance.nodes[0] as Mesh<StandardMaterial>;
    const bind = mesh.bindGeometry;
    const mixer = new AnimationMixer(instance);
    mixer.play(instance.animations[0]);
    mixer.advance(1);
    expect(mesh.morphTargetWeights?.[0]).toBe(1);
    const vertex = mesh.geometry.positions.subarray(6, 9);
    expect(vertex[0]).toBeCloseTo(-1);
    expect(vertex[1]).toBeCloseTo(1.5);
    expect(vertex[2]).toBe(0);
    expect(Array.from(bind.positions.subarray(6, 9))).toEqual([0.5, 1, 0]);
    expect(mesh.geometry.positions1).toBeUndefined();
  });

  it("draws a 49-joint PBR skin through native CPU deformation", async () => {
    const jointCount = 49;
    const nodes: Record<string, unknown>[] = [{ mesh: 0, skin: 0 }];
    for (let i = 0; i < jointCount; i += 1) {
      nodes.push({});
    }
    const asset = await parse(
      skinnedDocument((c) => {
        const skins = c["skins"] as Record<string, unknown>[];
        skins[0]["joints"] = Array.from(
          { length: jointCount },
          (_, i) => i + 1,
        );
        delete skins[0]["inverseBindMatrices"];
        c["nodes"] = nodes;
        c["scenes"] = [{ nodes: [0] }];
      }),
    );
    const mesh = instantiateGltf(asset).nodes[0] as Mesh<StandardMaterial>;
    expect(mesh.skinningMode).toBe("cpu");
    expect(mesh.skeleton?.jointCount).toBe(jointCount);
    expect(mesh.geometry).not.toBe(mesh.bindGeometry);
    expect(mesh.geometry.positions).toEqual(mesh.bindGeometry.positions);
  });
});

describe("instantiateGltf: animations (§17, RFC 0003)", () => {
  it("plays a loaded rotation clip onto the instance through the mixer", async () => {
    const asset = await parse(skinnedDocument());
    const instance = instantiateGltf(asset);
    expect(instance.animations[0].name).toBe("bend");

    const elbow = instance.nodes[2];
    const mixer = new AnimationMixer(instance);
    mixer.play(instance.animations[0]);
    mixer.advance(1);
    expect(elbow.transform.rotation.z).toBeCloseTo(Math.SQRT1_2, 5);
    expect(elbow.transform.rotation.w).toBeCloseTo(Math.SQRT1_2, 5);
  });

  it("builds translation and scale tracks, and names unnamed clips by index", async () => {
    const asset = await parse(
      skinnedDocument((c) => {
        const animations = c["animations"] as Record<string, unknown>[];
        delete animations[0]["name"];
        // Reuse the VEC4 output shape for rotation, and add VEC3 channels
        // over a fresh sampler pair reusing the times accessor with the
        // positions accessor as output (4 keys? times has 2 — so build a
        // proper VEC3 output instead).
        const times = new Float32Array([0, 1]);
        const values = new Float32Array([0, 0, 0, 3, 0, 0]);
        const { bytes, offsets } = pack(times, values);
        (c["buffers"] as unknown[])[1] = {
          byteLength: bytes.byteLength,
          uri: dataUri(bytes),
        };
        (c["bufferViews"] as unknown[]).push(
          { buffer: 1, byteOffset: offsets[0], byteLength: times.byteLength },
          { buffer: 1, byteOffset: offsets[1], byteLength: values.byteLength },
        );
        (c["accessors"] as unknown[]).push(
          { bufferView: 7, componentType: 5126, count: 2, type: "SCALAR" },
          { bufferView: 8, componentType: 5126, count: 2, type: "VEC3" },
        );
        animations[0]["samplers"] = [
          { input: 5, output: 6, interpolation: "LINEAR" },
          { input: 7, output: 8, interpolation: "STEP" },
        ];
        animations[0]["channels"] = [
          { sampler: 0, target: { node: 2, path: "rotation" } },
          { sampler: 1, target: { node: 1, path: "translation" } },
          { sampler: 1, target: { node: 1, path: "scale" } },
        ];
      }),
    );
    const instance = instantiateGltf(asset);
    const clip = instance.animations[0];
    expect(clip.name).toBe("animation.0");
    expect(clip.tracks.map((track) => track.path)).toEqual([
      "nodes.2.transform.rotation",
      "nodes.1.transform.position",
      "nodes.1.transform.scale",
    ]);

    const mixer = new AnimationMixer(instance);
    mixer.play(clip);
    mixer.advance(1);
    expect(instance.nodes[1].transform.position.x).toBe(3);
    expect(instance.nodes[1].transform.scale.x).toBe(3);
  });
});

describe("glTF CUBICSPLINE playback", () => {
  it("unpacks per-key groups and samples all four paths over a two-second span", async () => {
    const times = new Float32Array([0, 2]);
    // For each key: incoming derivative, value, outgoing derivative.
    const trs = new Float32Array([
      0, 0, 0, 1, 2, 3, 4, 0, 0, 0, 2, 0, 3, 4, 5, 0, 0, 0,
    ]);
    const rotation = new Float32Array([
      0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, -1, 0, 0, 0, 0,
    ]);
    const weights = new Int8Array([0, 0, 0, 127, 127, 0, 0, 127, 127, 0, 0, 0]);
    const parts = [TRI_POSITIONS, times, trs, rotation, weights];
    const { bytes, offsets } = pack(...parts);
    const asset = await parse({
      asset: { version: "2.0" },
      buffers: [{ byteLength: bytes.byteLength, uri: dataUri(bytes) }],
      bufferViews: parts.map((data, i) => ({
        buffer: 0,
        byteOffset: offsets[i],
        byteLength: data.byteLength,
      })),
      accessors: [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
        { bufferView: 1, componentType: 5126, count: 2, type: "SCALAR" },
        { bufferView: 2, componentType: 5126, count: 6, type: "VEC3" },
        { bufferView: 3, componentType: 5126, count: 6, type: "VEC4" },
        {
          bufferView: 4,
          componentType: 5120,
          normalized: true,
          count: 12,
          type: "SCALAR",
        },
      ],
      meshes: [
        {
          primitives: [
            {
              attributes: { POSITION: 0 },
              targets: [{ POSITION: 0 }, { POSITION: 0 }],
            },
          ],
        },
      ],
      nodes: [{ mesh: 0 }],
      scenes: [{ nodes: [0] }],
      scene: 0,
      animations: [
        {
          samplers: [2, 3, 4].map((output) => ({
            input: 1,
            output,
            interpolation: "CUBICSPLINE",
          })),
          channels: [
            { sampler: 0, target: { node: 0, path: "translation" } },
            { sampler: 0, target: { node: 0, path: "scale" } },
            { sampler: 1, target: { node: 0, path: "rotation" } },
            { sampler: 2, target: { node: 0, path: "weights" } },
          ],
        },
      ],
    });
    const instance = instantiateGltf(asset);
    const mixer = new AnimationMixer(instance);
    mixer.play(instance.animations[0]);
    mixer.advance(1);
    const { position, scale, rotation: q } = instance.nodes[0].transform;
    expect([position.x, position.y, position.z]).toEqual([3, 2.5, 4]);
    expect([scale.x, scale.y, scale.z]).toEqual([3, 2.5, 4]);
    expect([q.x, q.y, q.z, q.w]).toEqual([0, 0, 1, 0]);
    expect(Array.from(instance.morphWeights[0]!)).toEqual([0.75, 0.25]);
  });
});

describe("instantiateGltf: one-target morph (RFC 0003 WP-SK.4)", () => {
  it("builds positions1 and attaches MorphWeights, preferring node weights", async () => {
    const deltas = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]);
    const { bytes, offsets } = pack(TRI_POSITIONS, TRI_INDICES, deltas);
    const asset = await parse({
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
    const mesh = instantiateGltf(asset).nodes[0] as Mesh;
    expect(Array.from(mesh.bindGeometry.positions1 ?? [])).toEqual([
      0, 1, 0, 1, 1, 0, 0, 2, 0,
    ]);
    const weights = mesh.getComponent(MorphWeights);
    expect(weights).toBeDefined();
    expect(Array.from(weights!.weights)).toEqual([0.25]);
    expect(mesh.morphTargetWeights).toBe(weights!.weights);
  });
});

describe("instantiateGltf: weights animation channels (RFC 0003 residue)", () => {
  const DELTA = [0, 1, 0, 0, 1, 0, 0, 1, 0];

  async function fourTargetAsset(): Promise<GltfAsset> {
    const target = new Float32Array(DELTA);
    const { bytes, offsets } = pack(TRI_POSITIONS, TRI_INDICES, target);
    return parse({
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
    });
  }

  /** Re-wraps a parsed asset with a hand-built weights channel. */
  function withChannel(
    base: GltfAsset,
    values: number[],
    interpolation: "linear" | "step" = "linear",
  ): GltfAsset {
    return new GltfAsset({
      url: base.url,
      meshes: base.meshes,
      materials: base.materials,
      textures: base.textures,
      nodes: base.nodes,
      scenes: base.scenes,
      defaultScene: base.defaultScene,
      skins: base.skins,
      ignored: base.ignored,
      animations: [
        {
          name: "morph",
          channels: [
            {
              node: 0,
              path: "weights" as const,
              interpolation,
              times: new Float32Array([0, 1]),
              values: new Float32Array(values),
            },
          ],
        },
      ],
    });
  }

  it("binds one scalar track per target and drives MorphWeights", async () => {
    const asset = withChannel(
      await fourTargetAsset(),
      [0, 0, 0, 0, 1, 0.5, 0.25, 0],
    );
    const instance = instantiateGltf(asset);
    const clip = instance.animations[0];
    expect(clip.tracks.map((track) => track.path)).toEqual([
      "morphWeights.0.0",
      "morphWeights.0.1",
      "morphWeights.0.2",
      "morphWeights.0.3",
    ]);
    const mesh = instance.nodes[0] as Mesh;
    const weights = mesh.getComponent(MorphWeights)!;
    expect(instance.morphWeights[0]).toBe(weights.weights);

    const mixer = new AnimationMixer(instance);
    mixer.play(clip);
    mixer.advance(0.5);
    expect(weights.weights[0]).toBeCloseTo(0.5, 5);
    expect(weights.weights[1]).toBeCloseTo(0.25, 5);
    expect(weights.weights[2]).toBeCloseTo(0.125, 5);
    expect(weights.weights[3]).toBe(0);
    expect(mesh.morphTargetWeights).toBe(weights.weights);
    expect(mesh.morphTargetWeights![0]).toBeCloseTo(0.5, 5);
  });

  it("sizes the shared weights array from the mesh's uniform target count", async () => {
    const base = await fourTargetAsset();
    expect(base.meshes[0].morphTargetCount).toBe(4);
    expect(instantiateGltf(base).morphWeights[0]).toHaveLength(4);
    const shrunk = new GltfAsset({
      url: base.url,
      meshes: base.meshes.map((mesh) => ({ ...mesh, morphTargetCount: 3 })),
      materials: base.materials,
      textures: base.textures,
      nodes: base.nodes,
      scenes: base.scenes,
      defaultScene: base.defaultScene,
      skins: base.skins,
      ignored: base.ignored,
      animations: [],
    });
    expect(instantiateGltf(shrunk).morphWeights[0]).toHaveLength(3);
  });

  it("steps when the sampler is STEP", async () => {
    const asset = withChannel(
      await fourTargetAsset(),
      [0, 0, 0, 0, 1, 1, 1, 1],
      "step",
    );
    const instance = instantiateGltf(asset);
    const mixer = new AnimationMixer(instance);
    mixer.play(instance.animations[0]);
    mixer.advance(0.5);
    expect(instance.morphWeights[0]![0]).toBe(0);
  });

  it("refuses a channel whose width differs from the target count", async () => {
    const asset = withChannel(await fourTargetAsset(), [0, 0, 0, 1, 1, 1]);
    expect(() => instantiateGltf(asset)).toThrow(/3 values per key/);
  });

  it("drives MorphWeights from a weights channel parsed by the real loader", async () => {
    const target = new Float32Array(DELTA);
    const times = new Float32Array([0, 1]);
    const keys = new Float32Array([0, 0, 0, 0, 1, 0.5, 0.25, 0]);
    const { bytes, offsets } = pack(
      TRI_POSITIONS,
      TRI_INDICES,
      target,
      times,
      keys,
    );
    const asset = await parse({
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
          name: "morph",
          samplers: [{ input: 3, output: 4 }],
          channels: [{ sampler: 0, target: { node: 0, path: "weights" } }],
        },
      ],
    });
    const instance = instantiateGltf(asset);
    const clip = instance.animations[0];
    expect(clip.tracks.map((track) => track.path)).toEqual([
      "morphWeights.0.0",
      "morphWeights.0.1",
      "morphWeights.0.2",
      "morphWeights.0.3",
    ]);
    const mixer = new AnimationMixer(instance);
    mixer.play(clip);
    mixer.advance(0.5);
    const weights = instance.morphWeights[0]!;
    expect(weights[0]).toBeCloseTo(0.5, 5);
    expect(weights[1]).toBeCloseTo(0.25, 5);
    expect(weights[2]).toBeCloseTo(0.125, 5);
    expect(weights[3]).toBe(0);
  });

  it("refuses a weights channel on a node without morph targets", async () => {
    const asset = withChannel(
      await parse(triangleDocument()),
      [0, 0, 0, 0, 1, 1, 1, 1],
    );
    const before = liveResources();
    expect(() => instantiateGltf(asset)).toThrow(/no morph targets/);
    expect(liveResources()).toEqual(before);
    asset.dispose();
  });

  it("reports null morph weights for plain nodes", async () => {
    const instance = instantiateGltf(await parse(triangleDocument()));
    expect(instance.morphWeights).toEqual([null]);
  });
});

describe("instantiateGltf: KHR_texture_basisu compressed maps (R-30c)", () => {
  it("accepts a transcoded compressed TextureSource for a material map", async () => {
    const levels = [new Uint8Array(16)];
    const asset = await createGltfLoader({
      basisOrientation: "trust",
      basisTranscoder: () => ({
        width: 4,
        height: 4,
        format: "bc7-rgba-unorm",
        colorSpace: "srgb",
        levels,
      }),
    }).load(
      jsonResponse(
        triangleDocument((c) => {
          c["images"] = [
            {
              uri: dataUri(new Uint8Array([0xab, 0x4b, 0x54, 0x58])),
              mimeType: "image/ktx2",
            },
          ];
          c["textures"] = [
            { extensions: { KHR_texture_basisu: { source: 0 } } },
          ];
          c["extensionsUsed"] = ["KHR_texture_basisu"];
          c["extensionsRequired"] = ["KHR_texture_basisu"];
          c["materials"] = [
            { pbrMetallicRoughness: { baseColorTexture: { index: 0 } } },
          ];
          const meshes = c["meshes"] as {
            primitives: { material?: number }[];
          }[];
          meshes[0].primitives[0].material = 0;
        }),
      ),
      "/model.gltf",
    );
    const instance = instantiateGltf(asset);
    const material = (instance.nodes[0] as Mesh).material as unknown as {
      map: { source: { format: string; levels: unknown } };
    };
    const map = material.map;
    expect(map.source.format).toBe("bc7-rgba-unorm");
    expect(map.source.levels).toBe(levels);
  });
});

describe("glTF cameras", () => {
  it("instantiates fresh camera attachments with inherited transforms and projection parameters", async () => {
    const asset = await parse(
      triangleDocument((doc) => {
        doc.cameras = [
          {
            name: "Lens",
            type: "perspective",
            perspective: { yfov: 1, znear: 0.5, aspectRatio: 2 },
          },
          {
            name: "Plan",
            type: "orthographic",
            orthographic: { xmag: 3, ymag: 2, znear: 0, zfar: 50 },
          },
        ];
        doc.nodes = [
          { children: [1, 2, 3], translation: [1, 2, 3], scale: [2, 3, 4] },
          { name: "Vehicle", camera: 0, mesh: 0, translation: [2, 1, 1] },
          { camera: 1 },
          { camera: 0 },
        ];
      }),
    );
    const first = instantiateGltf(asset),
      second = instantiateGltf(asset);
    const [eye, plan, other] = first.cameras;
    expect(first.nodes[1]).toBeInstanceOf(Mesh);
    expect(eye.parent).toBe(first.nodes[1]);
    expect(eye.name).toBe("Lens");
    expect(first.nodes[2]).toBe(plan);
    expect(plan.name).toBe("Plan");
    expect(other).not.toBe(eye);
    expect(second.cameras[0]).not.toBe(eye);
    expect(plan).toBeInstanceOf(OrthographicCamera);
    expect(plan).toMatchObject({
      left: -3,
      right: 3,
      top: 2,
      bottom: -2,
      near: 0,
      far: 50,
    });
    expect(eye).toBeInstanceOf(PerspectiveCamera);
    expect(eye).toMatchObject({
      fieldOfView: 1,
      aspect: 2,
      near: 0.5,
      far: Infinity,
    });
    eye.updateViewMatrix();
    expect(new Vector3(5, 5, 7).applyMatrix4(eye.viewMatrix)).toEqual(
      new Vector3(),
    );
    expect(new Vector3(6, 6, 6).applyMatrix4(eye.viewMatrix)).toEqual(
      new Vector3(1, 1, -1),
    );
    const app = new Application({ views: [createFullscreenViewport(eye)] });
    app.resize(800, 800);
    expect((eye as PerspectiveCamera).aspect).toBe(2);
    app.dispose();
    for (const range of ["negative-one-to-one", "zero-to-one"] as const) {
      eye.updateProjectionMatrix(range);
      expect([...eye.projectionMatrix.elements].every(Number.isFinite)).toBe(
        true,
      );
      const depth = new Vector3(0, 0, -0.5).applyProjection(
        eye.projectionMatrix,
      ).z;
      expect(depth).toBeCloseTo(range === "zero-to-one" ? 0 : -1, 12);
      const origin = new Vector3(),
        direction = new Vector3();
      createPickRay(eye, 0, 0, origin, direction, range);
      expect(origin.equalsApprox(new Vector3(5, 5, 6.5))).toBe(true);
      expect(direction.equalsApprox(new Vector3(0, 0, -1))).toBe(true);
      const frustum = new Frustum();
      frustum.setFromViewProjection(
        new Matrix4().copy(eye.projectionMatrix).multiply(eye.viewMatrix),
        range,
      );
      expect(frustum.containsPoint(new Vector3(5, 5, -1e12))).toBe(true);
    }
  });

  it("keeps cameras, a point light, and skinned geometry attached to the same animated joint", async () => {
    const extension = "KHR_lights_punctual";
    const asset = await parse(
      skinnedDocument((doc) => {
        doc.extensionsUsed = [extension];
        doc.extensions = {
          [extension]: { lights: [{ type: "point", intensity: 2 }] },
        };
        doc.cameras = [
          { type: "perspective", perspective: { znear: 0.1, yfov: 0.7 } },
        ];
        const nodes = doc.nodes as Record<string, unknown>[];
        Object.assign(nodes[2], {
          mesh: 0,
          skin: 0,
          camera: 0,
          extensions: { [extension]: { light: 0 } },
        });
      }),
    );
    const instance = instantiateGltf(asset);
    const joint = instance.nodes[2],
      eye = instance.cameras[0];
    expect(joint).toBeInstanceOf(Bone);
    expect(eye.parent).toBe(joint);
    expect(joint.children.some((n) => n instanceof PointLight)).toBe(true);
    expect(
      joint.children.some(
        (n) => n instanceof Mesh && n.skeleton?.bones[1] === joint,
      ),
    ).toBe(true);
    const mixer = new AnimationMixer(instance);
    mixer.play(instance.animations[0]);
    mixer.advance(0.5);
    eye.updateViewMatrix();
    const right = new Vector3(1, 1, 0).applyMatrix4(eye.viewMatrix);
    expect(right.x).toBeCloseTo(Math.SQRT1_2, 6);
    expect(right.y).toBeCloseTo(-Math.SQRT1_2, 6);
  });

  it("uses the viewport aspect for an unframed camera and retains finite clipping", async () => {
    const asset = await parse({
      asset: { version: "2.0" },
      cameras: [
        { type: "perspective", perspective: { yfov: 0.8, znear: 1, zfar: 12 } },
      ],
      nodes: [{ camera: 0 }],
      scenes: [{ nodes: [0] }],
      scene: 0,
    });
    const {
      cameras: [eye],
    } = instantiateGltf(asset);
    const app = new Application({ views: [createFullscreenViewport(eye)] });
    app.resize(900, 300);
    expect(eye).toMatchObject({ aspect: 3, far: 12 });
    app.dispose();
  });
});

it("instantiates each punctual light reference under its transformed glTF node", async () => {
  const extension = "KHR_lights_punctual";
  const asset = await parse(
    triangleDocument((doc) => {
      doc["extensionsRequired"] = doc["extensionsUsed"] = [extension];
      doc["extensions"] = {
        [extension]: {
          lights: [
            {
              type: "point",
              name: "Bulb",
              intensity: 12,
              color: [0.5, 1, 0.25],
              range: 15,
            },
            { type: "directional" },
            {
              type: "spot",
              spot: { innerConeAngle: 0.1, outerConeAngle: 0.6 },
            },
          ],
        },
      };
      doc["nodes"] = [
        {
          mesh: 0,
          translation: [2, 0, 0],
          children: [1, 2, 3],
          extensions: { [extension]: { light: 0 } },
        },
        { translation: [0, 3, 0], extensions: { [extension]: { light: 0 } } },
        { extensions: { [extension]: { light: 1 } } },
        { extensions: { [extension]: { light: 2 } } },
      ];
    }),
  );
  const instance = instantiateGltf(asset);
  expect(asset.ignored).toEqual([]);
  expect(instance.nodes[0]).toBeInstanceOf(Mesh);
  const [bulb] = instance.nodes[0].children;
  const [other] = instance.nodes[1].children;
  expect(bulb).toBeInstanceOf(PointLight);
  expect(other).not.toBe(bulb);
  expect(bulb).toMatchObject({
    name: "Bulb",
    range: 15,
    intensity: 12,
    color: [0.5, 1, 0.25],
  });
  expect(instance.nodes[2].children[0]).toBeInstanceOf(DirectionalLight);
  expect(instance.nodes[3].children[0]).toMatchObject({
    lightType: "spot",
    innerConeAngle: 0.1,
    outerConeAngle: 0.6,
  });
  resolveWorldTransforms(instance.scene!);
  expect(other.transform.worldMatrix.elements.slice(12, 15)).toEqual(
    new Float64Array([2, 3, 0]),
  );
  expect(instantiateGltf(asset).nodes[0].children[0]).not.toBe(bulb);
});

it("keeps instanced draws local to a single node and shares the primitive geometry", async () => {
  const name = "EXT_mesh_gpu_instancing";
  const doc = triangleDocument();
  doc.extensionsUsed = doc.extensionsRequired = [name];
  const attributes: Record<string, number> = {
    TRANSLATION: 0,
    _FEATURE_ID_0: 1,
  };
  doc.nodes = [
    { mesh: 0, translation: [8, 0, 0], extensions: { [name]: { attributes } } },
  ];
  const instance = instantiateGltf(await parse(doc));
  const root = instance.nodes[0];
  expect(root.transform.position.x).toBe(8);
  const children = root.children as Mesh<StandardMaterial>[];
  expect(children).toHaveLength(3);
  expect(children[1].transform.position.x).toBe(1);
  expect(children[2].transform.position.y).toBe(1);
  expect(children[0].geometry).toBe(children[2].geometry);
  expect(children[0].material).toBe(children[1].material);
  expect(children[2].metadata._FEATURE_ID_0).toEqual([2]);
  expect(children[1].metadata.gltfInstanceIndex).toBe(1);
  attributes._COLOR_0 = 0;
  const colored = instantiateGltf(await parse(doc)).nodes[0]
    .children as Mesh<StandardMaterial>[];
  expect(colored[1].material.baseColor).toEqual([1, 0, 0, 1]);
  attributes.ROTATION = 0;
  await expect(parse(doc)).rejects.toThrow(/VEC4/);
});

it("keeps instanced color variants distinct for points and lit surfaces sharing a material", async () => {
  const ext = "EXT_mesh_gpu_instancing";
  const doc = triangleDocument();
  doc.extensionsUsed = [ext, "KHR_materials_transmission"];
  doc.materials = [
    {
      pbrMetallicRoughness: { baseColorFactor: [0.5, 1, 0.8, 0.5] },
      alphaMode: "MASK",
      alphaCutoff: 0.3,
      extensions: { KHR_materials_transmission: { transmissionFactor: 0.8 } },
    },
  ];
  doc.nodes = [
    { mesh: 0, extensions: { [ext]: { attributes: { _COLOR_0: 0 } } } },
  ];
  const primitive = { attributes: { POSITION: 0 }, indices: 1 };
  doc.meshes = [
    {
      primitives: [
        { ...primitive, material: 0 },
        { ...primitive, material: 0, mode: 0 },
        { ...primitive, mode: 0 },
      ],
    },
  ];
  const asset = await parse(doc);
  const before = liveResources();
  const instance = instantiateGltf(asset);
  const meshes = instance.nodes[0].children as Mesh<StandardMaterial>[];
  expect(meshes[1].material.unlit).toBe(false);
  expect(meshes[1].material.transmission).toBe(0.8);
  expect(meshes[4].material.unlit).toBe(true);
  expect(meshes[4].material.transmission).toBe(0);
  expect(meshes[4].material.alphaCutoff).toBe(0.3);
  expect(meshes[4].material.baseColor).toEqual([0.5, 0, 0, 0.5]);
  expect(meshes[7].material.baseColor).toEqual([1, 0, 0, 1]);
  instance.dispose();
  expect(liveResources()).toEqual(before);
  asset.dispose();
});

it.each([null, 0])(
  "isolates flat and authored normals for triangles sharing material %s",
  async (index) => {
    const doc = triangleDocument();
    const plain = index === null ? {} : { material: index };
    doc.materials = [{}];
    const face = { ...plain, attributes: { POSITION: 0 } };
    doc.meshes = [
      {
        primitives: [
          face,
          { ...plain, attributes: { POSITION: 0, NORMAL: 0 } },
          face,
        ],
      },
    ];
    const asset = await parse(doc);
    const instance = instantiateGltf(asset);
    const [a, b, c] = instance.nodes[0].children as Mesh<StandardMaterial>[];
    expect(a.material.flatShading).toBe(true);
    expect(b.material.flatShading).toBe(false);
    expect(a.material).toBe(c.material);
    if (index !== null) expect(b.material).toBe(instance.materials[index]);
    asset.dispose();
  },
);

it.each([true, false])(
  "selects and resets material variants per instance, required=%s",
  async (required) => {
    const key = "KHR_materials_variants";
    const primitive = { attributes: { POSITION: 0 }, material: 0 };
    const asset = await parse({
      ...triangleDocument(),
      extensionsUsed: [key],
      extensionsRequired: required ? [key] : [],
      extensions: {
        [key]: { variants: [{ name: "summer" }, { name: "winter" }] },
      },
      materials: [
        {},
        { pbrMetallicRoughness: { baseColorFactor: [0, 1, 0, 1] } },
      ],
      meshes: [
        {
          primitives: [
            {
              ...primitive,
              extensions: {
                [key]: { mappings: [{ material: 1, variants: [0] }] },
              },
            },
            primitive,
          ],
        },
      ],
    });
    const one = instantiateGltf(asset),
      two = instantiateGltf(asset);
    expect(one.materialVariants).toEqual(["summer", "winter"]);
    const [first, second] = one.nodes[0].children as readonly Mesh[];
    const original = first.material;
    one.selectMaterialVariant("summer");
    expect(first.material).toBe(one.materials[1]);
    expect(second.material).toBe(original);
    expect((two.nodes[0].children[0] as Mesh).material).toBe(two.materials[0]);
    expect(() => one.selectMaterialVariant("bogus")).toThrow(RangeError);
    expect(first.material).toBe(one.materials[1]);
    one.selectMaterialVariant("winter");
    expect(first.material).toBe(original);
    one.selectMaterialVariant("summer");
    one.selectMaterialVariant(null);
    expect(first.material).toBe(original);
    asset.dispose();
  },
);
