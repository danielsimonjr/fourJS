/**
 * §78 end to end: the committed fixtures round-trip into a renderable scene
 * (A-19's closing packet, 2026-08-29).
 *
 * Two cross-package claims, each running the real seams:
 *
 * 1. **`quad.gltf` + `quad.bin`** — a `.gltf` with a *separate* buffer —
 *    loads through the `AssetManager` with the same injected `FetchLike`
 *    serving both files, instantiates into a `StandardMaterial` mesh, and
 *    draws through the real `WebglRenderer` against the recording double.
 * 2. **`skinned-column.glb`** — the GLB container — instantiates into
 *    `Bone`s and a `Skeleton`, and its `"bend"` clip plays through the
 *    `AnimationMixer` onto the instance: the elbow bone rotates and the
 *    joint palette leaves the bind pose.
 *
 * The fixtures are hand-built and committed under `tests/fixtures/gltf/`
 * (regenerable; `asset.generator` says so), so this suite also pins the
 * loader against real files rather than in-memory documents only.
 */

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import {
  AnimationMixer,
  AnimationClip,
  AnimationTrack,
  numberAdapter,
} from "@fourjs/animation";
import {
  AssetManager,
  createGltfLoader,
  createBoundedPngDecoder,
  type FetchResponse,
} from "@fourjs/assets";
import { BufferGeometry, exportGeometryGlb } from "@fourjs/geometry";
import { StandardMaterial, UnlitMaterial } from "@fourjs/materials";
import { Mesh, Texture } from "@fourjs/render";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import {
  Bone,
  MorphWeights,
  Group,
  OrthographicCamera,
  PerspectiveCamera,
  DirectionalLight,
  PointLight,
  SpotLight,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
  type Viewport,
} from "@fourjs/scene";
import { exportMeshSceneGlb, instantiateGltf } from "fourJS";
import { describe, expect, it } from "vitest";
import { validateBytes } from "gltf-validator";

import { RecordingCanvas, createRecordingGl } from "./helpers/recording-gl.js";

// §59's standard surface is a registration seam on WebGL 2 since 2026-09-11
// (owner decision; the skinning shape): one explicit call links the program,
// and the renderer compiles it on the first `StandardMaterial` draw.
// Registered for the file, as an application registers once at setup.
registerStandardPipeline();

/**
 * The fixture directory **as a URL** — see `tests/determinism/gltf-load.test.ts` for the
 * full reason. `@fourjs/assets` resolves a glTF's relative URIs against the asset's URL by
 * splitting on "/", so a native Windows path collapses the base to "" and sends
 * `quad.bin` to the process CWD.
 */
const FIXTURES = new URL("../fixtures/gltf/", import.meta.url).href;

/** A `FetchLike` over the fixtures directory — the documented wiring. */
async function fetchFile(url: string): Promise<FetchResponse> {
  // The one place that touches the filesystem, so the one place a URL becomes a path.
  const bytes = await readFile(fileURLToPath(url));
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  );
  return {
    ok: true,
    status: 200,
    arrayBuffer: () => Promise.resolve(buffer),
    text: () => Promise.resolve(bytes.toString("utf8")),
    json: () => Promise.resolve(JSON.parse(bytes.toString("utf8")) as unknown),
  };
}

/** One loader per suite run — cache identity is the loader object. */
const gltfLoader = createGltfLoader({ fetch: fetchFile });

describe("§78: a .gltf with a separate .bin becomes a renderable scene", () => {
  it("loads, instantiates, and draws through the real renderer", async () => {
    const assets = new AssetManager({ fetch: fetchFile });
    const asset = await assets.load(`${FIXTURES}quad.gltf`, gltfLoader);

    // The parse tier carried the file's content faithfully.
    // NOT rebranded to "fourJS": this asserts the FIXTURE FILE's own `extras`,
    // i.e. that the parse tier carried the document's content faithfully. The
    // string belongs to `tests/fixtures/gltf/quad.gltf`, not to our branding, so
    // it changes only if that file changes. The 2026-09-07 rebrand rewrote this
    // expectation without touching the `.gltf` (its extension was outside the
    // pass), and turned CI red.
    expect(asset.extras).toEqual({ fixture: "four.js §78 integration quad" });
    const primitive = asset.meshes[0].primitives[0];
    expect(primitive.positions).toHaveLength(12);
    // The fixture authors v top-down (image convention); the loader flips it
    // to §7a's bottom-up v, matching the texture tier's row flip.
    expect([...(primitive.uvs ?? [])]).toEqual([0, 0, 1, 0, 1, 1, 0, 1]);

    const instance = instantiateGltf(asset);
    expect(instance.scene).not.toBeNull();
    const mesh = instance.nodes[0] as Mesh<StandardMaterial>;
    expect(mesh).toBeInstanceOf(Mesh);
    expect(mesh.name).toBe("quad");
    expect(mesh.transform.position.x).toBe(0.5);
    expect(mesh.material.emissive[0]).toBeCloseTo(0.95, 12);

    // A loaded scene draws exactly like an authored one.
    const recorder = createRecordingGl();
    const renderer = new WebglRenderer();
    await renderer.initialize({ canvas: new RecordingCanvas(recorder.gl) });
    renderer.resize(256, 256);
    const scene = new Scene();
    const camera = new OrthographicCamera({
      left: -2,
      right: 2,
      bottom: -2,
      top: 2,
    });
    camera.transform.position.set(0, 0, 5);
    scene.add(camera);
    if (instance.scene !== null) {
      scene.add(instance.scene);
    }
    const views: Viewport[] = [createFullscreenViewport(camera)];
    renderer.render(scene, views);
    expect(recorder.countOf("drawElements")).toBe(1);

    assets.release(`${FIXTURES}quad.gltf`, gltfLoader);
    renderer.dispose();
  });
});

describe("§78: the GLB skinned fixture animates through the mixer", () => {
  it("plays the bend clip: the elbow rotates and the palette leaves bind", async () => {
    const assets = new AssetManager({ fetch: fetchFile });
    const asset = await assets.load(
      `${FIXTURES}skinned-column.glb`,
      gltfLoader,
    );
    const instance = instantiateGltf(asset);

    const column = instance.nodes[0] as Mesh<StandardMaterial>;
    const elbow = instance.nodes[2];
    expect(column).toBeInstanceOf(Mesh);
    expect(elbow).toBeInstanceOf(Bone);
    const skeleton = column.skeleton;
    expect(skeleton).not.toBeNull();
    expect(skeleton?.jointCount).toBe(2);

    const scene = new Scene();
    if (instance.scene !== null) {
      scene.add(instance.scene);
    }

    // Bind pose: resolve, update — the palette is the identity per joint.
    resolveWorldTransforms(scene);
    skeleton?.update(column);
    const bind = [...(skeleton?.jointMatrices ?? [])];
    expect(bind[0]).toBeCloseTo(1, 12);
    expect(bind[16 + 13]).toBeCloseTo(0, 12);

    // Play the loaded clip onto the instance (RFC 0003's binding form).
    const mixer = new AnimationMixer(instance);
    mixer.play(instance.animations[0]);
    mixer.advance(1);
    expect(elbow.transform.rotation.z).toBeCloseTo(-Math.SQRT1_2, 5);

    resolveWorldTransforms(scene);
    skeleton?.update(column);
    const bent = [...(skeleton?.jointMatrices ?? [])];
    // Joint 0 (the root) is untouched; joint 1 (the elbow) has left bind.
    for (let i = 0; i < 16; i += 1) {
      expect(bent[i]).toBeCloseTo(bind[i], 10);
    }
    // A -π/2 turn about +Z writes ±1 into the palette's rotation block.
    expect(bent[16 + 0]).toBeCloseTo(0, 5);
    expect(bent[16 + 1]).toBeCloseTo(-1, 5);
    expect(bent[16 + 4]).toBeCloseTo(1, 5);

    asset.dispose();
  });
});

it("round-trips indexed geometry, UVs and absolute morph positions through a binary glTF scene", async () => {
  const positions = new Float32Array([-1, 0, 0, 1, 0, 0, 0, 1, 0]);
  const uvs = new Float32Array([0, 0, 1, 0.25, 0.5, 1]);
  const indices = new Uint32Array([0, 1, 2]);
  const positions1 = positions.map((n) => n + 1);
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const tangents = new Float32Array([1, 0, 0, 1, 1, 0, 0, -1, 1, 0, 0, 1]);
  const geometry = new BufferGeometry({
    positions,
    normals,
    tangents,
    uvs,
    indices,
    positions1,
  });
  const data = exportGeometryGlb(geometry, "triangle");
  const manager = new AssetManager({
    fetch: () => Promise.resolve(new Response(data)),
  });
  const loader = createGltfLoader();
  const asset = await manager.load("triangle.glb", loader);
  const mesh = instantiateGltf(asset).nodes[0];
  expect(mesh).toBeInstanceOf(Mesh);
  if (!(mesh instanceof Mesh)) throw new Error("expected exported mesh");
  expect(mesh.name).toBe("triangle");
  expect(mesh.geometry.positions).toEqual(positions);
  expect(mesh.geometry.uvs).toEqual(uvs);
  expect(mesh.geometry.tangents).toEqual(tangents);
  expect(Array.from(mesh.geometry.indices!)).toEqual(Array.from(indices));
  expect(mesh.bindGeometry.positions1).toEqual(positions1);
  manager.release("triangle.glb", loader);
  manager.dispose();
  geometry.dispose();
});

async function validateSceneGlb(bytes: ArrayBuffer) {
  const { issues } = await validateBytes(new Uint8Array(bytes));
  expect(issues.numErrors, JSON.stringify(issues.messages)).toBe(0);
  expect(issues.numWarnings, JSON.stringify(issues.messages)).toBe(0);
}

it("writes a JSON-only camera GLB with automatic aspect and infinite far", async () => {
  const camera = new PerspectiveCamera({
    near: 0.25,
    far: Infinity,
    fieldOfView: 0.75,
  });
  camera.name = "wide";
  const bytes = exportMeshSceneGlb(camera, { cameras: true });
  await validateSceneGlb(bytes);
  expect(20 + new DataView(bytes).getUint32(12, true)).toBe(bytes.byteLength);
  const asset = await createGltfLoader().load(
    new Response(bytes),
    "camera.glb",
  );
  expect(asset.cameras).toHaveLength(1);
  const restored = instantiateGltf(asset).nodes[0];
  expect(restored).toBeInstanceOf(PerspectiveCamera);
  expect(restored).toMatchObject({
    name: "wide",
    near: 0.25,
    far: Infinity,
    fieldOfView: 0.75,
    autoAspect: true,
  });
  asset.dispose();
});

it("bakes camera zoom into glTF lens parameters and rejects a shifted lens", async () => {
  const group = new Group();
  const camera = new PerspectiveCamera({ fieldOfView: 1, zoom: 2 });
  group.add(
    camera,
    new OrthographicCamera({ left: -4, right: 4, top: 3, bottom: -3, zoom: 2 }),
  );
  const asset = await createGltfLoader().load(
    new Response(exportMeshSceneGlb(group, { cameras: true })),
    "zoom.glb",
  );
  const { nodes } = instantiateGltf(asset);
  expect(nodes[1]).toMatchObject({ fieldOfView: camera.getEffectiveFOV() });
  expect(nodes[2]).toMatchObject({
    left: -2,
    right: 2,
    top: 1.5,
    bottom: -1.5,
  });
  camera.filmOffset = 1;
  expect(() => exportMeshSceneGlb(group, { cameras: true })).toThrow(/shifted/);
  asset.dispose();
});

it("round-trips both authored lens types in a mesh hierarchy", async () => {
  const root = new Group();
  root.position.set(1, 2, 3);
  const geometry = new BufferGeometry({
    positions: new Float32Array([0, 0, 0]),
    mode: "points",
  });
  const material = new StandardMaterial({ roughness: 0.37 });
  const mesh = new Mesh(geometry, material);
  mesh.position.set(5, 0, 0);
  const perspective = new PerspectiveCamera({
    fieldOfView: 1.3,
    aspect: 1.5,
    autoAspect: false,
    near: 0.2,
    far: 150,
  });
  const orthographic = new OrthographicCamera({
    left: -4,
    right: 4,
    bottom: -2,
    top: 2,
    near: 0,
    far: 50,
  });
  orthographic.position.set(0, 2, 0);
  root.add(mesh, perspective);
  mesh.add(orthographic);
  const bytes = exportMeshSceneGlb(root, { materials: true, cameras: true });
  await validateSceneGlb(bytes);
  const asset = await createGltfLoader().load(new Response(bytes), "rig.glb");
  const { nodes } = instantiateGltf(asset);
  expect(nodes[1]).toBeInstanceOf(Mesh);
  expect(nodes[2]).toMatchObject({
    near: 0.2,
    far: 150,
    aspect: 1.5,
    autoAspect: false,
    fieldOfView: 1.3,
  });
  expect(nodes[3]).toBeInstanceOf(OrthographicCamera);
  expect(nodes[3]).toMatchObject({
    left: -4,
    right: 4,
    bottom: -2,
    top: 2,
    near: 0,
    far: 50,
  });
  expect(nodes[3].parent).toBe(nodes[1]);
  resolveWorldTransforms(nodes[0]);
  expect([...nodes[3].transform.worldMatrix.elements.slice(12, 15)]).toEqual([
    6, 4, 3,
  ]);
  asset.dispose();
  geometry.dispose();
  material.dispose();
});

it("round-trips directional, point and spot emitters with a camera and mesh", async () => {
  const root = new Group();
  root.position.set(1, 2, 3);
  const geometry = new BufferGeometry({
    positions: new Float32Array([0, 0, 0]),
    mode: "points",
  });
  const material = new StandardMaterial();
  const mesh = new Mesh(geometry, material),
    camera = new PerspectiveCamera();
  mesh.position.set(2, 0, 0);
  const sun = new DirectionalLight({ color: [0.5, 1, 0.25], intensity: 2 });
  sun.name = "sun";
  const bulb = new PointLight({ range: 0, intensity: 0 });
  bulb.name = "bulb";
  const spot = new SpotLight({
    range: 12,
    intensity: 7,
    color: [1, 0.25, 0.5],
    innerConeAngle: 0.12,
    outerConeAngle: 0.6,
  });
  spot.name = "key";
  spot.position.set(0, 3, 0);
  spot.rotation.set(0, Math.SQRT1_2, 0, Math.SQRT1_2);
  root.add(sun, mesh);
  mesh.add(camera, bulb, spot);
  const bytes = exportMeshSceneGlb(root, {
    lights: true,
    cameras: true,
    materials: true,
  });
  await validateSceneGlb(bytes);
  const asset = await createGltfLoader().load(
    new Response(bytes),
    "lighting.glb",
  );
  expect(asset.lights.map((light) => light.type)).toEqual([
    "directional",
    "point",
    "spot",
  ]);
  const { nodes } = instantiateGltf(asset);
  expect(nodes[2]).toBeInstanceOf(Mesh);
  expect(nodes[3]).toBeInstanceOf(PerspectiveCamera);
  const sunlight = nodes[1].children[0],
    point = nodes[4].children[0],
    cone = nodes[5].children[0];
  expect(sunlight).toBeInstanceOf(DirectionalLight);
  expect(sunlight).toMatchObject({
    name: "sun",
    intensity: 2,
    color: [0.5, 1, 0.25],
  });
  expect(point).toBeInstanceOf(PointLight);
  expect(point).toMatchObject({ name: "bulb", range: 0, intensity: 0 });
  expect(cone).toBeInstanceOf(SpotLight);
  expect(cone).toMatchObject({
    name: "key",
    range: 12,
    intensity: 7,
    color: [1, 0.25, 0.5],
    innerConeAngle: 0.12,
    outerConeAngle: 0.6,
  });
  resolveWorldTransforms(nodes[0]);
  const transform = cone.transform.worldMatrix.elements;
  expect([...transform.slice(12, 15)]).toEqual([3, 5, 3]);
  expect(transform[8]).toBeCloseTo(1);
  expect(transform[10]).toBeCloseTo(0);
  asset.dispose();
  geometry.dispose();
  material.dispose();
});

it("round-trips native unlit and masked base-color materials, vertex RGBA and embedded textures", async () => {
  const pixels = Uint8Array.of(255, 32, 64, 128);
  const texture = new Texture({
    width: 1,
    height: 1,
    data: pixels,
    colorSpace: "srgb",
  });
  const material = new UnlitMaterial({
    map: texture,
    color: [1, 0.5, 0.25, 0.75],
    transparent: true,
    vertexColors: true,
  });
  const masked = new StandardMaterial({
    unlit: true,
    alphaCutoff: 0.25,
    map: texture,
    emissive: [0, 30, 0],
    clearcoat: 1,
    ior: 2,
    vertexColors: true,
  });
  const geometry = new BufferGeometry({
    positions: Float32Array.of(0, 0, 0),
    uvs: Float32Array.of(0, 0),
    colors: Float32Array.of(1, 0.5, 1, 0.5),
    mode: "points",
  });
  const root = new Group();
  root.add(new Mesh(geometry, material), new Mesh(geometry, masked));
  const bytes = exportMeshSceneGlb(root, { materials: true });
  const { issues } = await validateBytes(new Uint8Array(bytes));
  expect(issues.numErrors, JSON.stringify(issues.messages)).toBe(0);
  const json = JSON.parse(
    new TextDecoder().decode(
      new Uint8Array(bytes, 20, new DataView(bytes).getUint32(12, true)),
    ),
  );
  expect(json.extensionsUsed).toEqual(["KHR_materials_unlit"]);
  expect(json.materials.map((m: { alphaMode: string }) => m.alphaMode)).toEqual(
    ["BLEND", "MASK"],
  );
  const wasmBinary = await readFile(
    new URL(
      "../../packages/assets/tests/fixtures/squoosh-png-3.1.1.wasm",
      import.meta.url,
    ),
  );
  const asset = await createGltfLoader({
    decodeTexture: await createBoundedPngDecoder({ wasmBinary }),
  }).load(new Response(bytes), "unlit.glb");
  const [a, b] = instantiateGltf(asset).nodes.slice(
    1,
  ) as Mesh<StandardMaterial>[];
  expect(a.material).toMatchObject({
    unlit: true,
    transparent: true,
    baseColor: [1, 0.5, 0.25, 0.75],
    vertexColors: true,
  });
  expect(b.material).toMatchObject({
    unlit: true,
    alphaCutoff: 0.25,
    emissive: [0, 0, 0],
  });
  expect(a.material.map?.data).toEqual(pixels);
  expect(b.material.map).toBe(a.material.map);
  expect(a.geometry.colors).toEqual(geometry.colors);
  asset.dispose();
  geometry.dispose();
  material.dispose();
  masked.dispose();
  texture.dispose();
});

it("round-trips a transformed hierarchy with two references to the same mesh", async () => {
  const root = new Group();
  root.name = "assembly";
  root.position.set(2, 3, 4);
  const geom = new BufferGeometry({
    positions: new Float32Array([0, 0, 0]),
    mode: "points",
  });
  const material = new StandardMaterial();
  const left = new Mesh(geom, material);
  const right = new Mesh(geom, material);
  left.name = "left";
  right.name = "right";
  left.position.set(-4, 0, 0);
  right.position.set(4, 0, 0);
  root.add(left);
  root.add(right);
  const bytes = exportMeshSceneGlb(root);
  const asset = await createGltfLoader().load(
    new Response(bytes),
    "assembly.glb",
  );
  expect(asset.meshes).toHaveLength(1);
  const instance = instantiateGltf(asset);
  expect(instance.nodes[0].children.map((node) => node.name)).toEqual([
    "left",
    "right",
  ]);
  const l = instance.nodes[1],
    r = instance.nodes[2];
  if (!(l instanceof Mesh) || !(r instanceof Mesh))
    throw new Error("missing mesh");
  expect(l.bindGeometry).toBe(r.bindGeometry);
  expect(l.bindGeometry.mode).toBe("points");
  resolveWorldTransforms(instance.nodes[0]);
  expect([...l.transform.worldMatrix.elements.slice(12, 15)]).toEqual([
    -2, 3, 4,
  ]);
  expect([...r.transform.worldMatrix.elements.slice(12, 15)]).toEqual([
    6, 3, 4,
  ]);
  asset.dispose();
  geom.dispose();
  material.dispose();
});

it("round-trips embedded PNG rows, RGBA channels, sampler reuse and transformed material slots", async () => {
  const pixels = Uint8Array.of(
    19,
    43,
    67,
    83,
    97,
    103,
    107,
    109,
    127,
    131,
    137,
    139,
    157,
    163,
    167,
    173,
  );
  const color = new Texture({
    width: 2,
    height: 2,
    data: pixels,
    colorSpace: "srgb",
    wrap: "clamp-to-edge",
    wrapS: "repeat",
    wrapT: "mirrored-repeat",
    filter: "nearest",
    minFilter: "linear-mipmap-nearest",
    mipmaps: true,
  });
  const packed = new Texture({
    width: 2,
    height: 2,
    data: pixels,
    wrap: "clamp-to-edge",
    wrapS: "repeat",
    wrapT: "mirrored-repeat",
    filter: "nearest",
    minFilter: "linear-mipmap-nearest",
    mipmaps: true,
  });
  const material = new StandardMaterial({
    map: color,
    emissiveMap: color,
    metalRoughnessMap: packed,
    normalMap: packed,
    normalMapFlipY: true,
    clearcoatNormalMapFlipY: true,
    occlusionMap: packed,
    normalScale: 0.75,
    occlusionStrength: 0.25,
    thickness: 0.85,
    dispersion: 0.82,
    diffuseRoughness: 0.375,
    diffuseRoughnessMap: packed,
    diffuseTransmission: 0.7,
    diffuseTransmissionColor: [0.125, 0.5, 1],
    diffuseTransmissionMap: packed,
    diffuseTransmissionColorMap: color,
    attenuationDistance: 2.5,
    attenuationColor: [0, 0.45, 0.9],
    thicknessMap: packed,
    sheenColor: [0.2, 0.6, 0.8],
    sheenRoughness: 0.35,
    sheenColorMap: color,
    sheenRoughnessMap: packed,
    transmission: 0.6,
    transmissionMap: packed,
    anisotropy: 0.8,
    anisotropyRotation: -0.55,
    anisotropyMap: packed,
    anisotropyMapFlipY: true,
    iridescence: 0.72,
    iridescenceIOR: 1.67,
    iridescenceThicknessRange: [130, 555],
    iridescenceMap: packed,
    iridescenceThicknessMap: packed,
    specularIntensity: 0.37,
    specularColor: [1.8, 0.3, 0.7],
    specularColorMap: color,
    specularIntensityMap: packed,
    clearcoat: 0.8,
    clearcoatRoughness: 0.4,
    clearcoatNormalScale: 0.25,
    clearcoatMap: packed,
    clearcoatRoughnessMap: packed,
    clearcoatNormalMap: packed,
    textureTransforms: {
      anisotropyMap: { texCoord: 1, rotation: 0.42 },
      iridescenceThicknessMap: { texCoord: 1, rotation: -0.27 },
      clearcoatMap: { texCoord: 1, rotation: -0.3 },
      clearcoatNormalMap: { repeat: [0.3, 0.7] },
      specularIntensityMap: { rotation: 0.23, offset: [0.4, 0.7] },
      sheenColorMap: { texCoord: 1, rotation: 0.95 },
      sheenRoughnessMap: { offset: [0.3, 0.4] },
      diffuseRoughnessMap: { texCoord: 1, repeat: [0.125, 0.5] },
      diffuseTransmissionMap: { offset: [0.125, 0.25] },
      diffuseTransmissionColorMap: { texCoord: 1, rotation: 0.4 },
      thicknessMap: { texCoord: 1, rotation: 0.6, offset: [0.25, 0.75] },
      transmissionMap: { texCoord: 1, offset: [0.25, 0.5] },
      specularColorMap: { texCoord: 1, repeat: [0.8, 0.6] },
      map: {
        texCoord: 1,
        rotation: 0.4,
        repeat: [0.8, -1.7],
        offset: [0.3, 0.7],
      },
    },
  });
  const root = new Group();
  for (const x of [1, 2]) {
    const geometry = new BufferGeometry({
      positions: Float32Array.of(x, 0, 0, x + 1, 0, 0, x, 1, 0),
      uvs: Float32Array.of(0.4, 0.9, 0, 0, 1, 0),
      uvs1: Float32Array.of(0.8, 0.2, 0, 0, 1, 0),
    });
    root.add(new Mesh(geometry, material));
  }
  const bytes = exportMeshSceneGlb(root, { materials: true });
  const document = JSON.parse(
    new TextDecoder().decode(
      new Uint8Array(bytes, 20, new DataView(bytes).getUint32(12, true)),
    ),
  );
  expect(document.images).toHaveLength(2);
  expect(document.textures).toHaveLength(2);
  expect(document.samplers).toEqual([
    { magFilter: 9728, minFilter: 9985, wrapS: 10497, wrapT: 33648 },
  ]);
  for (const image of document.images) {
    expect(image.mimeType).toBe("image/png");
    expect(document.bufferViews[image.bufferView].target).toBeUndefined();
  }
  const wasmBinary = await readFile(
    new URL(
      "../../packages/assets/tests/fixtures/squoosh-png-3.1.1.wasm",
      import.meta.url,
    ),
  );
  const asset = await createGltfLoader({
    decodeTexture: await createBoundedPngDecoder({ wasmBinary }),
  }).load(new Response(bytes), "textured.glb");
  const [a, b] = instantiateGltf(asset).nodes.slice(
    1,
  ) as Mesh<StandardMaterial>[];
  expect(b.geometry.positions[0]).toBe(2);
  expect(b.geometry.uvs).toEqual(Float32Array.of(0.4, 0.9, 0, 0, 1, 0));
  expect(b.geometry.uvs1![0]).toBeCloseTo(0.8);
  expect(b.geometry.uvs1![1]).toBeCloseTo(0.2);
  expect(
    document.materials[0].pbrMetallicRoughness.baseColorTexture.texCoord,
  ).toBe(1);
  expect(a.material.map?.data).toEqual(pixels);
  expect(a.material.metalRoughnessMap?.data).toEqual(pixels);
  expect(a.material.emissiveMap).toBe(a.material.map);
  expect(a.material.occlusionMap).toBe(a.material.normalMap);
  expect(a.material.normalMap).toBe(a.material.metalRoughnessMap);
  expect(a.material.normalScale).toBe(0.75);
  expect(a.material.occlusionStrength).toBe(0.25);
  expect(a.material.map).toMatchObject({
    colorSpace: "srgb",
    wrapS: "repeat",
    wrapT: "mirrored-repeat",
    filter: "nearest",
    minFilter: "linear-mipmap-nearest",
    mipmaps: true,
  });
  expect(a.material.normalMap?.colorSpace).toBe("linear");
  expect(document.extensionsUsed).toContain("KHR_materials_iridescence");
  expect(document.extensionsUsed).toContain("KHR_materials_anisotropy");
  expect(a.material.anisotropy).toBe(0.8);
  expect(a.material.anisotropyRotation).toBe(-0.55);
  expect(a.material.anisotropyMap).toBe(a.material.normalMap);
  expect(a.material.anisotropyMapFlipY).toBe(true);
  expect(a.material.iridescence).toBe(0.72);
  expect(a.material.iridescenceIOR).toBe(1.67);
  expect(a.material.iridescenceThicknessRange).toEqual([130, 555]);
  expect(a.material.iridescenceMap).toBe(a.material.normalMap);
  expect(a.material.iridescenceThicknessMap).toBe(a.material.normalMap);
  expect(a.material.clearcoatNormalScale).toBe(0.25);
  for (const tex of [
    a.material.clearcoatMap,
    a.material.clearcoatNormalMap,
    a.material.clearcoatRoughnessMap,
  ])
    expect(tex).toBe(a.material.normalMap);
  expect(document.extensionsUsed).toContain("KHR_materials_transmission");
  expect(document.extensionsUsed).toContain("KHR_materials_volume");
  expect(document.extensionsUsed).toContain("KHR_materials_dispersion");
  expect(a.material.dispersion).toBe(0.82);
  expect(document.extensionsUsed).toContain(
    "KHR_materials_diffuse_transmission",
  );
  expect(document.extensionsUsed).toContain("KHR_materials_diffuse_roughness");
  expect(a.material.diffuseRoughness).toBe(0.375);
  expect(a.material.diffuseRoughnessMap).toBe(a.material.normalMap);
  expect(a.material.textureTransformRows?.[155]).toBe(1);
  expect(a.material.diffuseTransmission).toBe(0.7);
  expect(a.material.diffuseTransmissionColor).toEqual([0.125, 0.5, 1]);
  expect(a.material.diffuseTransmissionMap).toBe(a.material.normalMap);
  expect(a.material.diffuseTransmissionColorMap).toBe(a.material.map);
  expect(a.material.textureTransformRows?.[147]).toBe(1);
  expect(a.material.textureTransformRows?.[138]).toBeCloseTo(0.125);
  expect(a.material.thickness).toBe(0.85);
  expect(a.material.attenuationDistance).toBe(2.5);
  expect(a.material.attenuationColor).toEqual([0, 0.45, 0.9]);
  expect(a.material.thicknessMap).toBe(a.material.normalMap);
  expect(document.extensionsUsed).toContain("KHR_materials_sheen");
  expect(a.material.sheenColor).toEqual([0.2, 0.6, 0.8]);
  expect(a.material.sheenRoughness).toBe(0.35);
  expect(a.material.sheenColorMap).toBe(a.material.map);
  expect(a.material.sheenRoughnessMap).toBe(a.material.normalMap);
  expect(a.material.transmission).toBe(0.6);
  expect(a.material.transmissionMap).toBe(a.material.normalMap);
  expect(a.material.specularIntensity).toBe(0.37);
  expect(a.material.specularColor).toEqual([1.8, 0.3, 0.7]);
  expect(a.material.specularIntensityMap).toBe(a.material.normalMap);
  expect(a.material.specularColorMap).toBe(a.material.map);
  expect(document.extensionsUsed).toContain("KHR_materials_specular");
  for (const [i, value] of material.textureTransformRows!.entries())
    expect(a.material.textureTransformRows![i]).toBeCloseTo(value, 6);
  asset.dispose();
});

it("round-trips shared PBR factors, optical IOR and HDR emissive energy", async () => {
  const geometry = new BufferGeometry({
    positions: new Float32Array([0, 0, 0]),
    mode: "points",
  });
  const group = new Group();
  const material = new StandardMaterial({
    baseColor: [0.1, 0.4, 0.6, 0.5],
    roughness: 0.3,
    metalness: 0.6,
    emissive: [4, 2, 1],
    ior: 2.1,
    transparent: true,
    opacity: 0.5,
  });
  group.add(new Mesh(geometry, material));
  group.add(new Mesh(geometry, new StandardMaterial()));
  group.add(new Mesh(geometry, material));
  const bytes = exportMeshSceneGlb(group, { materials: true });
  const asset = await createGltfLoader().load(
    new Response(bytes),
    "surfaces.glb",
  );
  expect(asset.meshes).toHaveLength(2);
  expect(asset.materials[0]).toMatchObject({
    baseColor: [0.1, 0.4, 0.6, 0.25],
    metalness: 0.6,
    roughness: 0.3,
    emissive: [4, 2, 1],
    ior: 2.1,
    transparent: true,
  });
  const document = JSON.parse(
    new TextDecoder().decode(
      new Uint8Array(bytes, 20, new DataView(bytes).getUint32(12, true)),
    ),
  ) as { accessors: unknown[] };
  expect(document.accessors).toHaveLength(1);
  asset.dispose();
});

it.each([false, true])(
  "preserves mixed vertex colour usage on shared geometry (coloured first: %s)",
  async (coloredFirst) => {
    const colors = new Float32Array([0.25, 0.5, 1, 0.125]);
    const geometry = new BufferGeometry({
      positions: new Float32Array(3),
      colors,
      mode: "points",
    });
    const colored = new StandardMaterial({
      vertexColors: true,
      alphaCutoff: 0.5,
    });
    const plain = new StandardMaterial({
      vertexColors: false,
      alphaCutoff: 0.5,
    });
    const root = new Group();
    const pair = coloredFirst ? [colored, plain] : [plain, colored];
    root.add(
      ...[...pair, ...pair].map((material) => new Mesh(geometry, material)),
    );
    const bytes = exportMeshSceneGlb(root, { materials: true });
    const document = JSON.parse(
      new TextDecoder().decode(
        new Uint8Array(bytes, 20, new DataView(bytes).getUint32(12, true)),
      ),
    ) as {
      accessors: unknown[];
      meshes: {
        primitives: { attributes: { POSITION: number; COLOR_0?: number } }[];
      }[];
    };
    expect(document.accessors).toHaveLength(2);
    const attributes = document.meshes.map(
      (mesh) => mesh.primitives[0].attributes,
    );
    expect(attributes).toHaveLength(2);
    expect(attributes[0].POSITION).toBe(attributes[1].POSITION);
    expect(attributes.map((a) => a.COLOR_0 !== undefined)).toEqual([
      coloredFirst,
      !coloredFirst,
    ]);
    const asset = await createGltfLoader().load(
      new Response(bytes),
      "mixed.glb",
    );
    const meshes = instantiateGltf(asset).nodes.slice(
      1,
    ) as Mesh<StandardMaterial>[];
    expect(meshes.map((mesh) => mesh.geometry.colors)).toEqual(
      [...pair, ...pair].map((material) =>
        material.vertexColors ? colors : undefined,
      ),
    );
    expect(meshes.every((mesh) => mesh.material.alphaCutoff === 0.5)).toBe(
      true,
    );
    expect(geometry.colors).toBe(colors);
    asset.dispose();
  },
);
it("round-trips a live glTF skeleton, its bind attributes and current joint palette", async () => {
  const source = instantiateGltf(
    await gltfLoader.load(
      await fetchFile(FIXTURES + "skinned-column.glb"),
      "source.glb",
    ),
  );
  const column = source.nodes[0] as Mesh;
  const mixer = new AnimationMixer(source).play(source.animations[0]);
  mixer.advance(0.75);
  resolveWorldTransforms(source.scene!);
  column.skeleton!.update(column);
  const lens = new PerspectiveCamera({ far: Infinity });
  const spot = new SpotLight({ range: 7, intensity: 3 });
  lens.add(spot);
  column.skeleton!.bones[1].add(lens);
  const pixels = Uint8Array.of(11, 29, 213, 255);
  const label = new Mesh(
    new BufferGeometry({
      positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
      uvs: Float32Array.of(0, 0, 1, 0, 0, 1),
    }),
    new StandardMaterial({
      map: new Texture({
        width: 1,
        height: 1,
        data: pixels,
        colorSpace: "srgb",
      }),
    }),
  );
  label.name = "joint-label";
  lens.add(label);
  const data = exportMeshSceneGlb(source.scene!, {
    materials: true,
    animations: source.animations.map((clip) => ({
      clip,
      nodes: source.nodes,
    })),
    cameras: true,
    lights: true,
  });
  const { issues } = await validateBytes(new Uint8Array(data));
  expect(issues.numErrors).toBe(0);
  // This input scene wraps the skinned mesh in an identity scene-root node.
  expect(
    issues.messages.filter((message: unknown) => {
      const issue = message as { severity: number; code: string };
      return (
        issue.severity === 1 && issue.code !== "NODE_SKINNED_MESH_NON_ROOT"
      );
    }),
  ).toEqual([]);
  const wasmBinary = await readFile(
    new URL(
      "../../packages/assets/tests/fixtures/squoosh-png-3.1.1.wasm",
      import.meta.url,
    ),
  );
  const loader = createGltfLoader({
    decodeTexture: await createBoundedPngDecoder({ wasmBinary }),
  });
  const round = instantiateGltf(
    await loader.load(new Response(data), "round.glb"),
  );
  const restoredLabel = round.nodes.find(
    (n) => n.name === "joint-label",
  ) as Mesh<StandardMaterial>;
  expect(restoredLabel.material.map?.data).toEqual(pixels);
  expect(round.animations[0].name).toBe(source.animations[0].name);
  const restoredLens = round.nodes.find(
    (node): node is PerspectiveCamera => node instanceof PerspectiveCamera,
  );
  expect(restoredLens?.far).toBe(Infinity);
  expect(restoredLens?.parent).toBeInstanceOf(Bone);
  expect(restoredLens?.children[0].children[0]).toMatchObject({
    range: 7,
    intensity: 3,
  });
  const restored = round.nodes.find(
    (node): node is Mesh => node instanceof Mesh,
  )!;
  expect(restored.skeleton!.bones.map((b) => b.name)).toEqual(
    column.skeleton!.bones.map((b) => b.name),
  );
  expect(restored.skeleton!.inverseBindMatrices).toEqual(
    column.skeleton!.inverseBindMatrices,
  );
  expect(restored.bindGeometry.joints).toEqual(column.bindGeometry.joints);
  expect(restored.bindGeometry.weights).toEqual(column.bindGeometry.weights);
  resolveWorldTransforms(round.scene!);
  restored.skeleton!.update(restored);
  for (let i = 0; i < column.skeleton!.jointMatrices.length; i++)
    expect(restored.skeleton!.jointMatrices[i]).toBeCloseTo(
      column.skeleton!.jointMatrices[i],
      5,
    );
});

it("exports the skinned column's complete bend clip and reproduces its interpolated poses", async () => {
  const source = instantiateGltf(
    await gltfLoader.load(
      await fetchFile(FIXTURES + "skinned-column.glb"),
      "source.glb",
    ),
  );
  const data = exportMeshSceneGlb(source.scene!, {
    animations: source.animations.map((clip) => ({
      clip,
      nodes: source.nodes,
    })),
  });
  const restored = instantiateGltf(
    await gltfLoader.load(new Response(data), "clip.glb"),
  );
  expect(restored.animations[0].name).toBe(source.animations[0].name);
  const expected = new AnimationMixer(source).play(source.animations[0]);
  const actual = new AnimationMixer(restored).play(restored.animations[0]);
  const skinned = restored.nodes.find((n): n is Mesh => n instanceof Mesh)!;
  for (const dt of [0.125, 0.375, 0.25]) {
    actual.advance(dt);
    expected.advance(dt);
    const a = skinned.skeleton!.bones[1].transform.rotation;
    const b = source.nodes[2].transform.rotation;
    expect(a.z).toBeCloseTo(b.z, 6);
    expect(a.w).toBeCloseTo(b.w, 6);
  }
});

it.each(["linear", "step", "hermite"] as const)(
  "round-trips %s morph animation through a two-target GLB and the native mixer",
  async (mode) => {
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const mesh = new Mesh(
      new BufferGeometry({
        positions,
        positions1: positions.slice(),
        extraMorphTargets: [{ positions: positions.slice() }],
      }),
      new StandardMaterial(),
    );
    mesh.addComponent(new MorphWeights([0.4, 0.25]));
    const track = new AnimationTrack({
      path: "morphTargetWeights.0",
      adapter: numberAdapter,
      times: [0, 1],
      values: [0.2, 0.9],
      interpolation: mode,
      inTangents: [0, 2],
      outTangents: [1, 0],
    });
    const clip = new AnimationClip({ name: "face", tracks: [track] });
    const data = exportMeshSceneGlb(mesh, { animations: [{ clip }] });
    const round = instantiateGltf(
      await gltfLoader.load(new Response(data), "face.glb"),
    );
    const mixer = new AnimationMixer(round).play(round.animations[0]);
    mixer.advance(0.375);
    expect(round.morphWeights[0]![0]).toBeCloseTo(track.sample(0.375, 0), 6);
    expect(round.morphWeights[0]![1]).toBeCloseTo(0.25);
    const second = exportMeshSceneGlb(round.scene!, {
      animations: [{ clip: round.animations[0], nodes: round.nodes }],
    });
    const restored = await gltfLoader.load(
      new Response(second),
      "restored.glb",
    );
    expect(restored.animations[0].channels[0].interpolation).toBe(mode);
  },
);
it("round-trips arbitrary node extras and isolates metadata between instances", async () => {
  const root = new Group();
  const values = [
    { display: { labels: ["a", "b"] } },
    [1, false],
    0,
    null,
    "marker",
  ];
  for (const extras of values) {
    const child = new Group();
    child.metadata["gltfExtras"] = extras;
    root.add(child);
  }
  root.metadata["runtimeOnly"] = () => {};
  const bytes = exportMeshSceneGlb(root);
  const asset = await createGltfLoader().load(
    new Response(bytes),
    "metadata.glb",
  );
  expect(asset.nodes.map((n) => n.extras)).toEqual([undefined, ...values]);
  const first = instantiateGltf(asset),
    second = instantiateGltf(asset);
  const data = first.nodes[1].metadata["gltfExtras"] as {
    display: { labels: string[] };
  };
  data.display.labels.push("edited");
  expect(second.nodes[1].metadata["gltfExtras"]).toEqual(values[0]);
  expect(asset.nodes[1].extras).toEqual(values[0]);
  const edited = await createGltfLoader().load(
    new Response(exportMeshSceneGlb(first.nodes[0])),
    "edited.glb",
  );
  expect(edited.nodes[1].extras).toEqual(data);
  root.metadata["gltfExtras"] = root;
  expect(() => exportMeshSceneGlb(root)).toThrow();
});

it("writes tangent morph displacements as validator-compliant VEC3 accessors", async () => {
  const geometry = new BufferGeometry({
    positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
    normals: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1),
    uvs: Float32Array.of(0, 0, 1, 0, 0, 1),
    tangents: Float32Array.of(1, 0, 0, -1, 1, 0, 0, -1, 1, 0, 0, -1),
    tangents1: Float32Array.of(0, 1, 0, 0, 1, 0, 0, 1, 0),
  });
  const mesh = new Mesh(geometry, new StandardMaterial());
  mesh.addComponent(new MorphWeights([0.5]));
  const bytes = exportMeshSceneGlb(mesh);
  const { issues } = await validateBytes(new Uint8Array(bytes));
  expect(issues.numErrors, JSON.stringify(issues.messages)).toBe(0);
  const data = new DataView(bytes);
  const json = JSON.parse(
    new TextDecoder().decode(
      new Uint8Array(bytes, 20, data.getUint32(12, true)),
    ),
  );
  const [target] = json.meshes[0].primitives[0].targets;
  expect(Object.keys(target)).toEqual(["TANGENT"]);
  expect(json.accessors[target.TANGENT]).toMatchObject({
    type: "VEC3",
    count: 3,
    componentType: 5126,
  });
});

it("instantiates a quantized interleaved GLB at the r187 reference pose", async () => {
  const asset = await new AssetManager({ fetch: fetchFile }).load(
    FIXTURES + "quantized/interleaved.glb",
    gltfLoader,
  );
  const instance = instantiateGltf(asset),
    mesh = instance.nodes[0] as Mesh;
  const g = mesh.bindGeometry;
  expect([...g.positions.slice(0, 3)]).toEqual([-100, -100, 0]);
  expect([...g.positions1!.slice(0, 3)]).toEqual([-105, -98, 0]);
  expect([...g.uvs!.slice(0, 2)]).toEqual([-100, 26]);
  expect([...g.uvs1!.slice(0, 2)]).toEqual([0, 0]);
  expect(g.tangents![0]).toBeCloseTo(Math.SQRT1_2, 6);
  expect(g.tangents![3]).toBe(-1);
  expect(g.normals1![0]).toBeCloseTo(-4 / 127, 6);
  expect(g.tangents1![1]).toBeCloseTo(Math.SQRT1_2 + 3 / 127, 6);
  resolveWorldTransforms(instance.scene!);
  const world = mesh.transform.worldMatrix.elements;
  const result = Array.from(
    mesh.geometry.positions.slice(0, 3),
    (value, i) => value * world[i * 5] + world[12 + i],
  );
  expect(result[0]).toBeCloseTo(0.975, 6);
  expect(result[1]).toBeCloseTo(2.01, 6);
  expect(result[2]).toBe(-5);
  asset.dispose();
});
