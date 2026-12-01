import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import {
  BoxGeometry,
  MeshStandardMaterial,
  Group as ThreeGroup,
  Mesh as ThreeMesh,
} from "three";
import {
  AnimationClip,
  AnimationTrack,
  BezierKeyframeTrack,
  type AnimationTrackLike,
  vector3Adapter,
  numberAdapter,
} from "@fourjs/animation";
import { Vector3 } from "@fourjs/math";
import { BufferGeometry } from "@fourjs/geometry";
import {
  StandardMaterial,
  UnlitMaterial,
  type MaterialTexture,
} from "@fourjs/materials";
import { Mesh, Texture } from "@fourjs/render";
import {
  Bone,
  Group,
  MorphWeights,
  Skeleton,
  ScreenCamera,
  DirectionalLight,
  PointLight,
  SpotLight,
  OrthographicCamera,
  PerspectiveCamera,
} from "@fourjs/scene";
import { materialTextureWriter } from "../src/glb-material-textures.js";
import { expect, it, vi } from "vitest";
import {
  exportMeshSceneGlb,
  exportMeshSceneGlbAsync,
  exportMeshSceneGltfAsync,
  exportMeshSceneGltf,
} from "../src/export-mesh-scene.js";

it("observes the same preparation and completion lifecycle as registered r187 plugins", async () => {
  const native = new Group(),
    upstream = new ThreeGroup();
  const reference = new GLTFExporter();
  const events: string[] = [];
  reference.register(() => ({
    beforeParse() {
      events.push("before");
      upstream.name = "included";
    },
    afterParse() {
      events.push("after");
      upstream.name = "finished";
    },
  }));
  type Document = { nodes: { name: string }[] };
  const expected = (await reference.parseAsync(upstream)) as Document;
  const observed: string[] = [];
  const actual = JSON.parse(
    exportMeshSceneGltf(native, {
      beforeExport(node) {
        observed.push("before");
        node.name = "included";
      },
      afterExport(node) {
        observed.push("after");
        node.name = "finished";
      },
    }),
  ) as Document;
  expect(observed).toEqual(events);
  expect(actual.nodes[0].name).toBe(expected.nodes[0].name);
  expect(native.name).toBe(upstream.name);
  const afterExport = vi.fn();
  expect(() =>
    exportMeshSceneGlb(native, {
      beforeExport() {
        throw new Error("prepare");
      },
      afterExport,
    }),
  ).toThrow("prepare");
  expect(afterExport).not.toHaveBeenCalled();
});

it("waits for material writers once per exported resource and propagates hook failures", async () => {
  const geometry = new BufferGeometry({ positions: new Float32Array(9) });
  const material = new StandardMaterial();
  const root = new Group();
  root.add(new Mesh(geometry, material), new Mesh(geometry, material));
  const events: string[] = [];
  const options = {
    materials: true,
    beforeExport: async () => {
      await Promise.resolve();
      events.push("before");
    },
    materialExtensionWriters: new Map<
      string,
      () => Promise<{ value: number } | undefined>
    >([
      [
        "VENDOR_resource",
        async () => {
          await Promise.resolve();
          events.push("material");
          return { value: 23 };
        },
      ],
      ["VENDOR_missing", () => Promise.resolve(undefined)],
    ]),
    afterExport: async () => {
      await Promise.resolve();
      events.push("after");
    },
  };
  const json = JSON.parse(await exportMeshSceneGltfAsync(root, options));
  expect(events).toEqual(["before", "material", "after"]);
  expect(json.materials[0].extensions).toEqual({
    VENDOR_resource: { value: 23 },
  });
  expect(json.extensionsUsed).toEqual(["VENDOR_resource"]);
  expect(json.buffers[0].uri).toMatch(/^data:/);
  const binary = await exportMeshSceneGlbAsync(root, options);
  expect(new DataView(binary).getUint32(8, true)).toBe(binary.byteLength);
  const afterExport = vi.fn();
  await expect(
    exportMeshSceneGlbAsync(root, {
      ...options,
      afterExport,
      materialExtensionWriters: new Map([
        ["VENDOR_bad", () => Promise.reject(new Error("read failed"))],
      ]),
    }),
  ).rejects.toThrow("read failed");
  expect(afterExport).not.toHaveBeenCalled();
  expect(await exportMeshSceneGlbAsync(root)).toEqual(exportMeshSceneGlb(root));
  geometry.dispose();
  material.dispose();
});

it("bounds each encoded glTF image axis and preserves uncapped source dimensions", () => {
  const texture = new Texture({
    width: 2,
    height: 6,
    data: new Uint8Array(48),
    colorSpace: "srgb",
  });
  const material = new StandardMaterial({ map: texture, emissiveMap: texture });
  const images = materialTextureWriter(undefined, undefined, 3)(material);
  expect(images.baseColorTexture?.image).toMatchObject({ width: 2, height: 3 });
  expect(images.emissiveTexture?.image).toBe(images.baseColorTexture?.image);
  expect(
    materialTextureWriter()(material).baseColorTexture?.image,
  ).toMatchObject({ width: 2, height: 6 });
  for (const limit of [0, -1, 1.5, NaN])
    expect(() =>
      exportMeshSceneGlb(new Group(), { maxTextureSize: limit }),
    ).toThrow(/maxTextureSize/);
  material.dispose();
  texture.dispose();
});

it("exports per-node morph weights and excludes skinned bind poses", () => {
  const root = new Group();
  const positions = new Float32Array(9);
  const geometry = new BufferGeometry({ positions, positions1: positions });
  const mesh = new Mesh(geometry, new StandardMaterial());
  mesh.name = "morph";
  mesh.addComponent(new MorphWeights([0.75]));
  root.add(mesh);
  const bytes = exportMeshSceneGlb(root);
  const json = new TextDecoder().decode(
    new Uint8Array(bytes, 20, new DataView(bytes).getUint32(12, true)),
  );
  expect(JSON.parse(json)).toMatchObject({
    nodes: [{ children: [1] }, { name: "morph", weights: [0.75] }],
  });
  mesh.skeleton = new Skeleton(
    [new Bone()],
    new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  );
  expect(() => exportMeshSceneGlb(root)).toThrow(/skeleton/);
});

it("captures shared standard factors and rejects unsupported image and blending state", () => {
  const g = new BufferGeometry({ positions: new Float32Array(9) });
  const m = new StandardMaterial({
    emissive: [0, 3, 0],
    ior: 1.8,
    clearcoat: 0.7,
    clearcoatRoughness: 0.25,
  });
  const group = new Group();
  group.add(new Mesh(g, m), new Mesh(g, m));
  const bytes = exportMeshSceneGlb(group, { materials: true });
  const data = JSON.parse(
    new TextDecoder().decode(
      new Uint8Array(bytes, 20, new DataView(bytes).getUint32(12, true)),
    ),
  );
  expect(data).toMatchObject({
    materials: [
      {
        emissiveFactor: [0, 1, 0],
        extensions: {
          KHR_materials_clearcoat: {
            clearcoatFactor: 0.7,
            clearcoatRoughnessFactor: 0.25,
          },
          KHR_materials_ior: { ior: 1.8 },
          KHR_materials_emissive_strength: { emissiveStrength: 3 },
        },
      },
    ],
  });
  m.transparent = true;
  m.blendMode = "additive";
  expect(() => exportMeshSceneGlb(group, { materials: true })).toThrow(
    /blending/,
  );
});

it("exports Hermite derivatives and rejects tracks whose glTF representation would change playback", () => {
  const root = new Group();
  const v = new Vector3(1, 2, 3);
  const options = {
    path: "transform.position",
    adapter: vector3Adapter,
    times: [0, 1],
    values: [new Vector3(), v],
  };
  const hermite = new AnimationTrack({
    ...options,
    interpolation: "hermite",
    inTangents: [v, v],
    outTangents: [v, v],
  });
  const clip = new AnimationClip({ name: "move", tracks: [hermite] });
  const encode = () => exportMeshSceneGlb(root, { animations: [{ clip }] });
  const bytes = encode();
  const json = JSON.parse(
    new TextDecoder().decode(
      new Uint8Array(bytes, 20, new DataView(bytes).getUint32(12, true)),
    ),
  );
  expect(json.animations[0].samplers[0].interpolation).toBe("CUBICSPLINE");
  expect(json.nodes[0].matrix).toBeUndefined();
  root.transform.pivot.x = 1;
  expect(encode).not.toThrow();
  root.transform.pivot.x = 0;
  for (const track of [
    new AnimationTrack({ ...options, interpolation: "cubic" }),
    new BezierKeyframeTrack(options),
    new AnimationTrack({ ...options, path: "opacity" }),
    new AnimationTrack({ ...options, path: "nodes.2.transform.scale" }),
    new AnimationTrack({
      path: "transform.rotation",
      adapter: numberAdapter,
      times: [0, 1],
      values: [1, 1],
    }),
  ]) {
    expect(() =>
      exportMeshSceneGlb(root, {
        animations: [
          { clip: new AnimationClip({ name: "bad", tracks: [track] }) },
        ],
      }),
    ).toThrow();
  }
  clip.duration = 2;
  expect(encode).toThrow(/duration/);
});

it("validates morph bindings and combines separately timed native weight tracks", () => {
  const positions = new Float32Array(9);
  const mesh = new Mesh(
    new BufferGeometry({
      positions,
      positions1: positions,
      extraMorphTargets: [{ positions }],
    }),
    new StandardMaterial(),
  );
  mesh.addComponent(new MorphWeights(2));
  const scalar = (
    slot: number,
    times: number[],
    interpolation: "linear" | "hermite" | "step" | "cubic" = "linear",
  ) =>
    new AnimationTrack({
      path: "morphTargetWeights." + String(slot),
      adapter: numberAdapter,
      times,
      values: times,
      interpolation,
      inTangents: times,
      outTangents: times,
    });
  const encode = (tracks: AnimationTrackLike[], target = mesh) =>
    exportMeshSceneGlb(mesh, {
      animations: [
        { clip: new AnimationClip({ name: "morph", tracks }), target },
      ],
    });
  const a = scalar(0, [0, 1]);
  mesh.transform.pivot.y = 2;
  const pivoted = encode([a]);
  const document = JSON.parse(
    new TextDecoder().decode(
      new Uint8Array(pivoted, 20, new DataView(pivoted).getUint32(12, true)),
    ),
  );
  const payload = document.nodes[0].children[0];
  expect(document.nodes[payload].mesh).toBe(0);
  expect(document.animations[0].channels[0].target).toEqual({
    node: payload,
    path: "weights",
  });
  mesh.transform.pivot.y = 0;
  expect(() => encode([scalar(0, [0, 1], "hermite")])).not.toThrow();
  expect(() => encode([scalar(0, [0, 1], "step")])).not.toThrow();
  const group = new Group();
  group.add(mesh);
  const indexed = new AnimationTrack({
    path: "morphWeights.0.0",
    adapter: numberAdapter,
    times: [0, 1],
    values: [1, 0],
  });
  expect(() =>
    exportMeshSceneGlb(group, {
      animations: [
        {
          clip: new AnimationClip({ name: "fromGroup", tracks: [indexed] }),
          nodes: [group],
        },
      ],
    }),
  ).not.toThrow();
  expect(() => encode([a, scalar(1, [0, 0.3, 1])])).not.toThrow();
  expect(() => encode([a, a])).toThrow(/Duplicate/);
  expect(() => encode([scalar(2, [0, 1])])).toThrow(/Invalid/);
  expect(() => encode([a, scalar(1, [0, 1], "step")])).toThrow(/interpolation/);
  expect(() => encode([scalar(0, [0, 1], "cubic")])).toThrow(/interpolation/);
  expect(() => encode([new BezierKeyframeTrack(a)])).toThrow(/interpolation/);
  expect(() =>
    encode([scalar(0, [0, 1], "hermite"), scalar(1, [0, 0.3, 1], "hermite")]),
  ).toThrow(/aligned/);
  expect(() =>
    exportMeshSceneGlb(new Group(), {
      animations: [{ clip: new AnimationClip({ name: "bad", tracks: [a] }) }],
    }),
  ).toThrow(/bound/);
});

it("rejects unrepresentable lens offsets and leaves camera export optional", () => {
  const ortho = new OrthographicCamera({
    left: 0,
    right: 2,
    bottom: -1,
    top: 1,
  });
  expect(() => exportMeshSceneGlb(ortho, { cameras: true })).toThrow(
    /centered/,
  );
  expect(() => exportMeshSceneGlb(ortho)).not.toThrow();
  const camera = new PerspectiveCamera();
  camera.setViewOffset(100, 100, 10, 0, 50, 50);
  expect(() => exportMeshSceneGlb(camera, { cameras: true })).toThrow(
    /view offset/,
  );
  camera.clearViewOffset();
  expect(() => exportMeshSceneGlb(camera, { cameras: true })).not.toThrow();
});

it("preserves camera scale semantics within the exported subtree", () => {
  const parent = new Group(),
    camera = new PerspectiveCamera();
  parent.add(camera);
  parent.transform.scale.set(2, 1, 1);
  expect(() => exportMeshSceneGlb(parent, { cameras: true })).toThrow(/scale/);
  expect(() => exportMeshSceneGlb(camera, { cameras: true })).not.toThrow();
  camera.ignoreViewScale = true;
  expect(() => exportMeshSceneGlb(parent, { cameras: true })).not.toThrow();
  expect(() =>
    exportMeshSceneGlb(new ScreenCamera(), { cameras: true }),
  ).toThrow(/perspective or orthographic/);
});

it("exports selected punctual lights with bounded or unbounded range and leaves geometry-only exports unchanged", () => {
  const root = new Group();
  root.add(
    new DirectionalLight(),
    new PointLight({ range: 6 }),
    new SpotLight(),
  );
  for (const enabled of [false, true]) {
    const bytes = exportMeshSceneGlb(root, { lights: enabled });
    const text = new TextDecoder().decode(
      new Uint8Array(bytes, 20, new DataView(bytes).getUint32(12, true)),
    );
    const document = JSON.parse(text);
    if (enabled)
      expect(document).toMatchObject({
        extensions: {
          KHR_lights_punctual: {
            lights: [
              { type: "directional" },
              { type: "point", range: 6 },
              { type: "spot" },
            ],
          },
        },
      });
    else expect(document.extensions).toBeUndefined();
  }
});

it("expands compact data maps before glTF transfer conversion", () => {
  const map = new Texture({
    width: 2,
    height: 1,
    format: "rg8unorm",
    data: Uint8Array.of(128, 0, 0, 255),
  });
  const material = new StandardMaterial({ map, occlusionMap: map });
  const images = materialTextureWriter()(material);
  expect(images.baseColorTexture?.image.data).toEqual(
    Uint8Array.of(188, 0, 0, 255, 0, 255, 0, 255),
  );
  expect(images.occlusionTexture?.image.data).toEqual(
    Uint8Array.of(128, 0, 0, 255, 0, 255, 0, 255),
  );
  material.dispose();
  map.dispose();
});

it("encodes colour and data slots in their designated transfer functions and rejects unrepresentable sampling", () => {
  const pixels = Uint8Array.of(128, 128, 128, 64);
  const linear = new Texture({ width: 1, height: 1, data: pixels });
  const srgb = new Texture({
    width: 1,
    height: 1,
    data: pixels,
    colorSpace: "srgb",
  });
  const m = new StandardMaterial({
    map: linear,
    emissiveMap: linear,
    normalMap: srgb,
    metalRoughnessMap: srgb,
    occlusionMap: srgb,
    sheenColorMap: linear,
    sheenRoughnessMap: srgb,
    clearcoatMap: srgb,
    clearcoatRoughnessMap: srgb,
    clearcoatNormalMap: srgb,
    clearcoatNormalScale: -0.25,
    anisotropyMap: srgb,
    iridescenceMap: srgb,
    iridescenceThicknessMap: srgb,
  });
  m.setTextureTransform("map", { repeat: [0, -2], rotation: 0.5 });
  const write = materialTextureWriter();
  const slots = write(m);
  expect(slots.baseColorTexture?.image.data).toEqual(
    Uint8Array.of(188, 188, 188, 64),
  );
  expect(slots.anisotropyTexture?.image.data).toEqual(
    Uint8Array.of(55, 200, 55, 64),
  );
  expect(slots.normalTexture?.image.data).toEqual(
    Uint8Array.of(55, 200, 55, 64),
  );
  expect(slots.baseColorTexture?.image).toBe(slots.emissiveTexture?.image);
  expect(slots.normalTexture?.image).toBe(slots.clearcoatNormalTexture?.image);
  expect(slots.normalTexture?.image).not.toBe(slots.occlusionTexture?.image);
  expect(slots.sheenColorTexture?.image).toBe(slots.baseColorTexture?.image);
  expect(slots.sheenRoughnessTexture?.image).toBe(
    slots.occlusionTexture?.image,
  );
  m.normalMapFlipY = true;
  const mixed = write(m);
  expect(mixed.normalTexture?.image).toBe(slots.occlusionTexture?.image);
  expect(mixed.clearcoatNormalTexture?.image).toBe(slots.normalTexture?.image);
  m.clearcoatNormalMapFlipY = true;
  expect(write(m).clearcoatNormalTexture?.image).toBe(
    slots.occlusionTexture?.image,
  );
  m.clearcoatNormalScaleY = 0;
  expect(() => write(m)).toThrow(/equal X and Y/);
  m.clearcoatNormalScaleY = m.clearcoatNormalScale;
  m.normalScaleY = -m.normalScale;
  expect(write(m).normalTexture?.image).toBe(slots.normalTexture?.image);
  m.normalScaleY = 0;
  expect(() => write(m)).toThrow(/equal X and Y/);
  m.normalScaleY = m.normalScale;
  expect(slots.clearcoatNormalTexture?.scale).toBe(-0.25);
  for (const tex of [
    slots.iridescenceTexture,
    slots.iridescenceThicknessTexture,
    slots.clearcoatTexture,
    slots.clearcoatRoughnessTexture,
  ])
    expect(tex?.image).toBe(slots.occlusionTexture?.image);
  expect(slots.baseColorTexture?.transform?.scale[0]).toBe(0);
  m.occlusionStrength = 2;
  expect(() => write(m)).toThrow(/occlusion/);
  m.occlusionStrength = 0.5;
  m.map = new Texture({ width: 1, height: 1 });
  expect(() => write(m)).toThrow(/RGBA8/);
  m.map = new Texture({
    width: 1,
    height: 1,
    format: "rgba16float",
    data: new Uint8Array(8),
  });
  expect(() => write(m)).toThrow(/RGBA8/);
  linear.dispose();
  m.map = linear;
  expect(() => write(m)).toThrow(/RGBA8/);
});

it("exports native unlit color or standard baseColor and drops ignored physical maps", () => {
  const g = new BufferGeometry({ positions: new Float32Array(9) });
  const plain = new UnlitMaterial({
    color: [1, 0.25, 0.5, 0.5],
    opacity: 0.5,
    transparent: true,
  });
  const ignored = new Texture({
    width: 1,
    height: 1,
    format: "rgba16float",
    data: new Uint8Array(8),
  });
  const standard = new StandardMaterial({
    unlit: true,
    baseColor: [0, 1, 0, 1],
    specularIntensityMap: ignored,
    clearcoat: 1,
    alphaCutoff: 0.4,
  });
  const root = new Group();
  root.add(new Mesh(g, plain), new Mesh(g, standard));
  const bytes = exportMeshSceneGlb(root, { materials: true });
  const json = JSON.parse(
    new TextDecoder().decode(
      new Uint8Array(bytes, 20, new DataView(bytes).getUint32(12, true)),
    ),
  );
  expect(json.extensionsUsed).toEqual(["KHR_materials_unlit"]);
  expect(json.images).toBeUndefined();
  expect(json.materials).toEqual([
    {
      extensions: { KHR_materials_unlit: {} },
      pbrMetallicRoughness: { baseColorFactor: [1, 0.25, 0.5, 0.25] },
      alphaMode: "BLEND",
    },
    {
      extensions: { KHR_materials_unlit: {} },
      pbrMetallicRoughness: { baseColorFactor: [0, 1, 0, 1] },
      alphaMode: "MASK",
      alphaCutoff: 0.4,
    },
  ]);
  plain.dispose();
  standard.dispose();
  ignored.dispose();
  g.dispose();
});

it("round-trips front and double-sided lit and unlit glTF materials on mirrored geometry", async () => {
  const { createGltfLoader } = await import("@fourjs/assets");
  const { instantiateGltf } = await import("../src/gltf.js");
  const g = new BufferGeometry({
    positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
  });
  const root = new Group();
  root.scale.set(-1, 1, 1);
  for (const side of ["front", "double"] as const)
    for (const mat of [
      new UnlitMaterial({ side }),
      new StandardMaterial({ side }),
    ])
      root.add(new Mesh(g, mat));
  const bin = exportMeshSceneGlb(root, { materials: true });
  const asset = await createGltfLoader().load(new Response(bin), "rig.glb");
  expect(asset.materials.map((m) => m.doubleSided)).toEqual([
    false,
    false,
    true,
    true,
  ]);
  expect(instantiateGltf(asset).materials.map((m) => m.side)).toEqual([
    "front",
    "front",
    "double",
    "double",
  ]);
  const back = new UnlitMaterial({ side: "back" });
  root.add(new Mesh(g, back));
  expect(() => exportMeshSceneGlb(root, { materials: true })).toThrow(
    /back-face-only/,
  );
  asset.dispose();
});

it("writes a standalone JSON scene with every binary byte accessible through its buffer URI", async () => {
  const root = new Group();
  root.name = "船";
  expect(JSON.parse(exportMeshSceneGltf(root)).buffers).toBeUndefined();
  const positions = new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  root.add(new Mesh(new BufferGeometry({ positions }), new StandardMaterial()));
  const json = exportMeshSceneGltf(root, { materials: true });
  const document = JSON.parse(json);
  // Node's fetch streams bytes, while Three's FileLoader emits browser progress events.
  vi.stubGlobal("ProgressEvent", Event);
  const imported = await new GLTFLoader()
    .parseAsync(json, "")
    .finally(() => vi.unstubAllGlobals());
  const importedMesh = imported.scene.getObjectByProperty("isMesh", true);
  expect(importedMesh).toBeInstanceOf(ThreeMesh);
  expect(
    (importedMesh as ThreeMesh).geometry.getAttribute("position").array,
  ).toEqual(positions);
  expect(document.nodes[0].name).toBe("船");
  expect(document.materials).toHaveLength(1);
  const buffer = await (await fetch(document.buffers[0].uri)).arrayBuffer();
  expect(buffer.byteLength).toBe(document.buffers[0].byteLength);
  const index = document.meshes[0].primitives[0].attributes.POSITION;
  const view = document.bufferViews[document.accessors[index].bufferView];
  expect(new Float32Array(buffer, view.byteOffset, 9)).toEqual(positions);
});

it("round-trips optional node extensions through the r187 glTF reader", async () => {
  const root = new Group();
  root.name = "valve";
  root.metadata.gltfExtras = { section: 4 };
  root.metadata.gltfExtensions = { VENDOR_valve: { ports: [2, 3] } };
  expect(JSON.parse(exportMeshSceneGltf(root)).extensionsUsed).toBeUndefined();
  const options = { includeCustomExtensions: true };
  const json = exportMeshSceneGltf(root, options);
  expect(JSON.parse(json).extensionsUsed).toEqual(["VENDOR_valve"]);
  const result = await new GLTFLoader().parseAsync(json, "");
  expect(result.scene.getObjectByName("valve")?.userData).toMatchObject({
    section: 4,
    gltfExtensions: root.metadata.gltfExtensions,
  });
  for (const invalid of [
    null,
    [],
    { VENDOR_valve: [] },
    { KHR_lights_punctual: {} },
    { EXT_mesh_gpu_instancing: {} },
    { "": {} },
    { VENDOR_valve: { invalid: Infinity } },
  ]) {
    root.metadata.gltfExtensions = invalid;
    expect(() => exportMeshSceneGltf(root, options)).toThrow();
  }
});

it("matches r187 visible subtree selection for both root visibility states", async () => {
  const native = new Group();
  const upstream = new ThreeGroup();
  function populate<
    T extends {
      name: string;
      visible: boolean;
      add(...children: T[]): unknown;
    },
  >(root: T, make: () => T) {
    root.name = "root";
    const hidden = make(),
      nested = make(),
      visible = make();
    hidden.name = "hidden";
    hidden.visible = false;
    nested.name = "hidden descendant";
    visible.name = "visible";
    hidden.add(nested);
    root.add(hidden, visible);
  }
  populate(native, () => new Group());
  populate(upstream, () => new ThreeGroup());
  type Document = {
    nodes?: { name: string; children?: number[] }[];
    scenes: { nodes?: number[] }[];
  };
  function names(doc: Document): string[] {
    const result: string[] = [];
    function visit(i: number) {
      const node = doc.nodes![i];
      result.push(node.name);
      node.children?.forEach(visit);
    }
    doc.scenes[0].nodes?.forEach(visit);
    return result;
  }
  for (const visible of [true, false]) {
    native.visible = upstream.visible = visible;
    for (const onlyVisible of [true, false]) {
      const ref = (await new GLTFExporter().parseAsync(upstream, {
        onlyVisible,
      })) as Document;
      const data = JSON.parse(
        exportMeshSceneGltf(native, { onlyVisible }),
      ) as Document;
      expect(names(data)).toEqual(names(ref));
    }
  }
});

it("writes r187 static TRS and copyright metadata in a standalone scene", async () => {
  const node = new Group(),
    reference = new ThreeGroup();
  node.name = reference.name = "authored";
  node.transform.position.set(2, -1, 3);
  reference.position.set(2, -1, 3);
  node.transform.scale.set(3, 4, 0.5);
  reference.scale.set(3, 4, 0.5);
  const options = { trs: true, copyright: "© Scene author" };
  type Document = {
    asset: { copyright?: string };
    nodes: Record<string, unknown>[];
  };
  const upstream = (await new GLTFExporter().parseAsync(
    reference,
    options,
  )) as Document;
  const actual = JSON.parse(exportMeshSceneGltf(node, options)) as Document;
  expect(actual.asset.copyright).toBe(upstream.asset.copyright);
  expect(actual.nodes[0].translation).toEqual(upstream.nodes[0].translation);
  expect(actual.nodes[0].scale).toEqual(upstream.nodes[0].scale);
  expect(actual.nodes[0].matrix).toBeUndefined();
  node.transform.pivot.x = 1;
  expect(
    JSON.parse(exportMeshSceneGltf(node, options)).nodes[0].extras.pivot,
  ).toEqual([1, 0, 0]);
});

it("matches an r187 node extension plugin and registers only emitted payloads", async () => {
  const native = new Group(),
    upstream = new ThreeGroup();
  native.name = upstream.name = "valve";
  const pluginName = "VENDOR_valve";
  const reference = new GLTFExporter();
  reference.register((writer) => ({
    writeNode(node, output) {
      if (node.name === "valve") {
        output.extensions = { [pluginName]: { ports: 3 } };
        writer.extensionsUsed[pluginName] = true;
      }
    },
  }));
  const expected = (await reference.parseAsync(upstream)) as {
    nodes: unknown[];
    extensionsUsed: string[];
  };
  const options = {
    nodeExtensionWriters: new Map([
      [
        pluginName,
        (node: Group) => (node.name === "valve" ? { ports: 3 } : undefined),
      ],
      ["VENDOR_unused", () => undefined],
    ]),
  };
  const document = JSON.parse(
    exportMeshSceneGltf(native, options),
  ) as typeof expected;
  expect(document.nodes).toMatchObject(expected.nodes);
  expect(document.extensionsUsed).toEqual(expected.extensionsUsed);
  native.metadata.gltfExtensions = { [pluginName]: { ports: 4 } };
  expect(() =>
    exportMeshSceneGlb(native, { ...options, includeCustomExtensions: true }),
  ).toThrow(/Duplicate/);
});

function installJsonFileReader() {
  // r187 wraps the geometry buffer in a FileReader data URI when exporting JSON.
  vi.stubGlobal(
    "FileReader",
    class {
      result = "";
      onloadend?: () => void;
      async readAsDataURL(blob: Blob) {
        this.result =
          "data:application/octet-stream;base64," +
          Buffer.from(await blob.arrayBuffer()).toString("base64");
        this.onloadend?.();
      }
    },
  );
}

it("matches r187 material extension emission and invokes a writer once for a shared surface", async () => {
  const name = "VENDOR_finish";
  const payload = { finish: "satin" };
  const reference = new GLTFExporter();
  reference.register((writer) => ({
    writeMaterialAsync(_material, definition) {
      definition.extensions = { [name]: payload };
      writer.extensionsUsed[name] = true;
      return Promise.resolve();
    },
  }));
  installJsonFileReader();
  type Document = {
    materials: { extensions: Record<string, unknown> }[];
    extensionsUsed: string[];
  };
  let expected: Document;
  try {
    expected = (await reference.parseAsync(
      new ThreeMesh(new BoxGeometry(), new MeshStandardMaterial()),
    )) as Document;
  } finally {
    vi.unstubAllGlobals();
  }
  const geometry = new BufferGeometry({ positions: new Float32Array(9) });
  for (const material of [new StandardMaterial(), new UnlitMaterial()]) {
    const root = new Group();
    root.add(new Mesh(geometry, material), new Mesh(geometry, material));
    const write = vi.fn(() => payload);
    const options = {
      materials: true,
      materialExtensionWriters: new Map([[name, write]]),
    };
    const actual = JSON.parse(exportMeshSceneGltf(root, options)) as Document;
    expect(actual.materials).toHaveLength(1);
    expect(actual.materials[0].extensions[name]).toEqual(
      expected.materials[0].extensions[name],
    );
    expect(actual.extensionsUsed).toContain(name);
    expect(write).toHaveBeenCalledExactlyOnceWith(material);
  }
});

it("invokes mesh and texture writers only for emitted definitions and validates payloads", () => {
  const map = new Texture({ width: 1, height: 1, data: new Uint8Array(4) });
  const material = new StandardMaterial({ map });
  const geometry = new BufferGeometry({
    positions: new Float32Array(9),
    uvs: new Float32Array(6),
  });
  const mesh = new Mesh(geometry, material);
  const root = new Group();
  root.add(mesh, new Mesh(geometry, material));
  const texture = vi.fn(() => ({ pixels: 1 }));
  const writeMesh = vi.fn(() => undefined);
  const options = {
    meshExtensionWriters: new Map([["VENDOR_omit", writeMesh]]),
    textureExtensionWriters: new Map([["VENDOR_tex", texture]]),
  };
  exportMeshSceneGlb(root, options);
  expect(texture).not.toHaveBeenCalled();
  expect(writeMesh).toHaveBeenCalledExactlyOnceWith(mesh);
  const doc = JSON.parse(
    exportMeshSceneGltf(root, { ...options, materials: true }),
  );
  expect(texture).toHaveBeenCalledExactlyOnceWith(map);
  expect(doc.meshes[0]).not.toHaveProperty("extensions");
  expect(doc.textures[0].extensions).toEqual({ VENDOR_tex: { pixels: 1 } });
  expect(() =>
    exportMeshSceneGlb(root, {
      materials: true,
      textureExtensionWriters: new Map([["", () => ({})]]),
    }),
  ).toThrow(/extension name/);
  expect(() =>
    exportMeshSceneGlb(root, {
      meshExtensionWriters: new Map([["VENDOR_nan", () => ({ x: NaN })]]),
    }),
  ).toThrow();
});

it("shares geometry accessors but separates mesh definitions for different authored morph names", () => {
  const geometry = new BufferGeometry({
    positions: new Float32Array(9),
    positions1: new Float32Array(9),
  });
  const root = new Group(),
    material = new StandardMaterial();
  for (const name of ["left", "right", "left"]) {
    const mesh = new Mesh(geometry, material);
    mesh.addComponent(new MorphWeights(1, [name]));
    root.add(mesh);
  }
  const doc = JSON.parse(exportMeshSceneGltf(root));
  expect(doc.nodes.slice(1).map((n: { mesh: number }) => n.mesh)).toEqual([
    0, 1, 0,
  ]);
  expect(
    doc.meshes.map(
      (m: { extras: { targetNames: string[] } }) => m.extras.targetNames,
    ),
  ).toEqual([["left"], ["right"]]);
  expect(doc.meshes[0].primitives).toEqual(doc.meshes[1].primitives);
});

it("writes authored names in the same slot order as r187 GLTFExporter", async () => {
  const geometry = new BoxGeometry();
  const rest = geometry.getAttribute("position");
  geometry.morphAttributes.position = ["right", "left"].map((name) => {
    const attr = rest.clone();
    attr.name = name;
    return attr;
  });
  const upstream = new ThreeMesh(geometry, new MeshStandardMaterial());
  installJsonFileReader();
  try {
    const ref = (await new GLTFExporter().parseAsync(upstream)) as {
      meshes: { extras: { targetNames: string[] } }[];
    };
    const pos = new Float32Array(9);
    const mesh = new Mesh(
      new BufferGeometry({
        positions: pos,
        positions1: pos,
        extraMorphTargets: [{ positions: pos }],
      }),
      new StandardMaterial(),
    );
    mesh.addComponent(new MorphWeights(2, ["right", "left"]));
    expect(JSON.parse(exportMeshSceneGltf(mesh)).meshes[0].extras).toEqual(
      ref.meshes[0].extras,
    );
  } finally {
    vi.unstubAllGlobals();
  }
});

it("matches r187 multi-scene roots and names, with visibility filtering and shared resource indices", async () => {
  const { Scene: ThreeScene } = await import("three");
  const geo = new BoxGeometry(),
    mat = new MeshStandardMaterial();
  const ng = new BufferGeometry({ positions: new Float32Array(9) }),
    nm = new StandardMaterial();
  const roots = [new Group(), new Group(), new Group()],
    refs = [new ThreeScene(), new ThreeScene(), new ThreeScene()];
  for (const [i, source] of roots.entries()) {
    source.name = refs[i].name = "view" + i;
    if (i === 2) continue;
    const native = new Mesh(ng, nm),
      r = new ThreeMesh(geo, mat);
    native.name = r.name = "mesh" + i;
    source.add(native);
    refs[i].add(r);
    const hidden = new Group(),
      hiddenRef = new ThreeGroup();
    hidden.visible = hiddenRef.visible = false;
    source.add(hidden);
    refs[i].add(hiddenRef);
  }
  installJsonFileReader();
  try {
    const ref = (await new GLTFExporter().parseAsync(refs)) as {
      scenes: { nodes?: number[]; name: string }[];
      nodes: { name: string }[];
    };
    const { createGltfLoader } = await import("@fourjs/assets");
    const native = JSON.parse(
      exportMeshSceneGltf(roots, { onlyVisible: true, materials: true }),
    );
    expect(native.scenes).toEqual(ref.scenes);
    expect(native.nodes.map((n: { name: string }) => n.name)).toEqual(
      ref.nodes.map((n) => n.name),
    );
    expect(native.meshes).toHaveLength(1);
    expect(native.materials).toHaveLength(1);
    const bytes = exportMeshSceneGlb(roots, { onlyVisible: true });
    const opened = await new GLTFLoader().parseAsync(bytes, "");
    expect(opened.scenes.map((s) => s.children.length)).toEqual([1, 1, 0]);
    const nativeAsset = await createGltfLoader().load(
      new Response(bytes),
      "models.glb",
    );
    expect(nativeAsset.scenes.map((s) => s.name)).toEqual(
      roots.map((n) => n.name),
    );
    nativeAsset.dispose();
    expect(() => exportMeshSceneGlb([])).toThrow(/at least one/);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("round-trips scene extras, optional extensions and authored default selection in r187", async () => {
  const { Scene: ThreeScene } = await import("three");
  const a = new Group(),
    b = new Group(),
    ra = new ThreeScene(),
    rb = new ThreeScene();
  b.name = rb.name = "night";
  b.metadata.gltfExtras = { weather: { fog: "dense" } };
  b.metadata.gltfExtensions = { VENDOR_weather: { intensity: 0.8 } };
  rb.userData = {
    weather: { fog: "dense" },
    gltfExtensions: b.metadata.gltfExtensions,
  };
  const reference = (await new GLTFExporter().parseAsync([ra, rb], {
    includeCustomExtensions: true,
  })) as { scenes: unknown[]; extensionsUsed: string[] };
  const options = { defaultScene: 1, includeCustomExtensions: true };
  const native = JSON.parse(exportMeshSceneGltf([a, b], options));
  expect(native.scenes).toEqual(reference.scenes);
  expect(native.extensionsUsed).toEqual(reference.extensionsUsed);
  const imported = await new GLTFLoader().parseAsync(
    exportMeshSceneGlb([a, b], options),
    "",
  );
  expect(imported.scene.name).toBe("night");
  expect(imported.scene.userData).toEqual(rb.userData);
  const omitted = JSON.parse(
    exportMeshSceneGltf([a, b], { defaultScene: null }),
  );
  expect(omitted.scene).toBeUndefined();
  expect(omitted.scenes[1].extensions).toBeUndefined();
  for (const index of [-1, 2, 0.5])
    expect(() => exportMeshSceneGltf([a, b], { defaultScene: index })).toThrow(
      /scene index/,
    );
});

it("shares compressed conversions across emitted bindings and isolates successive and failed exports", async () => {
  const texture = new Texture({
    width: 4,
    height: 4,
    format: "bc7-rgba-unorm",
    levels: [new Uint8Array(16)],
    colorSpace: "srgb",
  });
  const geometry = new BufferGeometry({
    positions: new Float32Array(9),
    uvs: new Float32Array(6),
  });
  const root = new Group();
  const first = new StandardMaterial({ map: texture, emissiveMap: texture });
  const second = new StandardMaterial({ map: texture });
  root.add(new Mesh(geometry, first), new Mesh(geometry, second));
  const unused = new Texture({
    width: 4,
    height: 4,
    format: "bc7-rgba-unorm",
    levels: [new Uint8Array(16)],
  });
  const hidden = new Mesh(geometry, new StandardMaterial({ map: unused }));
  hidden.visible = false;
  root.add(hidden);
  const calls: string[] = [];
  const options = {
    materials: true,
    onlyVisible: true,
    maxTextureSize: 2,
    beforeExport() {
      calls.push("before");
    },
    decompressTexture(source: MaterialTexture, limit: number) {
      expect(source).toBe(texture);
      expect(limit).toBe(2);
      calls.push("decode");
      return Promise.resolve({
        width: 4,
        height: 4,
        data: new Uint8Array(64).fill(127),
      });
    },
    textureExtensionWriters: new Map([
      [
        "VENDOR_source",
        (source: MaterialTexture) => {
          expect(source).toBe(texture);
          calls.push("texture");
          return { source: source.id };
        },
      ],
    ]),
    afterExport() {
      calls.push("after");
    },
  };
  expect(() => exportMeshSceneGlb(root, { materials: true })).toThrow(
    /CPU-backed/,
  );
  const doc = JSON.parse(await exportMeshSceneGltfAsync(root, options));
  expect(doc.images).toHaveLength(1);
  expect(doc.textures).toHaveLength(1);
  expect(doc.materials[0].emissiveTexture.index).toBe(
    doc.materials[1].pbrMetallicRoughness.baseColorTexture.index,
  );
  expect(calls).toEqual(["before", "decode", "texture", "after"]);
  expect(
    (await exportMeshSceneGlbAsync(root, options)).byteLength,
  ).toBeGreaterThan(0);
  expect(calls).toEqual([
    "before",
    "decode",
    "texture",
    "after",
    "before",
    "decode",
    "texture",
    "after",
  ]);
  const bytes = await exportMeshSceneGlbAsync(root, {
    ...options,
    maxTextureSize: undefined,
    decompressTexture: (_source, limit) => {
      expect(limit).toBe(Infinity);
      return { width: 1, height: 1, data: new Uint8Array(4) };
    },
  });
  expect(bytes.byteLength).toBeGreaterThan(0);
  for (const invalid of [
    null,
    { width: 0.5, height: 1, data: new Uint8Array(2) },
    { width: 1, height: NaN, data: new Uint8Array() },
    { width: 1, height: 0, data: new Uint8Array() },
    { width: 1, height: 2, data: new Uint8Array(4) },
    { width: 0, height: 1, data: new Uint8Array() },
    { width: 1, height: 1, data: new Uint16Array(2) },
  ]) {
    calls.length = 0;
    await expect(
      exportMeshSceneGltfAsync(root, {
        ...options,
        decompressTexture: () =>
          invalid as { width: number; height: number; data: Uint8Array },
      }),
    ).rejects.toThrow(/tightly packed RGBA8/);
    expect(calls).toEqual(["before"]);
  }
  calls.length = 0;
  await expect(
    exportMeshSceneGlbAsync(root, {
      ...options,
      decompressTexture: () =>
        Promise.reject(new Error("application conversion failed")),
    }),
  ).rejects.toThrow("application conversion failed");
  expect(calls).toEqual(["before"]);
  calls.length = 0;
  await expect(
    exportMeshSceneGlbAsync(root, {
      ...options,
      decompressTexture() {
        texture.dispose();
        return { width: 1, height: 1, data: new Uint8Array(4) };
      },
    }),
  ).rejects.toThrow(/live source/);
  expect(calls).toEqual(["before"]);
});
