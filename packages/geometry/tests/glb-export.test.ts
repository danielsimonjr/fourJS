import { describe, expect, it } from "vitest";
import {
  BufferGeometry,
  BufferAttribute,
  exportGeometryGlb,
  exportMeshHierarchyGlb,
} from "../src/index.js";

function json(buffer: ArrayBuffer) {
  const view = new DataView(buffer);
  expect(view.getUint32(0, true)).toBe(0x46546c67);
  expect(view.getUint32(4, true)).toBe(2);
  expect(view.getUint32(8, true)).toBe(buffer.byteLength);
  return JSON.parse(
    new TextDecoder().decode(
      new Uint8Array(buffer, 20, view.getUint32(12, true)),
    ),
  ) as {
    nodes: unknown[];
    accessors: { min?: number[]; max?: number[]; componentType: number }[];
    meshes: {
      name: string;
      primitives: { mode: number; targets?: unknown[] }[];
    }[];
    bufferViews: { byteOffset: number }[];
  };
}

describe("binary glTF mesh export", () => {
  it("writes bounds, names, attribute alignment and morph target deltas", () => {
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
    const mesh = new BufferGeometry({
      positions,
      normals,
      positions1: positions.map((v) => v + 2),
      normals1: normals,
      extraMorphTargets: [{ positions }],
      indices: new Uint16Array([0, 1, 2]),
      uvs: new Float32Array(6),
      colors: new Float32Array(12).fill(1),
    });
    const doc = json(exportGeometryGlb(mesh, "三角形"));
    expect(doc.meshes[0].name).toBe("三角形");
    expect(doc.meshes[0].primitives[0].targets).toHaveLength(2);
    expect(doc.accessors[0].min).toEqual([0, 0, 0]);
    expect(doc.accessors[0].max).toEqual([1, 1, 0]);
    expect(doc.accessors[5].min).toEqual([2, 2, 2]);
    expect(doc.bufferViews.every((v) => v.byteOffset % 4 === 0)).toBe(true);
  });
  it("supports line geometry and upgrades the reserved 16-bit index", () => {
    const indexed = new BufferGeometry({
      positions: new Float32Array(65536 * 3),
      indices: new Uint16Array([0, 65535]),
      mode: "lines",
    });
    expect(json(exportGeometryGlb(indexed)).accessors[1].componentType).toBe(
      5125,
    );
    expect(
      json(
        exportGeometryGlb(
          new BufferGeometry({ positions: new Float32Array(6), mode: "lines" }),
        ),
      ).meshes[0].primitives[0].mode,
    ).toBe(1);
  });
  it("rejects empty meshes, skin data without a skeleton and invalid attributes", () => {
    const positions = new Float32Array(9);
    for (const mesh of [
      new BufferGeometry({ positions: new Float32Array() }),
      new BufferGeometry({
        positions,
        joints: new Uint16Array(12),
        weights: new Float32Array(12),
      }),
      new BufferGeometry({ positions, normals: new Float32Array(9) }),
      new BufferGeometry({ positions, colors: new Float32Array(12).fill(2) }),
      new BufferGeometry({ positions, normals1: new Float32Array(9) }),
      new BufferGeometry({ positions, extraMorphTargets: [{ positions }] }),
    ])
      expect(() => exportGeometryGlb(mesh)).toThrow(RangeError);
    const mesh = new BufferGeometry({
      positions,
      indices: new Uint16Array([0, 1, 2]),
    });
    mesh.indices![0] = 3;
    expect(() => exportGeometryGlb(mesh)).toThrow(RangeError);
    mesh.indices![0] = 0;
    positions[0] = NaN;
    expect(() => exportGeometryGlb(mesh)).toThrow(RangeError);
  });
});

it("only copies transform fields from a hierarchy node's TRS", () => {
  const transform = {
    translation: [1, 2, 3],
    rotation: [0, 0, 0, 1],
    scale: [2, 2, 2],
  };
  const trs = { ...transform, name: "other", mesh: 47, unrelated: true };
  const doc = json(exportMeshHierarchyGlb([{ name: "root", trs }], [0]));
  expect(doc.nodes).toEqual([{ name: "root", ...transform }]);
});

it("validates hierarchy references, transforms and per-node morph weights", () => {
  const triangle = new BufferGeometry({
    positions: new Float32Array(9),
    positions1: new Float32Array(9),
  });
  expect(() =>
    exportMeshHierarchyGlb([{ geometry: triangle, weights: [0.5] }], [0]),
  ).not.toThrow();
  for (const weights of [[1, 2], [NaN]])
    expect(() =>
      exportMeshHierarchyGlb([{ geometry: triangle, weights }], [0]),
    ).toThrow(RangeError);
  for (const targetNames of [[], ["a", "b"], [false] as unknown as string[]]) {
    expect(() =>
      exportMeshHierarchyGlb([{ geometry: triangle, targetNames }], [0]),
    ).toThrow(/target names/);
  }
  expect(() => exportMeshHierarchyGlb([{ children: [0] }], [0])).toThrow(
    RangeError,
  );
  expect(() => exportMeshHierarchyGlb([{}], [1])).toThrow(RangeError);
  expect(() => exportMeshHierarchyGlb([{}], [])).toThrow(RangeError);
  const shear = [1, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const matrix of [[1], shear])
    expect(() => exportMeshHierarchyGlb([{ matrix }], [0])).toThrow(RangeError);
  const empty = exportMeshHierarchyGlb([], []);
  expect(empty.byteLength).toBe(20 + new DataView(empty).getUint32(12, true));
});

it("shares binary positions across materials and validates glTF factor bounds", () => {
  const geometry = new BufferGeometry({ positions: new Float32Array(9) });
  const surface = {
    color: [1, 1, 1, 0.5],
    emissive: [2, 1, 0],
    metalness: 0.2,
    roughness: 0.8,
    ior: 2,
    transparent: true,
  } as const;
  const other = {
    ...surface,
    ior: 1.5,
    emissive: [0, 0, 0],
    transparent: false,
  } as const;
  const nodes = [
    { geometry, surface },
    { geometry, surface: other },
    { geometry, surface },
  ];
  const result = exportMeshHierarchyGlb(nodes, [0, 1, 2]);
  expect(json(result)).toMatchObject({
    extensionsUsed: ["KHR_materials_emissive_strength", "KHR_materials_ior"],
    nodes: [{ mesh: 0 }, { mesh: 1 }, { mesh: 0 }],
    materials: [
      { alphaMode: "BLEND", emissiveFactor: [1, 0.5, 0] },
      { alphaMode: "OPAQUE" },
    ],
  });
  for (const props of [
    { anisotropy: NaN },
    { anisotropy: -0.1 },
    { anisotropy: 1.1 },
    { anisotropyRotation: Infinity },
  ]) {
    expect(() =>
      exportMeshHierarchyGlb(
        [{ geometry, surface: { ...surface, ...props } }],
        [0],
      ),
    ).toThrow(/anisotropy/);
  }
  const film = {
    iridescence: 0.5,
    iridescenceIOR: 1.75,
    iridescenceThicknessRange: [80, 510] as const,
  };
  const physical = exportMeshHierarchyGlb(
    [
      {
        geometry,
        surface: {
          ...surface,
          ...film,
          anisotropy: 0.6,
          anisotropyRotation: -0.4,
        },
      },
    ],
    [0],
  );
  expect(json(physical)).toMatchObject({
    materials: [
      {
        extensions: {
          KHR_materials_anisotropy: {
            anisotropyStrength: 0.6,
            anisotropyRotation: -0.4,
          },
          KHR_materials_iridescence: {
            iridescenceFactor: 0.5,
            iridescenceIor: 1.75,
            iridescenceThicknessMinimum: 80,
            iridescenceThicknessMaximum: 510,
          },
        },
      },
    ],
  });
  for (const props of [
    { iridescence: -1 },
    { iridescenceIOR: 0.5 },
    { iridescenceThicknessRange: [40, 20] as const },
  ])
    expect(() =>
      exportMeshHierarchyGlb(
        [{ geometry, surface: { ...surface, ...props } }],
        [0],
      ),
    ).toThrow(/iridescence/);
  const disperse = (dispersion: number) =>
    exportMeshHierarchyGlb(
      [{ geometry, surface: { ...surface, dispersion } }],
      [0],
    );
  expect(json(disperse(1.25))).toMatchObject({
    materials: [
      { extensions: { KHR_materials_dispersion: { dispersion: 1.25 } } },
    ],
  });
  expect(json(disperse(0))).not.toHaveProperty(
    "materials.0.extensions.KHR_materials_dispersion",
  );
  for (const invalid of [NaN, -1])
    expect(() => disperse(invalid)).toThrow(/Dispersion/);
  for (const props of [
    { diffuseTransmission: -0.1 },
    { diffuseTransmissionColor: [0, 2, 0] as const },
  ])
    expect(() =>
      exportMeshHierarchyGlb(
        [{ geometry, surface: { ...surface, ...props } }],
        [0],
      ),
    ).toThrow(/Diffuse transmission factors/);
  expect(
    json(
      exportMeshHierarchyGlb(
        [
          {
            geometry,
            surface: {
              ...surface,
              diffuseTransmission: 0.55,
              diffuseTransmissionColor: [0, 0.5, 1],
            },
          },
        ],
        [0],
      ),
    ),
  ).toMatchObject({
    materials: [
      {
        extensions: {
          KHR_materials_diffuse_transmission: {
            diffuseTransmissionFactor: 0.55,
            diffuseTransmissionColorFactor: [0, 0.5, 1],
          },
        },
      },
    ],
  });
  const glass = { ...surface, dispersion: 1.25, transmission: 1 };
  for (const volume of [
    { thickness: 1 },
    { attenuationDistance: 2 },
    { attenuationColor: [0.5, 1, 1] as const },
  ]) {
    const document = json(
      exportMeshHierarchyGlb(
        [{ geometry, surface: { ...glass, ...volume } }],
        [0],
      ),
    );
    expect(document).toMatchObject({
      materials: [
        {
          extensions: {
            KHR_materials_dispersion: { dispersion: 1.25 },
            KHR_materials_transmission: { transmissionFactor: 1 },
            KHR_materials_volume: {
              thicknessFactor: volume.thickness ?? 0,
              attenuationColor: volume.attenuationColor ?? [1, 1, 1],
            },
          },
        },
      ],
    });
    if (volume.attenuationDistance === undefined)
      expect(document).not.toHaveProperty(
        "materials.0.extensions.KHR_materials_volume.attenuationDistance",
      );
    else
      expect(document).toHaveProperty(
        "materials.0.extensions.KHR_materials_volume.attenuationDistance",
        2,
      );
  }
  for (const invalid of [
    { thickness: NaN },
    { thickness: -1 },
    { attenuationDistance: 0 },
    { attenuationColor: [1, 2, 1] as const },
  ]) {
    expect(() =>
      exportMeshHierarchyGlb(
        [{ geometry, surface: { ...glass, ...invalid } }],
        [0],
      ),
    ).toThrow(/volume/);
  }
  const thicknessTexture = {
    image: { width: 1, height: 1, data: Uint8Array.of(0, 128, 0, 255) },
    sampler: { magFilter: 9729, minFilter: 9729, wrapS: 33071, wrapT: 33071 },
    texCoord: 1 as const,
  };
  const mappedGeometry = new BufferGeometry({
    positions: geometry.positions,
    uvs: new Float32Array(6),
    uvs1: new Float32Array(6),
  });
  const mapped = exportMeshHierarchyGlb(
    [
      {
        geometry: mappedGeometry,
        surface: { ...glass, textures: { thicknessTexture } },
      },
    ],
    [0],
  );
  expect(json(mapped)).toHaveProperty(
    "materials.0.extensions.KHR_materials_volume.thicknessTexture",
    { index: 0, texCoord: 1 },
  );
  const mask = { ...surface, transparent: false, alphaCutoff: 0.75 };
  expect(
    json(exportMeshHierarchyGlb([{ geometry, surface: mask }], [0])),
  ).toMatchObject({ materials: [{ alphaMode: "MASK", alphaCutoff: 0.75 }] });
  for (const invalid of [
    { ...surface, metalness: 2 },
    { ...surface, clearcoatRoughness: Infinity },
    { ...surface, clearcoat: -1 },
    { ...surface, emissive: [-1, 0, 0] as const },
    { ...surface, ior: NaN },
    { ...surface, ior: 0.5 },
  ]) {
    expect(() =>
      exportMeshHierarchyGlb([{ geometry, surface: invalid }], [0]),
    ).toThrow(/factors/);
  }
});

it("validates camera clipping, magnifications, field of view and fixed aspect before encoding JSON", () => {
  const lens = { yfov: 1, znear: 1, zfar: 10 };
  for (const override of [
    { yfov: NaN },
    { yfov: Math.PI },
    { znear: 0 },
    { znear: -1 },
    { znear: NaN },
    { zfar: 1 },
    { zfar: Infinity },
    { aspectRatio: 0 },
    { aspectRatio: NaN },
  ]) {
    expect(() =>
      exportMeshHierarchyGlb(
        [
          {
            camera: {
              type: "perspective",
              perspective: { ...lens, ...override },
            },
          },
        ],
        [0],
      ),
    ).toThrow(RangeError);
  }
  for (const [xmag, ymag] of [
    [0, 1],
    [1, 0],
    [1, Infinity],
    [NaN, 1],
  ]) {
    expect(() =>
      exportMeshHierarchyGlb(
        [
          {
            camera: {
              type: "orthographic",
              orthographic: { xmag, ymag, znear: 0, zfar: 1 },
            },
          },
        ],
        [0],
      ),
    ).toThrow(RangeError);
  }
  expect(
    json(
      exportMeshHierarchyGlb(
        [
          {
            camera: {
              type: "orthographic",
              orthographic: { xmag: 1, ymag: 2, znear: 0, zfar: 1 },
            },
          },
        ],
        [0],
      ),
    ),
  ).toMatchObject({
    nodes: [{ camera: 0 }],
    cameras: [{ type: "orthographic" }],
  });
  expect(
    json(
      exportMeshHierarchyGlb(
        [
          {
            camera: {
              type: "perspective",
              perspective: { yfov: 1, znear: 0.1 },
            },
          },
        ],
        [0],
      ),
    ),
  ).toMatchObject({ cameras: [{ type: "perspective" }] });
});

it("validates punctual color, energy, range, and spot cone limits", () => {
  const base = { color: [1, 1, 1] as [number, number, number], intensity: 1 };
  const bad: import("../src/index.js").GlbPunctualLight[] = [
    { ...base, type: "point", color: [1, Infinity, 0] },
    { ...base, type: "directional", intensity: -1 },
    { ...base, type: "point", intensity: NaN },
    { ...base, type: "point", range: 0 },
    {
      ...base,
      type: "spot",
      range: Infinity,
      spot: { innerConeAngle: 0, outerConeAngle: 1 },
    },
    ...[
      [-0.1, 0.2],
      [0.4, 0.4],
      [0.1, Math.PI],
    ].map(([innerConeAngle, outerConeAngle]) => ({
      ...base,
      type: "spot" as const,
      spot: { innerConeAngle, outerConeAngle },
    })),
  ];
  for (const light of bad)
    expect(() => exportMeshHierarchyGlb([{ light }], [0])).toThrow(RangeError);
  for (const light of [
    { ...base, type: "directional" as const },
    { ...base, type: "point" as const, range: 2 },
    { ...base, type: "point" as const },
    {
      ...base,
      type: "spot" as const,
      spot: { innerConeAngle: 0, outerConeAngle: 1 },
    },
  ]) {
    expect(json(exportMeshHierarchyGlb([{ light }], [0]))).toMatchObject({
      extensionsUsed: ["KHR_lights_punctual"],
      nodes: [{ extensions: { KHR_lights_punctual: { light: 0 } } }],
    });
  }
});

it("omits unused native color streams without validating or allocating glTF accessors for them", () => {
  const geometry = new BufferGeometry({
    positions: new Float32Array(9),
    colors: new Float32Array(12).fill(2),
  });
  const surface = {
    color: [1, 1, 1, 1] as const,
    emissive: [0, 0, 0] as const,
    metalness: 0,
    roughness: 1,
    ior: 1.5,
    transparent: false,
    vertexColors: false,
  };
  expect(
    json(exportMeshHierarchyGlb([{ geometry, surface }], [0])).accessors,
  ).toHaveLength(1);
  expect(() => exportGeometryGlb(geometry)).toThrow(/vertex colors/);
  expect(() =>
    exportMeshHierarchyGlb([{ geometry, surface }, { geometry }], [0, 1]),
  ).toThrow(/vertex colors/);
});

it("preserves a mesh, light and camera attached to one glTF node", () => {
  const geometry = new BufferGeometry({
    positions: new Float32Array([0, 0, 0]),
    mode: "points",
  });
  const bytes = exportMeshHierarchyGlb(
    [
      {
        geometry,
        light: { type: "point", color: [1, 1, 1], intensity: 2 },
        camera: { type: "perspective", perspective: { yfov: 1, znear: 0.1 } },
      },
    ],
    [0],
  );
  expect(json(bytes)).toMatchObject({
    nodes: [
      { mesh: 0, camera: 0, extensions: { KHR_lights_punctual: { light: 0 } } },
    ],
  });
  geometry.dispose();
});

it("shares a joint palette, validates vertex influences and rejects malformed bind matrices", () => {
  const geometry = new BufferGeometry({
    positions: new Float32Array(9),
    joints: new Uint16Array(12),
    weights: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
  });
  const inverseBindMatrices = new Float32Array([
    1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
  ]);
  const skin = { joints: [1], inverseBindMatrices };
  const nodes = [{ geometry, skin }, {}, { geometry, skin }];
  expect(() =>
    exportMeshHierarchyGlb(nodes, [{ nodes: [0, 1] }, { nodes: [2] }]),
  ).toThrow(/skeleton/);
  expect(() =>
    exportMeshHierarchyGlb(nodes, [{ nodes: [0, 1] }, { nodes: [1, 2] }]),
  ).not.toThrow();
  expect(() =>
    exportMeshHierarchyGlb(nodes, [{ nodes: [0, 0, 1] }, { nodes: [1, 2] }]),
  ).toThrow(/Duplicate/);
  const encode = () =>
    exportMeshHierarchyGlb(
      [{ children: [1, 2, 3] }, {}, { geometry, skin }, { geometry, skin }],
      [0],
    );
  expect(json(encode())).toMatchObject({
    skins: [{ joints: [1] }],
    nodes: [{}, {}, { skin: 0, mesh: 0 }, { skin: 0, mesh: 0 }],
    meshes: [
      {
        primitives: [
          {
            attributes: {
              JOINTS_0: expect.any(Number),
              WEIGHTS_0: expect.any(Number),
            },
          },
        ],
      },
    ],
  });
  geometry.weights![0] = -1;
  expect(encode).toThrow(/weights/);
  geometry.weights![0] = 0.5;
  expect(encode).toThrow(/weights/);
  geometry.weights![0] = 1;
  geometry.joints![0] = 4;
  expect(encode).toThrow(/skeleton/);
  geometry.joints![0] = 0;
  inverseBindMatrices[3] = 1;
  expect(encode).toThrow(/affine/);
  inverseBindMatrices[3] = 0;
  skin.joints[0] = 10;
  expect(encode).toThrow(/joint/);
  skin.joints[0] = 1;
  skin.joints.push(1);
  expect(encode).toThrow(/joint/);
  const splitSkin = {
    joints: [1, 2],
    inverseBindMatrices: new Float32Array([
      ...inverseBindMatrices,
      ...inverseBindMatrices,
    ]),
  };
  expect(() =>
    exportMeshHierarchyGlb([{ geometry, skin: splitSkin }, {}, {}], [0, 1, 2]),
  ).toThrow(/common ancestor/);
});

it("validates animated targets, keyframe timing, component counts and unit quaternions", () => {
  const times = new Float32Array([0, 1]);
  const values = new Float32Array([0, 0, 0, 1, 0, 0, 1, 0]);
  const channel = {
    node: 0,
    path: "rotation",
    interpolation: "LINEAR",
    times,
    values,
  } as const;
  const encode = (
    channels: readonly import("../src/index.js").GlbAnimationChannel[],
  ) => exportMeshHierarchyGlb([{}], [0], [{ name: "turn", channels }]);
  expect(json(encode([channel]))).toMatchObject({
    animations: [{ channels: [{ target: { node: 0, path: "rotation" } }] }],
  });
  for (const invalid of [
    [],
    [channel, channel],
    [{ ...channel, node: 1 }],
    [{ ...channel, times: new Float32Array([1, 1]) }],
    [{ ...channel, values: new Float32Array(3) }],
    [{ ...channel, values: new Float32Array(8) }],
  ])
    expect(() => encode(invalid)).toThrow();
  expect(() =>
    exportMeshHierarchyGlb(
      [{ trs: { translation: [], scale: [], rotation: [] } }],
      [0],
    ),
  ).toThrow(/TRS/);
});

it("validates typed instance streams when exporting a mesh hierarchy directly", () => {
  const geometry = new BufferGeometry({
    positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
  });
  type Stream = Float32Array | Uint32Array;
  const encode = (
    attributes: Map<string, Stream>,
    count = 1,
    withMesh = true,
  ) =>
    exportMeshHierarchyGlb(
      [
        {
          geometry: withMesh ? geometry : undefined,
          instances: { count, attributes },
        },
      ],
      [0],
    );
  const valid = new Map<string, Stream>([
    ["TRANSLATION", Float32Array.of(0, 1, 2)],
    ["SCALE", Float32Array.of(1, 1, 1)],
    ["ROTATION", Float32Array.of(0, 0, 0, 1)],
    ["_ID", Uint32Array.of(4294967295)],
    ["_PAIR", Float32Array.of(0, 1)],
    ["_COLOR_0", Float32Array.of(0, 1, 0, 1)],
  ]);
  expect(json(encode(valid)).accessors.at(-3)?.componentType).toBe(5125);
  expect(() => encode(valid, 1, false)).toThrow(/mesh/);
  expect(() => encode(valid, 1.5)).toThrow(/count/);
  expect(() => encode(valid, 0)).toThrow(/count/);
  expect(() => encode(new Map())).toThrow(/attributes/);
  for (const [key, stream] of [
    ["SCALE", new Uint32Array(3)],
    ["SCALE", new Float32Array(2)],
    ["ROTATION", new Float32Array(4)],
    ["_TOO_WIDE", new Float32Array(5)],
    ["_COLOR_0", new Uint32Array(3)],
    ["_COLOR_0", new Float32Array(2)],
    ["POSITION", new Float32Array(3)],
    ["_CUSTOM", Float32Array.of(NaN)],
  ] as const)
    expect(() => encode(new Map([[key, stream]]))).toThrow(RangeError);
});

it("slices shared index accessors and widens high nonindexed point ranges", () => {
  const geom = new BufferGeometry({
    positions: new Float32Array(65537 * 3),
    mode: "points",
  });
  geom.setDrawRange(65535, 2);
  const large = json(exportGeometryGlb(geom));
  expect(large.accessors.at(-1)).toMatchObject({
    count: 2,
    componentType: 5125,
  });
  geom.setDrawRange(0, Number.NaN);
  expect(() => exportGeometryGlb(geom)).toThrow(/integral/);
  const lines = new BufferGeometry({
    positions: new Float32Array(12),
    indices: Uint16Array.of(0, 2, 1, 3),
    mode: "lines",
  });
  lines.setDrawRange(1, 3);
  const doc = json(
    exportMeshHierarchyGlb(
      [
        {
          geometry: lines,
          draws: [
            { start: 0, count: 4 },
            { start: 2, count: 2 },
          ],
        },
      ],
      [0],
    ),
  );
  expect(doc.meshes[0].primitives).toHaveLength(2);
  expect(doc.accessors.slice(-2)).toMatchObject([
    { byteOffset: 2, count: 2 },
    { byteOffset: 4, count: 2 },
  ]);
});

it("writes typed vertex streams in storage order and rejects invalid GLB declarations", () => {
  const g = new BufferGeometry({
    positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
  });
  const streams = [
    Int8Array.of(-2, -1, 0, 1, 2, 3, 4, 5, 6),
    Uint8Array.of(255, 2, 3),
    Int16Array.of(-30000, 2, 3),
    Uint16Array.of(65535, 2, 3),
    Float32Array.of(1.25, 2, 3),
  ];
  for (const [i, array] of streams.entries())
    g.setAttribute(
      "test" + i,
      new BufferAttribute(array, i === 0 ? 3 : 1, i === 0),
    );
  g.setAttribute(
    "offset",
    new BufferAttribute(Float32Array.of(1, 2, 3), 3, false, "instance"),
  );
  const bytes = exportGeometryGlb(g),
    doc = json(bytes);
  expect(doc.accessors.map((a) => a.componentType)).toEqual([
    5126, 5120, 5121, 5122, 5123, 5126,
  ]);
  const binary = 28 + new DataView(bytes).getUint32(12, true);
  expect([
    ...new Uint8Array(bytes, binary + doc.bufferViews[1].byteOffset, 12),
  ]).toEqual([254, 255, 0, 0, 1, 2, 3, 0, 4, 5, 6, 0]);
  const imported = new BufferAttribute(Int8Array.of(1, 2, 3), 1);
  g.setAttribute("imported", imported);
  for (const semantic of ["invalid", "_test0"]) {
    imported.semantic = semantic;
    expect(() => exportGeometryGlb(g)).toThrow(/semantic/);
  }
  for (const bad of [
    new BufferAttribute(Uint32Array.of(1, 2, 3), 1),
    new BufferAttribute(Int32Array.of(1, 2, 3), 1),
    new BufferAttribute(Float32Array.of(1, 2, 3), 1, true),
    new BufferAttribute(Float32Array.of(1, 2, NaN), 1),
  ]) {
    g.setAttribute("imported", bad);
    expect(() => exportGeometryGlb(g)).toThrow(/glTF custom/);
  }
  g.dispose();
});

it("keys grouped extension definitions by material, order and draw range", () => {
  const geometry = new BufferGeometry({
    positions: new Float32Array(18),
    uvs: new Float32Array(12),
  });
  const texture = {
    image: { width: 1, height: 1, data: new Uint8Array(4) },
    sampler: { magFilter: 9729, minFilter: 9729, wrapS: 10497, wrapT: 10497 },
    writeExtensions: () => ({ VENDOR_texture: { encoded: true } }),
  };
  const first = {
    color: [1, 1, 1, 1],
    metalness: 0,
    transparent: false,
    roughness: 1,
    emissive: [0, 0, 0],
    ior: 1.5,
    textures: { baseColorTexture: texture, emissiveTexture: texture },
  } as const;
  const second = { ...first, roughness: 0.5 };
  const a = { start: 0, count: 3, surface: first },
    b = { start: 3, count: 3, surface: second };
  const groups = [
    [a, b],
    [{ ...a }, { ...b }],
    [b, a],
    [a],
    [{ ...a, count: 6 }],
    [{ ...a, surface: second }],
  ];
  const document = json(
    exportMeshHierarchyGlb(
      [
        { geometry, surface: first },
        ...groups.map((draws, i) => ({
          geometry,
          draws,
          writeMeshExtensions: () => (i === 3 ? {} : { VENDOR_mesh: { i } }),
        })),
      ],
      [0, 1, 2, 3, 4, 5, 6],
    ),
  );
  expect(document.meshes).toHaveLength(6);
  expect(document).toMatchObject({
    nodes: [
      { mesh: 0 },
      { mesh: 1 },
      { mesh: 1 },
      { mesh: 2 },
      { mesh: 3 },
      { mesh: 4 },
      { mesh: 5 },
    ],
    textures: [{ extensions: { VENDOR_texture: { encoded: true } } }],
  });
  expect(document.meshes[1]).toMatchObject({
    extensions: { VENDOR_mesh: { i: 0 } },
  });
  expect(document.meshes[3]).not.toHaveProperty("extensions");
});

it("validates optional resource payloads and rejects collisions on material and node definitions", () => {
  const geometry = new BufferGeometry({ positions: new Float32Array(9) });
  const surface = {
    color: [1, 1, 1, 1],
    metalness: 0,
    transparent: false,
    roughness: 1,
    emissive: [0, 0, 0],
    ior: 1.5,
    unlit: true,
  } as const;
  for (const payload of [null, [], 0, true]) {
    expect(() =>
      exportMeshHierarchyGlb(
        [
          {
            geometry,
            writeMeshExtensions: () => ({ VENDOR_invalid: payload }),
          },
        ],
        [0],
      ),
    ).toThrow(/payload/);
  }
  expect(() =>
    exportMeshHierarchyGlb(
      [
        {
          geometry,
          surface: {
            ...surface,
            customExtensions: { KHR_materials_unlit: {} },
          },
        },
      ],
      [0],
    ),
  ).toThrow(/Duplicate/);
  for (const customExtensions of [
    "invalid",
    [],
    { "": {} },
    { KHR_lights_punctual: {} },
    { EXT_mesh_gpu_instancing: {} },
  ]) {
    expect(() =>
      exportMeshHierarchyGlb([{ geometry, customExtensions }], [0]),
    ).toThrow(/extension/i);
  }
  expect(() =>
    exportMeshHierarchyGlb(
      [
        {
          geometry,
          customExtensions: { VENDOR_duplicate: {} },
          generatedExtensions: { VENDOR_duplicate: {} },
        },
      ],
      [0],
    ),
  ).toThrow(/Duplicate/);
});
