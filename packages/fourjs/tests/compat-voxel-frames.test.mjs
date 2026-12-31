import { readFileSync } from "node:fs";
import { it, expect, vi, afterEach } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";
import { MD2Loader } from "../src/compat/addons/loaders/MD2Loader.js";
import {
  VOXLoader,
  VOXMesh,
  VOXData3DTexture,
  buildMesh,
  buildData3DTexture,
} from "../src/compat/addons/loaders/VOXLoader.js";

const reference = recorded(
  new URL("../../assets/tests/vox-volume.test.mjs", import.meta.url),
);
const vox = (name) =>
  Uint8Array.from(
    readFileSync(
      new URL(
        "../../assets/tests/fixtures/vox/" + name + ".vox",
        import.meta.url,
      ),
    ),
  ).buffer;

// Three corners, one layer of UVs and an X translation in every frame.
function md2(count = 2) {
  const end = 92 + 52 * count;
  const bytes = new Uint8Array(end),
    view = new DataView(bytes.buffer);
  [
    844121161,
    8,
    16,
    16,
    52,
    0,
    3,
    3,
    1,
    0,
    count,
    68,
    68,
    80,
    92,
    end,
    end,
  ].forEach((value, i) => view.setInt32(i * 4, value, true));
  [0, 0, 16, 0, 0, 16, 0, 1, 2, 0, 1, 2].forEach((value, i) =>
    view.setUint16(68 + 2 * i, value, true),
  );
  for (let i = 0; i < count; i++) {
    const start = 92 + 52 * i;
    [1, 1, 1, 4 * i, 0, 0].forEach((v, k) =>
      view.setFloat32(start + 4 * k, v, true),
    );
    bytes.set(
      new TextEncoder().encode("walk" + String(i).padStart(2, "0")),
      start + 24,
    );
    bytes.set([0, 0, 0, 32, 1, 0, 0, 32, 0, 0, 1, 32], start + 40);
  }
  return bytes.buffer;
}
afterEach(() => vi.unstubAllGlobals());
it("plays named absolute MD2 poses and interpolates back to the start", () => {
  const loader = new MD2Loader();
  const geometry = loader.parse(md2());
  expect(geometry.getAttribute("position").count).toBe(3);
  expect(geometry.userData.skins).toEqual([]);
  expect(geometry.morphAttributes.position.map((p) => p.name)).toEqual([
    "walk00",
    "walk01",
  ]);
  expect(geometry.morphAttributes.normal[1].name).toBe("walk01");
  const [clip] = geometry.animations;
  expect(clip.name).toBe("walk");
  expect(clip.duration).toBeCloseTo(0.2);
  const copy = geometry.clone();
  expect(copy.animations[0]).not.toBe(clip);
  expect(copy.animations[0].tracks[0].values).toEqual(clip.tracks[0].values);
  expect(copy.animations[0].tracks[0].values).not.toBe(clip.tracks[0].values);
  const blank = new F.BufferGeometry();
  copy.copy(blank);
  blank.dispose();
  expect(copy.animations).toEqual([]);
  copy.dispose();
  const mesh = new F.Mesh(geometry);
  expect(geometry.getAttribute("normal").getZ(0)).toBeGreaterThan(0.9);
  const front = new F.Raycaster(
    new F.Vector3(0.25, 0.25, 1),
    new F.Vector3(0, 0, -1),
  );
  expect(front.intersectObject(mesh)).toHaveLength(1);
  const back = new F.Raycaster(
    new F.Vector3(0.25, 0.25, -1),
    new F.Vector3(0, 0, 1),
  );
  expect(back.intersectObject(mesh)).toHaveLength(0);
  const mixer = new F.AnimationMixer(mesh);
  mixer.clipAction(clip).play();
  const point = new F.Vector3();
  for (const [time, x] of [
    [0, 0],
    [0.05, 2],
    [0.1, 4],
    [0.175, 1],
    [0.2, 0],
  ]) {
    mixer.setTime(time);
    mesh.getVertexPosition(0, point);
    expect(point.x).toBeCloseTo(x, 5);
  }
  mixer.stopAllAction();
  mesh.dispose();
  mesh.material.dispose();
  geometry.dispose();
  expect(() => loader.parse(md2(2049))).toThrow(/channels/);
  expect(() => loader.parse(new ArrayBuffer(16))).toThrow(/length/);
});
it("retains shared objects, scene transforms, layer visibility and palette alpha", () => {
  const result = new VOXLoader().parse(vox("shared"));
  const meshes = [];
  result.scene.traverse((node) => {
    if (node.isMesh) meshes.push(node);
  });
  expect(meshes).toHaveLength(2);
  const [front, hidden] = meshes;
  expect(front.geometry).toBe(hidden.geometry);
  expect(front.material).toBe(hidden.material);
  expect(front.material.transparent).toBe(true);
  expect(front.geometry.getAttribute("color").itemSize).toBe(4);
  expect(result.scene.getObjectByName("front").position.toArray()).toEqual([
    1, 3, -2,
  ]);
  expect(result.scene.getObjectByName("hidden").visible).toBe(false);
  const chunk = result.chunks[0];
  expect(chunk.size).toEqual({ x: 2, y: 1, z: 1 });
  chunk.palette[1] = 0xff0000ff;
  const independent = buildMesh(chunk);
  expect(independent).toBeInstanceOf(VOXMesh);
  expect(independent.geometry.getAttribute("color").itemSize).toBe(3);
  expect(independent.geometry.getAttribute("color").getX(0)).toBe(1);
  expect(independent.geometry.getAttribute("color").getY(0)).toBe(0);
  const clone = independent.clone();
  expect(clone.geometry).toBe(independent.geometry);
  const owned = front.geometry.native;
  hidden.material = independent.material;
  result.dispose();
  result.dispose();
  expect(owned.disposed).toBe(true);
  expect(independent.geometry.native.disposed).toBe(false);
  expect(independent.material.native.disposed).toBe(false);
  clone.dispose();
  independent.dispose();
  independent.geometry.dispose();
  independent.material.dispose();
});
it("matches every r187 voxel, including occupied cells invisible to the surface mesh", () => {
  const result = new VOXLoader().parse(vox("occupancy"));
  const volume = buildData3DTexture(result.chunks[0]);
  expect(volume).toBeInstanceOf(VOXData3DTexture);
  const ref = reference("occupancy volume");
  expect(volume.native).toMatchObject({
    width: ref.width,
    height: ref.height,
    depth: ref.depth,
    format: "r8unorm",
    filter: "linear",
    minFilter: "nearest",
  });
  expect(volume.native.data).toEqual(ref.data);
  result.dispose();
  volume.dispose();
});
it("rejects malformed edits before mesh creation", () => {
  const {
    chunks: [chunk],
    dispose,
  } = new VOXLoader().parse(vox("shared"));
  expect(() => buildMesh({ ...chunk, palette: [] })).toThrow(/palette/);
  const palette = chunk.palette.slice();
  palette[2] = NaN;
  expect(() => buildMesh({ ...chunk, palette })).toThrow(/palette/);
  expect(() =>
    buildData3DTexture({ ...chunk, size: { x: 512, y: 1, z: 1 } }),
  ).toThrow(/model/);
  expect(() =>
    buildMesh({ ...chunk, data: new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1]) }),
  ).toThrow(/duplicate/);
  dispose();
});
it("uses the loading manager for both formats and reports malformed bytes", async () => {
  const manager = new F.LoadingManager(),
    fail = vi.fn();
  manager.onError = fail;
  manager.setURLModifier((file) => "local/" + file);
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (url) =>
        new Response(
          url === "local/actor"
            ? md2()
            : url === "local/model"
              ? vox("shared")
              : new ArrayBuffer(4),
        ),
    ),
  );
  const [actor, model] = await Promise.all([
    new MD2Loader(manager).loadAsync("actor"),
    new VOXLoader(manager).loadAsync("model"),
  ]);
  expect(actor.animations[0].name).toBe("walk");
  expect(model.chunks.length).toBe(1);
  await expect(new VOXLoader(manager).loadAsync("bad")).rejects.toThrow(/VOX/);
  expect(fail).toHaveBeenCalledOnce();
  model.dispose();
  actor.dispose();
});
