import { afterEach, expect, it, vi } from "vitest";
import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { buildRenderList, RenderBatcher } from "@fourjs/render";
import { resolveWorldTransforms } from "@fourjs/scene";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { GLTFExporter } from "../src/compat/addons/exporters/GLTFExporter.js";
import { OBJExporter } from "../src/compat/addons/exporters/OBJExporter.js";
import { STLExporter } from "../src/compat/addons/exporters/STLExporter.js";
import { instanceBatching } from "../src/compat/instance-batching.js";
import * as F from "../src/compat/webgpu.js";

afterEach(() => vi.restoreAllMocks());

function poses(mesh) {
  mesh.syncResources();
  resolveWorldTransforms(mesh.native);
  return buildRenderList(mesh.native, []);
}

it("loads the r187 instance document and matches its copied colors, bounds and sorted instance hits", () => {
  const ref = recorded(
    new URL("./r187-instance-edits.test.mjs", import.meta.url).href,
  ).inOrder("retains per-instance colors, bounds");
  const mesh = new F.ObjectLoader().parse(ref("document"));
  expect(mesh).toBeInstanceOf(F.Mesh);
  expect(mesh).toBeInstanceOf(F.InstancedMesh);
  expect(mesh.isInstancedMesh).toBe(true);
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  const copy = mesh.clone();
  expect(copy.geometry).toBe(mesh.geometry);
  expect(copy.material).toBe(mesh.material);
  expect(copy.children).toEqual([]);
  expect(copy.boundingBox).not.toBe(mesh.boundingBox);
  expect(copy.boundingSphere).not.toBe(mesh.boundingSphere);
  mesh.setMatrixAt(0, new F.Matrix4().makeTranslation(9, 0, 0));
  mesh.setColorAt(0, new F.Color(0));
  expect(mesh.boundingBox).toBeNull();
  expect(mesh.boundingSphere).toBeNull();
  expect(copy.boundingBox.min.toArray()).toEqual([-1, -1, -2]);
  expect(copy.boundingBox.max.toArray()).toEqual([1, 1, 0]);
  const draws = poses(copy);
  expect(draws).toHaveLength(3);
  draws.forEach((item, i) => {
    const color = new F.Color();
    copy.getColorAt(i, color);
    expect(color.toArray()).toEqual(ref("color"));
    expect(item.material.color.slice(0, 3)).toEqual(color.toArray());
  });
  expect(copy.boundingSphere.radius).toBeCloseTo(ref("sphere radius"), 6);
  copy.boundingSphere.center
    .toArray()
    .forEach((v) => expect(v).toBeCloseTo(ref("sphere center"), 10));
  const picker = new F.Raycaster(new F.Vector3(0.1, 0.25, 4));
  const hits = picker.intersectObject(copy, false);
  expect(hits.map((h) => h.distance)).toEqual([4, 5, 6]);
  expect(hits.map((h) => h.instanceId)).toEqual([0, 1, 2]);
  expect(hits.every((h) => h.object === copy)).toBe(true);
  copy.material.wireframe = true;
  expect(picker.intersectObject(copy).map((h) => h.instanceId)).toEqual([
    0, 1, 2,
  ]);
  expect(poses(copy)[0].geometry.mode).toBe("lines");
  copy.dispose();
  mesh.dispose();
});

it("transforms subtrees, tracks layer membership and bounds inactive records out of the scene", () => {
  const mesh = new F.InstancedMesh(
    new F.PlaneGeometry(2, 2),
    new F.MeshBasicMaterial(),
    3,
  );
  const scene = new F.Scene().add(mesh);
  scene.position.x = 1;
  mesh.position.set(1, 0, -4);
  mesh.setMatrixAt(0, new F.Matrix4().makeScale(2, 3, 1).setPosition(5, 0, 0));
  mesh.setMatrixAt(1, new F.Matrix4().makeTranslation(11, 0, -1));
  mesh.setMatrixAt(2, new F.Matrix4().makeTranslation(-50, 0, 0));
  mesh.count = 2;
  const box = new F.Box3().setFromObject(scene);
  expect(box.min.toArray()).toEqual([5, -3, -5]);
  expect(box.max.toArray()).toEqual([14, 3, -4]);
  expect(new F.Box3().expandByObject(scene, true).equals(box)).toBe(true);
  mesh.computeBoundingBox();
  expect(mesh.boundingBox.min.toArray()).toEqual([3, -3, -1]);
  const camera = new F.OrthographicCamera(4, 15, 4, -4, 0.1, 10);
  const frustum = new F.Frustum().setFromProjectionMatrix(
    camera.projectionMatrix,
  );
  expect(mesh.intersectsFrustum(frustum)).toBe(true);
  const ray = new F.Raycaster(new F.Vector3(7.1, 0.3, 0));
  expect(ray.intersectObject(scene)[0]).toMatchObject({
    instanceId: 0,
    distance: 4,
  });
  mesh.layers.set(2);
  expect(ray.intersectObject(scene)).toEqual([]);
  ray.layers.enable(2);
  ray.far = 3;
  expect(ray.intersectObject(scene)).toEqual([]);
  ray.far = 4.5;
  expect(ray.intersectObject(scene)).toHaveLength(1);
  mesh.instanceMatrix.array[12] = 15;
  mesh.instanceMatrix.needsUpdate = false;
  mesh.instanceMatrix.needsUpdate = true;
  expect(mesh.instanceMatrix.version).toBe(1);
  expect(mesh.boundingBox).toBeNull();
  expect(ray.intersectObject(scene)).toEqual([]);
  expect(new F.Box3().setFromObject(scene).max.x).toBe(19);
  mesh.count = 0;
  expect(poses(mesh)).toHaveLength(0);
  expect(mesh.intersectsFrustum(frustum)).toBe(false);
  expect(new F.Box3().setFromObject(scene).isEmpty()).toBe(true);
  mesh.computeBoundingSphere();
  expect(mesh.boundingSphere.isEmpty()).toBe(true);
  mesh.count = 3;
  expect(poses(mesh)).toHaveLength(3);
  expect(ray.intersectObject(scene)).toEqual([]);
  mesh.dispose();
});

it("bounds native staging and never folds adjacent ordinary draws into an instanced run", () => {
  const geometry = new F.PlaneGeometry(),
    material = new F.MeshStandardMaterial();
  const mesh = new F.InstancedMesh(geometry, material, 1025);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.layers.set(7);
  mesh.renderOrder = 5;
  mesh.position.z = -2;
  mesh.setMatrixAt(1, new F.Matrix4().makeTranslation(3, 0, -5));
  const draws = poses(mesh);
  expect(draws).toHaveLength(1025);
  expect(draws[0].geometry).toBe(geometry.native);
  expect(draws[0].material).toBe(material.native);
  expect(draws[0]).toMatchObject({
    castShadow: true,
    receiveShadow: true,
    frustumCulled: false,
    layers: 128,
    renderOrder: 5,
  });
  const ordinary = new F.Mesh(geometry, material);
  const neighbors = poses(ordinary);
  const batcher = instanceBatching(new RenderBatcher());
  expect(batcher.next(draws, 0)).toBeNull();
  const run = batcher.nextInstanced(draws, 0);
  expect(run.items).toBe(1024);
  expect([...run.instances.slice(12, 15)]).toEqual([0, 0, -2]);
  expect([...run.instances.slice(37, 40)]).toEqual([3, 0, -7]);
  expect(batcher.nextInstanced(draws, 1024)).toBeNull();
  expect(batcher.nextInstanced(neighbors, 0)).toBeNull();
  expect(batcher.nextInstanced([], 0)).toBeNull();
  const a = new F.InstancedMesh(geometry, material, 2);
  const list = [...poses(a), ...neighbors];
  expect(batcher.nextInstanced(list, 0).items).toBe(2);
  expect(batcher.nextInstanced(list, 1)).toBeNull();
  a.material = new F.MeshBasicMaterial();
  const basic = poses(a);
  expect(batcher.nextInstanced(basic, 0)).toBeNull();
  expect(batcher.next(basic, 0).items).toBe(2);
  mesh.dispose();
  a.dispose();
});

it("shares tints, propagates live material edits and disposes only derived resources", () => {
  const geometry = new F.BoxGeometry(),
    material = new F.MeshPhysicalMaterial({ roughness: 0.25, clearcoat: 0.7 });
  const mesh = new F.InstancedMesh(geometry, material, 3);
  const white = new F.Color(0);
  mesh.getColorAt(2, white);
  expect(white.toArray()).toEqual([1, 1, 1]);
  expect(mesh.clone().instanceColor).toBeNull();
  material.userData.callback = () => {};
  for (let i = 0; i < 2; i++) mesh.setColorAt(i, new F.Color(0.25, 0.5, 1));
  let draws = poses(mesh);
  const tint = draws[0].material;
  expect(tint).toBe(draws[1].material);
  expect(draws[2].material).toBe(material.native);
  expect(tint).toMatchObject({ roughness: 0.25, clearcoat: 0.7 });
  material.color.setRGB(1, 0.5, 0.25);
  material.roughness = 0.8;
  material.depthWrite = false;
  draws = poses(mesh);
  expect(draws[0].material).toBe(tint);
  expect(tint.baseColor.slice(0, 3)).toEqual([0.25, 0.25, 0.25]);
  expect(tint).toMatchObject({ roughness: 0.8, depthWrite: false });
  mesh.instanceColor = null;
  expect(poses(mesh)[0].material).toBe(material.native);
  expect(tint.disposed).toBe(true);
  mesh.geometry = new F.PlaneGeometry();
  expect(poses(mesh)[0].geometry).toBe(mesh.geometry.native);
  mesh.setColorAt(1, new F.Color(0xff0000));
  const replacement = poses(mesh)[1].material;
  mesh.material = new F.MeshStandardMaterial();
  expect(poses(mesh)[1].material.baseColor.slice(0, 3)).toEqual([1, 0, 0]);
  mesh.material = new F.MeshBasicMaterial();
  const final = poses(mesh)[1].material;
  expect(replacement.disposed).toBe(true);
  const released = vi.fn();
  mesh.addEventListener("dispose", released);
  mesh.dispose();
  expect(released).toHaveBeenCalledTimes(1);
  expect(final.disposed).toBe(true);
  expect(material.native.disposed).toBe(false);
  expect(geometry.native.disposed).toBe(false);
  expect(mesh.geometry.native.disposed).toBe(false);
  expect(mesh.material.native.disposed).toBe(false);
});

it("round trips active count, capacity, transforms and colors with authored children and shared resources", () => {
  const geometry = new F.BoxGeometry(),
    material = new F.MeshBasicMaterial();
  const mesh = new F.InstancedMesh(geometry, material, 2);
  const child = new F.Mesh(geometry, material);
  mesh.add(child);
  mesh.setMatrixAt(1, new F.Matrix4().makeTranslation(1, 2, 3));
  mesh.setColorAt(1, new F.Color(0.5, 1, 0.5));
  mesh.count = 1;
  poses(mesh);
  mesh.instanceMatrix.setUsage(F.DynamicDrawUsage);
  mesh.instanceMatrix.name = "poses";
  mesh.instanceColor.name = "tints";
  const document = mesh.toJSON();
  expect(document.object.children).toHaveLength(1);
  expect(document.object.count).toBe(1);
  const restored = new F.ObjectLoader().parse(document);
  expect(restored.count).toBe(1);
  expect(restored.instanceMatrix.count).toBe(2);
  expect(restored.instanceMatrix.name).toBe("poses");
  expect(restored.instanceMatrix.usage).toBe(F.DynamicDrawUsage);
  expect(restored.instanceColor.name).toBe("tints");
  expect(restored.geometry).toBe(restored.children[0].geometry);
  expect(restored.material).toBe(restored.children[0].material);
  expect(restored.instanceColor.array).toEqual(mesh.instanceColor.array);
  restored.count = 2;
  const matrix = new F.Matrix4();
  restored.getMatrixAt(1, matrix);
  expect(matrix.elements.slice(12, 15)).toEqual(Float64Array.of(1, 2, 3));
  mesh.instanceColor = null;
  expect(new F.ObjectLoader().parse(mesh.toJSON()).instanceColor).toBeNull();
  mesh.dispose();
  restored.dispose();
});

it("rejects invalid dimensions, stream data and indices before drawing", () => {
  const geometry = new F.BufferGeometry(),
    material = new F.MeshBasicMaterial();
  for (const n of [-1, 1.5, Infinity, 100001])
    expect(() => new F.InstancedMesh(geometry, material, n)).toThrow(
      RangeError,
    );
  const mesh = new F.InstancedMesh(geometry, material, 1);
  mesh.computeBoundingSphere();
  expect(mesh.boundingSphere.isEmpty()).toBe(true);
  expect(mesh.instanceMatrix.setUsage(F.DynamicDrawUsage).usage).toBe(
    F.DynamicDrawUsage,
  );
  expect(() => mesh.instanceMatrix.setUsage(0)).toThrow();
  expect(() => (mesh.count = 2)).toThrow();
  expect(() => mesh.getColorAt(-1, new F.Color())).toThrow();
  expect(() => mesh.setMatrixAt(1, new F.Matrix4())).toThrow();
  expect(() => mesh.setColorAt(0, new F.Color(1e80, 0, 0))).toThrow(/finite/);
  expect(() =>
    mesh.setMatrixAt(0, new F.Matrix4().makeTranslation(1e300, 0, 0)),
  ).toThrow();
  mesh.material = new F.LineBasicMaterial();
  expect(() => mesh.syncResources()).toThrow(/material/);
  mesh.material = material;
  mesh.geometry = new F.BufferGeometry(
    new NativeGeometry({
      positions: new Float32Array(9),
      positions1: new Float32Array(9),
    }),
  );
  expect(() => mesh.syncResources()).toThrow(/rigid/);
  mesh.geometry.dispose();
  mesh.geometry = geometry;
  mesh.instanceMatrix.array[7] = 1;
  expect(() => mesh.syncResources()).toThrow(/affine/);
  mesh.instanceColor = new F.InstancedBufferAttribute(new Float32Array(2), 2);
  expect(() => mesh.syncResources()).toThrow(/color/);
  mesh.dispose();
  const valid = new F.InstancedMesh(new F.BoxGeometry(), material, 1);
  valid.setColorAt(0, new F.Color());
  const input = valid.toJSON();
  for (const change of [
    (d) => (d.count = 2),
    (d) => (d.instanceMatrix.itemSize = 4),
    (d) => (d.instanceMatrix.array[0] = 1e80),
    (d) => (d.instanceMatrix.array[15] = 0),
    (d) => (d.instanceColor.array = []),
    (d) => (d.instanceColor.meshPerAttribute = 2),
    (d) => (d.children = [{}]),
  ]) {
    const doc = structuredClone(input);
    change(doc.object);
    expect(() => new F.ObjectLoader().parse(doc)).toThrow();
  }
  valid.dispose();
});

it("fails explicitly when an exporter cannot preserve a set of authored instances", async () => {
  const mesh = new F.InstancedMesh(
    new F.PlaneGeometry(),
    new F.MeshBasicMaterial(),
    2,
  );
  expect(() => new OBJExporter().parse(mesh)).toThrow(/InstancedMesh/);
  expect(() => new STLExporter().parse(mesh)).toThrow(/InstancedMesh/);
  await expect(new GLTFExporter().parseAsync(mesh)).rejects.toThrow(
    /InstancedMesh/,
  );
  mesh.dispose();
});

it.each([
  [F.WebGLRenderer, WebglRenderer],
  [F.WebGPURenderer, WebgpuRenderer],
])(
  "enables a scoped batch planner on %s only for multiple instances",
  async (Renderer, Backend) => {
    const proto = Backend.prototype;
    vi.spyOn(proto, "initialize").mockResolvedValue();
    if (Renderer === F.WebGLRenderer)
      vi.spyOn(proto, "initialized", "get").mockReturnValue(true);
    vi.spyOn(proto, "render").mockImplementation(() => {});
    vi.spyOn(proto, "resize").mockImplementation(() => {});
    const renderer = new Renderer({
      canvas: { width: 32, height: 32, getContext: () => null },
    });
    await renderer.init();
    renderer.outputColorSpace = F.LinearSRGBColorSpace;
    const scene = new F.Scene();
    const mesh = new F.InstancedMesh(
      new F.PlaneGeometry(),
      new F.MeshStandardMaterial(),
      3,
    );
    const camera = new F.PerspectiveCamera();
    scene.add(mesh);
    mesh.count = 1;
    renderer.render(scene, camera);
    expect(renderer.native.batching).toBeNull();
    mesh.count = 3;
    renderer.render(scene, camera);
    const batch = renderer.native.batching;
    expect(
      batch.nextInstanced(buildRenderList(scene.native, []), 0).items,
    ).toBe(3);
    const ordinary = new F.Mesh(mesh.geometry, mesh.material);
    scene.clear().add(ordinary, ordinary.clone());
    renderer.render(scene, camera);
    expect(
      batch.nextInstanced(buildRenderList(scene.native, []), 0),
    ).toBeNull();
    renderer.dispose();
    mesh.dispose();
  },
);
