import { describe, expect, it } from "vitest";
import {
  AnimationClip,
  BoxGeometry,
  Color,
  DataTexture,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Plane,
  Scene,
  Vector3,
  VectorKeyframeTrack,
  Vector4,
} from "../src/compat/three.js";
import { Sky } from "../src/compat/addons/objects/Sky.js";
import { GroundedSkybox } from "../src/compat/addons/objects/GroundedSkybox.js";
import { ShadowMesh } from "../src/compat/addons/objects/ShadowMesh.js";
import {
  Lensflare,
  LensflareElement,
} from "../src/compat/addons/objects/Lensflare.js";
import {
  MarchingCubes,
  edgeTable,
  triTable,
} from "../src/compat/addons/objects/MarchingCubes.js";
import { PositionalAudioHelper } from "../src/compat/addons/helpers/PositionalAudioHelper.js";
import { AnimationPathHelper } from "../src/compat/addons/helpers/AnimationPathHelper.js";
import { ViewHelper } from "../src/compat/addons/helpers/ViewHelper.js";
import { setKelvin } from "../src/compat/addons/utils/ColorUtils.js";
import {
  gosper,
  hilbert2D,
  hilbert3D,
} from "../src/compat/addons/utils/GeometryUtils.js";
import { frameCorners } from "../src/compat/addons/utils/CameraUtils.js";
import { radixSort } from "../src/compat/addons/utils/SortUtils.js";
import { WorkerPool } from "../src/compat/addons/utils/WorkerPool.js";
import { unwrapUVs } from "../src/compat/addons/utils/unwrapUVs.js";

describe("compat scene objects: Sky, GroundedSkybox, ShadowMesh, Lensflare, MarchingCubes", () => {
  it("builds AtmosphericSky-backed Sky and GroundedSkybox", () => {
    const sky = new Sky();
    expect(sky.isSky).toBe(true);
    expect(sky.material.uniforms.turbidity.value).toBe(2);
    sky.material.uniforms.sunPosition.value.set(0, 0.5, -1);
    sky.update();
    expect(sky.skyTexture.dimension).toBe("cube");
    sky.dispose();

    const pano = new DataTexture(new Uint8Array(8 * 4 * 4).fill(200), 8, 4);
    const ground = new GroundedSkybox(pano, 15, 100, 8);
    expect(ground.geometry.getAttribute("position").count).toBeGreaterThan(20);
    // Floor vertices should clamp at -height (-15)
    const pos = ground.geometry.getAttribute("position").array;
    let minY = Infinity;
    for (let i = 1; i < pos.length; i += 3) minY = Math.min(minY, pos[i]);
    expect(minY).toBeCloseTo(-15, 3);
    ground.geometry.dispose();
    ground.material.dispose();
    pano.dispose();
  });

  it("projects planar shadows with ShadowMesh.update", () => {
    const caster = new Mesh(
      new BoxGeometry(1, 1, 1),
      new MeshStandardMaterial(),
    );
    caster.position.set(0, 2, 0);
    caster.updateMatrixWorld(true);
    const shadow = new ShadowMesh(caster);
    expect(shadow.isShadowMesh).toBe(true);
    expect(shadow.matrixAutoUpdate).toBe(false);
    const plane = new Plane(new Vector3(0, 1, 0), 0);
    const light = new Vector4(0, 10, 0, 1);
    shadow.update(plane, light);
    // Projecting (0, 2, 0) onto y=0 from (0, 10, 0) must land on y=0
    const projected = new Vector3(0, 0, 0).applyMatrix4(shadow.matrix);
    expect(projected.y).toBeCloseTo(0, 5);
    shadow.dispose();
    caster.geometry.dispose();
    caster.material.dispose();
  });

  it("manages Lensflare elements and extracts MarchingCubes metaball geometry", () => {
    const tex = new DataTexture(new Uint8Array(4).fill(255), 1, 1);
    const flare = new Lensflare();
    expect(flare.isLensflare).toBe(true);
    const el = new LensflareElement(tex, 128, 0.25, new Color(0xffcc88));
    flare.addElement(el);
    expect(flare.elements).toHaveLength(1);
    expect(flare.elements[0].size).toBe(128);
    flare.dispose();
    tex.dispose();

    expect(edgeTable).toBeInstanceOf(Int32Array);
    expect(edgeTable.length).toBe(256);
    expect(triTable).toBeInstanceOf(Int32Array);
    expect(triTable.length).toBe(4096);

    const mc = new MarchingCubes(16, new MeshStandardMaterial(), false, true);
    mc.reset();
    mc.addBall(0.5, 0.5, 0.5, 0.4, 12);
    mc.addPlaneY(2, 12);
    mc.update();
    expect(mc.geometry.getAttribute("position").count).toBeGreaterThan(24);
    expect(mc.getCell(8, 8, 8)).toBeGreaterThan(0);
    mc.setCell(4, 4, 4, 123);
    expect(mc.getCell(4, 4, 4)).toBeCloseTo(123, 3);
    mc.dispose();
  });
});

describe("compat helpers: PositionalAudioHelper, AnimationPathHelper, ViewHelper", () => {
  it("builds audio cone geometry, animation path guides, and ViewHelper", () => {
    const fakeAudio = {
      native: new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial())
        .native,
      panner: { coneInnerAngle: 90, coneOuterAngle: 180 },
      updateMatrixWorld() {},
      getWorldDirection(v) {
        return v.set(0, 0, -1);
      },
    };
    const audioHelper = new PositionalAudioHelper(fakeAudio, 2, 8, 4);
    expect(audioHelper.geometry.getAttribute("position").count).toBeGreaterThan(
      10,
    );
    fakeAudio.panner.coneInnerAngle = 120;
    audioHelper.update();
    expect(audioHelper.geometry.getAttribute("position").count).toBeGreaterThan(
      10,
    );
    audioHelper.dispose();

    const target = new Mesh(
      new BoxGeometry(1, 1, 1),
      new MeshStandardMaterial(),
    );
    target.name = "Mover";
    const clip = new AnimationClip("Move", 2, [
      new VectorKeyframeTrack(
        "Mover.position",
        [0, 1, 2],
        [0, 0, 0, 1, 2, 0, 3, 0, 0],
      ),
    ]);
    const pathHelper = new AnimationPathHelper(target, clip, { divisions: 10 });
    expect(pathHelper.children.length).toBeGreaterThanOrEqual(1);
    pathHelper.setColor(0x00ffff);
    pathHelper.setMarkerColor(0xff00ff);
    pathHelper.updateMatrixWorld(true);
    pathHelper.dispose();
    target.geometry.dispose();
    target.material.dispose();

    const cam = new PerspectiveCamera(50, 1, 0.1, 100);
    cam.position.set(0, 0, 5);
    const dom = {
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 400,
        height: 300,
      }),
    };
    const vh = new ViewHelper(cam, dom);
    expect(vh.isViewHelper).toBe(true);
    expect(vh.animating).toBe(false);
    expect(vh.handleClick({ clientX: 10, clientY: 10 })).toBe(false);
    vh.update(0.1);
    vh.dispose();
  });
});

describe("compat utils: ColorUtils, GeometryUtils, CameraUtils, SortUtils, WorkerPool, unwrapUVs", () => {
  it("computes blackbody Kelvin colors, fractal curves, off-axis frustums, radixSort, WorkerPool, and unwrapUVs", async () => {
    const warm = setKelvin(new Color(), 2000);
    const cool = setKelvin(new Color(), 12000);
    expect(warm.r).toBeGreaterThan(warm.b);
    expect(cool.b).toBeGreaterThan(cool.r);

    const h2 = hilbert2D(new Vector3(), 10, 1);
    expect(h2).toHaveLength(4);
    const h3 = hilbert3D(new Vector3(), 10, 1);
    expect(h3).toHaveLength(8);
    const g = gosper(10, 1);
    expect(g.length).toBeGreaterThan(4);

    const cam = new PerspectiveCamera(50, 1, 0.1, 100);
    cam.position.set(0, 0, 5);
    frameCorners(
      cam,
      new Vector3(-1, -1, 0),
      new Vector3(1, -1, 0),
      new Vector3(-1, 1, 0),
    );
    expect(Number.isFinite(cam.projectionMatrix.elements[0])).toBe(true);
    expect(cam.projectionMatrix.elements[0]).toBeGreaterThan(0);

    const items = [{ k: 300 }, { k: 5 }, { k: 1024 }, { k: 42 }, { k: 0 }];
    radixSort(items, { get: (el) => el.k });
    expect(items.map((x) => x.k)).toEqual([0, 5, 42, 300, 1024]);
    radixSort(items, { get: (el) => el.k, reversed: true });
    expect(items.map((x) => x.k)).toEqual([1024, 300, 42, 5, 0]);

    const pool = new WorkerPool(2);
    pool.setWorkerCreator(() => {
      const w = {
        onmessage: null,
        postMessage(msg) {
          queueMicrotask(() => w.onmessage?.({ data: msg * 2 }));
        },
        terminate() {},
      };
      return w;
    });
    const res = await pool.postMessage(21);
    expect(res.data).toBe(42);
    pool.dispose();

    const scene = new Scene();
    const box = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());
    scene.add(box);
    const atlas = unwrapUVs(scene);
    expect(atlas).not.toBeNull();
    expect(box.geometry.getAttribute("uv")).toBeDefined();
    box.geometry.dispose();
    box.material.dispose();
  });
});
