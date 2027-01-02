import { describe, expect, it, vi } from "vitest";
import { Md2Character as NativeMd2Character } from "../src/md2-character.js";
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  PlaneGeometry,
  SphereGeometry,
} from "../src/compat/geometry.js";
import { PerspectiveCamera } from "../src/compat/cameras.js";
import { DirectionalLight, PointLight } from "../src/compat/lights.js";
import { Group } from "../src/compat/object3d.js";
import { Ray, Vector3 } from "../src/compat/math.js";
import { Mesh } from "../src/compat/mesh.js";
import { Raycaster } from "../src/compat/raycaster.js";
import { MeshStandardMaterial } from "../src/compat/standard.js";
import { FloatType } from "../src/compat/constants.js";
import {
  RollerCoasterGeometry,
  RollerCoasterLiftersGeometry,
  RollerCoasterShadowGeometry,
  SkyGeometry,
  TreesGeometry,
} from "../src/compat/addons/misc/RollerCoaster.js";
import {
  MAX_FLAG,
  TRI_INDEX,
  falloff,
  getMemory,
  intersectionRayTriangle,
  removeElement,
  replaceElement,
  sqrDist,
  tidy,
  triangleInsideSphere,
} from "../src/compat/addons/misc/SculptorUtils.js";
import { SculptorMesh } from "../src/compat/addons/misc/SculptorMesh.js";
import {
  areaCenter,
  areaNormal,
  decimationPass,
  getFrontVertices,
  subdivisionPass,
  toolBrush,
  toolCrease,
  toolDrag,
  toolFlatten,
  toolInflate,
  toolPinch,
  toolScale,
  toolSmooth,
} from "../src/compat/addons/misc/SculptorTools.js";
import { Sculptor } from "../src/compat/addons/misc/Sculptor.js";
import { MD2Character } from "../src/compat/addons/misc/MD2Character.js";
import { MD2CharacterComplex } from "../src/compat/addons/misc/MD2CharacterComplex.js";
import { ProgressiveLightMap } from "../src/compat/addons/misc/ProgressiveLightMap.js";
import { ProgressiveLightMap as ProgressiveLightMapGPU } from "../src/compat/addons/misc/ProgressiveLightMapGPU.js";
import { GPUComputationRenderer } from "../src/compat/addons/misc/GPUComputationRenderer.js";
import { rollerCoasterTrackGeometry } from "@fourjs/geometry";

function makeCircularTrack() {
  return {
    getPointAt(t) {
      const a = t * Math.PI * 2;
      return new Vector3(
        Math.cos(a) * 15,
        6 + Math.sin(a * 2) * 5,
        Math.sin(a) * 15,
      );
    },
    getTangentAt(t) {
      const a = t * Math.PI * 2;
      return new Vector3(
        -Math.sin(a) * 15,
        Math.cos(a * 2) * 10,
        Math.cos(a) * 15,
      ).normalize();
    },
  };
}

function makeFakeMd2Asset() {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const uvs = new Float32Array([0, 0, 1, 0, 0, 1]);
  const indices = new Uint16Array([0, 1, 2]);
  return {
    frameNames: ["stand0", "stand1", "run0", "run1", "attack0", "attack1"],
    positions,
    normals,
    uvs,
    indices,
    sample(from, _to, _alpha, outPos, outNorm) {
      outPos.set(positions);
      outPos[1] += from * 0.1;
      outNorm.set(normals);
    },
  };
}

describe("three/addons/misc/* remaining 10 routes", () => {
  it("builds all 5 RollerCoaster geometries matching native @fourjs/geometry", () => {
    const curve = makeCircularTrack();
    const nativeTrack = rollerCoasterTrackGeometry(curve, 16);
    const track = new RollerCoasterGeometry(curve, 16);
    expect(track.getAttribute("position").count).toBe(nativeTrack.vertexCount);
    nativeTrack.dispose();
    track.dispose();

    const lifters = new RollerCoasterLiftersGeometry(curve, 16);
    expect(lifters.getAttribute("position").count).toBeGreaterThan(0);
    lifters.dispose();

    const shadow = new RollerCoasterShadowGeometry(curve, 16);
    expect(shadow.getAttribute("position").count).toBeGreaterThan(0);
    shadow.dispose();

    const sky = new SkyGeometry();
    expect(sky.getAttribute("position").count).toBeGreaterThan(0);
    sky.dispose();

    const landscape = new Mesh(new PlaneGeometry(500, 500));
    landscape.rotation.x = -Math.PI / 2;
    const trees = new TreesGeometry(landscape, 40);
    expect(trees.getAttribute("position").count).toBeGreaterThan(0);
    trees.dispose();
    landscape.geometry.dispose();
  });

  it("provides SculptorUtils math, memory, array, and ray/sphere helpers", () => {
    expect(MAX_FLAG).toBeGreaterThan(0);
    expect(TRI_INDEX).toBe(4294967295);
    expect(falloff(0, 1)).toBeCloseTo(1, 5);
    expect(falloff(1, 1)).toBeCloseTo(0, 5);
    expect(falloff(0.5, 1)).toBeGreaterThan(0);
    expect(sqrDist(1, 2, 3, 4, 6, 3)).toBe(25);

    const arr = [10, 20, 30];
    replaceElement(arr, 20, 25);
    expect(arr).toEqual([10, 25, 30]);
    removeElement(arr, 25);
    expect(arr).toEqual([10, 30]);
    expect(tidy([3, 1, 2, 1, 3])).toEqual([1, 2, 3]);
    expect(getMemory(64).byteLength).toBeGreaterThanOrEqual(64);

    const hit = intersectionRayTriangle(
      [0.2, 0.2, 5],
      [0, 0, -1],
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
    );
    expect(hit).toBeCloseTo(5, 4);
    expect(
      intersectionRayTriangle(
        [5, 5, 5],
        [0, 0, -1],
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
      ),
    ).toBeNull();
    expect(
      triangleInsideSphere([0, 0, 0], [0.5, 0, 0], [0, 0.5, 0], [0, 0, 0], 1),
    ).toBe(true);
    expect(
      triangleInsideSphere([10, 0, 0], [11, 0, 0], [10, 1, 0], [0, 0, 0], 1),
    ).toBe(false);
  });

  it("initializes SculptorMesh, applies SculptorTools, and runs native Sculptor strokes", () => {
    const geom = new SphereGeometry(1, 12, 8);
    const sMesh = new SculptorMesh();
    sMesh.initFromGeometry(geom);
    expect(sMesh.getNbVertices()).toBeGreaterThan(0);
    expect(sMesh.getNbFaces()).toBeGreaterThan(0);
    expect(sMesh.getNbTriangles()).toBe(sMesh.getNbFaces());
    expect(sMesh.getVertices().length).toBe(sMesh.getNbVertices() * 3);
    expect(sMesh.getNormals().length).toBe(sMesh.getNbVertices() * 3);
    expect(sMesh.getRenderNormals().length).toBe(sMesh.getNbVertices() * 3);
    expect(sMesh.getFaces().length).toBe(sMesh.getNbFaces() * 4);
    expect(sMesh.getTriangles().length).toBe(sMesh.getNbTriangles() * 3);
    expect(sMesh.getFaceNormals().length).toBe(sMesh.getNbFaces() * 3);
    expect(sMesh.getFaceCenters().length).toBe(sMesh.getNbFaces() * 3);
    expect(sMesh.getFaceBoxes().length).toBe(sMesh.getNbFaces() * 6);
    expect(sMesh.getFaceLeaf().length).toBe(sMesh.getNbFaces());
    expect(sMesh.getFacePosInLeaf().length).toBe(sMesh.getNbFaces());
    expect(sMesh.getVerticesTagFlags().length).toBe(sMesh.getNbVertices());
    expect(sMesh.getVerticesSculptFlags().length).toBe(sMesh.getNbVertices());
    expect(sMesh.getFacesTagFlags().length).toBe(sMesh.getNbFaces());
    expect(sMesh.getVerticesOnEdge().length).toBe(sMesh.getNbVertices());
    expect(sMesh.getVerticesRingVert(0).length).toBeGreaterThan(0);
    expect(sMesh.getVerticesRingFace(0).length).toBeGreaterThan(0);

    const f0 = sMesh.getFacesFromVertices([0]);
    expect(f0.length).toBeGreaterThan(0);
    expect(sMesh.getVerticesFromFaces(f0).length).toBeGreaterThan(0);

    const t0 = sMesh.getTopologyVersion();
    sMesh.markTopologyChanged();
    expect(sMesh.getTopologyVersion()).toBeGreaterThan(t0);
    expect(sMesh.nextTagFlag()).toBeGreaterThan(0);
    expect(sMesh.nextSculptFlag()).toBeGreaterThan(0);
    expect(sMesh.getSculptFlag()).toBeGreaterThan(0);

    const rayHit = sMesh.intersectRay([0, 0, 5], [0, 0, -1]);
    expect(rayHit).not.toBeNull();
    const inSphere = sMesh.intersectSphere([0, 0, 1], 0.8);
    expect(inSphere.length).toBeGreaterThan(0);

    const frontVerts = getFrontVertices(
      sMesh,
      inSphere,
      [0, 0, 1],
      0.8,
      [0, 0, 1],
    );
    expect(frontVerts.length).toBeGreaterThan(0);
    const center = areaCenter(sMesh, frontVerts);
    const normal = areaNormal(sMesh, frontVerts);
    expect(center).toHaveLength(3);
    expect(normal).toHaveLength(3);

    toolBrush(sMesh, frontVerts, center, normal, 0.8, 0.25);
    toolInflate(sMesh, frontVerts, center, 0.8, 0.15);
    toolSmooth(sMesh, frontVerts, center, 0.8, 0.2);
    toolFlatten(sMesh, frontVerts, center, normal, 0.8, 0.2);
    toolPinch(sMesh, frontVerts, center, 0.8, 0.2);
    toolCrease(sMesh, frontVerts, center, normal, 0.8, 0.2);
    toolDrag(sMesh, frontVerts, center, 0.8, [0.05, 0, 0]);
    toolScale(sMesh, frontVerts, center, 0.8, 0.05);
    subdivisionPass(sMesh, [0, 0, 1], 0.8, 0.4);
    decimationPass(sMesh, [0, 0, 1], 0.8, 0.2);

    sMesh.expandsVertices(2);
    sMesh.expandsFaces(1);
    sMesh.addNbVertice(0);
    sMesh.addNbFace(0);
    sMesh.reAllocateArrays(0);
    sMesh.balanceOctree();
    sMesh.updateVerticesOnEdge();
    sMesh.updateTopology();
    sMesh.updateRenderTriangles();

    // Native Sculptor adapter
    const mesh = new Mesh(geom, new MeshStandardMaterial());
    const camera = new PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(0, 0, 4);
    camera.lookAt(0, 0, 0);
    const sculptor = new Sculptor(mesh, camera);
    expect(sculptor.getTool()).toBe("clay");
    sculptor.enabled = true;
    expect(sculptor.enabled).toBe(true);
    sculptor
      .setTool("brush")
      .setSize(60)
      .setStrength(0.6)
      .setNegative(false)
      .setDetail(0.2);
    expect(sculptor.getSize()).toBe(60);
    expect(sculptor.getStrength()).toBe(0.6);
    expect(sculptor.getNegative()).toBe(false);
    expect(sculptor.getDetail()).toBe(0.2);

    const surface = Object.assign(new EventTarget(), {
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 200,
        height: 200,
      }),
    });
    sculptor.connect(surface);
    expect(sculptor.pickFromPointer(100, 100, surface)).toBe(true);
    sculptor.disconnect();

    const ray = new Ray(new Vector3(0, 0, 4), new Vector3(0, 0, -1));
    expect(sculptor.pickFromRay(ray, 0.5)).toBe(true);
    expect(sculptor.hasHit()).toBe(true);
    expect(sculptor.getHitPoint()).not.toBeNull();
    expect(sculptor.getHitNormal()).not.toBeNull();
    expect(sculptor.getWorldRadius()).toBeCloseTo(0.5, 5);
    sculptor.beginStroke();
    expect(sculptor.strokeFromRay(ray, 0.5)).toBe(true);
    expect(sculptor.isSculpting()).toBe(true);
    sculptor.endStroke();
    expect(sculptor.isSculpting()).toBe(false);
    const snap = sculptor.getGeometry();
    expect(snap.getAttribute("position").count).toBeGreaterThan(0);
    snap.dispose();
    sculptor.dispose();
    geom.dispose();
  });

  it("drives MD2Character and MD2CharacterComplex over native fourJS MD2 classes", () => {
    const asset = makeFakeMd2Asset();
    const char = new MD2Character();
    char.loadParts({
      body: asset,
      weapons: [{ name: "staff", asset }],
      scale: 2,
    });
    char.setAnimation("run");
    char.setPlaybackRate(1.5);
    char.setSkin(0);
    char.setWeapon(0);
    char.setWireframe(true);
    char.setWireframe(false);
    char.syncWeaponAnimation();
    char.update(0.1);
    expect(char.root.isGroup).toBe(true);
    char.dispose();

    const complex = new MD2CharacterComplex();
    complex.loadParts({ body: asset, weapons: [{ name: "staff", asset }] });
    complex.animations = { idle: "stand", move: "run", attack: "attack" };
    complex.controls = { moveForward: true, moveLeft: true };
    complex.enableShadows(true);
    complex.setVisible(true);
    complex.setAnimation("run");
    complex.setPlaybackRate(1.2);
    complex.setSkin(0);
    complex.setWeapon(0);
    complex.setWireframe(false);
    complex.updateMovementModel(0.1);
    complex.updateBehaviors();
    complex.updateAnimations(0.1);
    complex.update(0.1);
    expect(complex.speed).toBeGreaterThan(0);
    const shared = new MD2CharacterComplex();
    shared.shareParts(complex);
    shared.update(0.05);
    shared.dispose();
    complex.dispose();
  });

  it("bakes ProgressiveLightMap / ProgressiveLightMapGPU and steps GPUComputationRenderer", () => {
    const box = new BoxGeometry(1, 1, 1);
    const uv = box.getAttribute("uv");
    box.setAttribute("uv1", new BufferAttribute(uv.array.slice(), 2));
    const mesh = new Mesh(box, new MeshStandardMaterial({ color: 0xffffff }));
    const sun = new DirectionalLight(0xffffff, 2);
    sun.position.set(2, 4, 3);

    for (const PLM of [ProgressiveLightMap, ProgressiveLightMapGPU]) {
      const lm = new PLM(null, 16);
      lm.addObjectsToLightMap([mesh, sun]);
      const camera = new PerspectiveCamera(50, 1, 0.1, 50);
      lm.update(camera, 4, false);
      expect(lm.samples).toBeGreaterThan(0);
      lm.showDebugLightmap(true);
      lm.showDebugLightmap(false);
      lm.dispose();
    }
    box.dispose();

    const gpuCompute = new GPUComputationRenderer(4, 4, null);
    gpuCompute.setDataType(FloatType);
    const tex = gpuCompute.createTexture();
    tex.image.data[0] = 2;
    const v = gpuCompute.addVariable(
      "texturePosition",
      (x, y, _w, _h, read) => {
        const cur = read("texturePosition", x, y);
        return [cur[0] + 1, cur[1], cur[2], 1];
      },
      tex,
    );
    gpuCompute.setVariableDependencies(v, [v]);
    expect(gpuCompute.init()).toBeNull();
    gpuCompute.compute();
    const current = gpuCompute.getCurrentRenderTarget(v);
    const alt = gpuCompute.getAlternateRenderTarget(v);
    expect(current).not.toBe(alt);
    expect(current.texture.image.data[0]).toBeCloseTo(3, 5);
    gpuCompute.compute();
    expect(
      gpuCompute.getCurrentRenderTarget(v).texture.image.data[0],
    ).toBeCloseTo(4, 5);
    gpuCompute.renderTexture(tex, alt);
    gpuCompute.dispose();
  });

  it("covers edge-case branches across MD2, Sculptor, ProgressiveLightMap, and GPUComputationRenderer", () => {
    // Unloaded MD2Character & MD2CharacterComplex no-ops + full behavior matrix
    const emptyChar = new MD2Character();
    emptyChar.setAnimation("run");
    emptyChar.setPlaybackRate(1);
    emptyChar.setSkin(0);
    emptyChar.setWeapon(0);
    emptyChar.setWireframe(true);
    emptyChar.syncWeaponAnimation();
    emptyChar.update(0.1);
    emptyChar.dispose();

    const emptyComplex = new MD2CharacterComplex();
    expect(emptyComplex.speed).toBe(0);
    expect(emptyComplex.bodyOrientation).toBe(0);
    emptyComplex.shareParts(new MD2CharacterComplex());
    emptyComplex.enableShadows(false);
    emptyComplex.setVisible(false);
    emptyComplex.setWireframe(false);
    emptyComplex.setWeapon(0);
    emptyComplex.setSkin(0);
    emptyComplex.setAnimation("stand");
    emptyComplex.setPlaybackRate(1);
    emptyComplex.updateMovementModel(0.1);
    emptyComplex.updateBehaviors();
    emptyComplex.updateAnimations(0.1);
    emptyComplex.update(0.1);

    let loadedCount = 0;
    emptyComplex.onLoadComplete = () => {
      loadedCount++;
    };
    const asset = makeFakeMd2Asset();
    emptyComplex.loadParts({ body: asset });
    expect(loadedCount).toBe(1);
    expect(typeof emptyComplex.bodyOrientation).toBe("number");
    emptyComplex.animations = {
      idle: "stand",
      crouchIdle: "stand",
      move: "run",
      crouchMove: "run",
      jump: "run",
      attack: "attack",
      crouchAttack: "attack",
    };
    for (const controls of [
      {},
      { crouch: true },
      { moveForward: true },
      { moveBackward: true, crouch: true },
      { moveRight: true },
      { jump: true },
      { attack: true },
      { attack: true, crouch: true },
    ]) {
      emptyComplex.controls = controls;
      emptyComplex.updateBehaviors();
    }
    emptyComplex.dispose();

    // ProgressiveLightMap defaults, null texture before update, point light + plain group
    const lm = new ProgressiveLightMap(null);
    expect(lm.samples).toBe(0);
    expect(lm.lightmapTexture).toBeNull();
    lm.addObjectsToLightMap([new PointLight(0xffffff, 1), new Group()]);
    lm.update();
    expect(lm.lightmapTexture).not.toBeNull();
    lm.dispose();

    // GPUComputationRenderer invalid size, string shader, null dependencies, unknown read
    expect(() => new GPUComputationRenderer(0, 4)).toThrow(RangeError);
    expect(() => new GPUComputationRenderer(4, -1)).toThrow(RangeError);
    const gpu2 = new GPUComputationRenderer(2, 2);
    const t2 = gpu2.createTexture();
    t2.image.data[0] = 7;
    const vStr = gpu2.addVariable("vStr", "void main() {}", t2);
    const vMissing = gpu2.addVariable(
      "vMissing",
      (x, y, _w, _h, read) => read("doesNotExist", x, y),
      t2,
    );
    gpu2.setVariableDependencies(vStr, null);
    gpu2.setVariableDependencies(vMissing, [vStr]);
    expect(gpu2.init()).toMatch(/ComputationKernel/);
    gpu2.renderTexture(t2, vStr.renderTargets[0]);
    gpu2.compute();
    expect(gpu2.getCurrentRenderTarget(vStr).texture.image.data[0]).toBe(7);
    expect(gpu2.getCurrentRenderTarget(vMissing).texture.image.data[0]).toBe(0);
    gpu2.dispose();

    // SculptorMesh & SculptorTools & Sculptor edge branches
    const geom = new BoxGeometry(1, 1, 1);
    const sMesh = new SculptorMesh().initFromGeometry(geom.native);
    sMesh.expandsVertices(0);
    sMesh.expandsFaces(0);
    sMesh.reAllocateArrays(2);
    expect(sMesh.getVerticesRingVert(9999)).toEqual([]);
    expect(sMesh.getVerticesRingFace(9999)).toEqual([]);
    expect(sMesh.getVerticesFromFaces([9999])).toEqual([]);
    expect(sMesh.intersectRay([0, 0, 10], [0, 1, 0])).toBeNull();
    expect(areaCenter(sMesh, [])).toEqual([0, 0, 0]);
    expect(areaNormal(sMesh, [])).toEqual([0, 1, 0]);
    expect(
      getFrontVertices(sMesh, sMesh.intersectSphere([0, 0, 0], 2), [0, 0, 0], 2)
        .length,
    ).toBeGreaterThan(0);

    const surface = Object.assign(new EventTarget(), {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
    });
    const camera = new PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(0, 0, 4);
    camera.lookAt(0, 0, 0);
    const mesh = new Mesh(geom, new MeshStandardMaterial());
    const sc = new Sculptor(mesh, camera, surface);
    expect(sc.getHitPoint()).toBeNull();
    expect(sc.getHitNormal()).toBeNull();
    expect(sc.pickFromPointer(10, 10)).toBe(false);
    expect(sc.pickFromPointer(10, 10, surface)).toBe(false);
    expect(
      sc.pickFromRay(new Ray(new Vector3(0, 0, 4), new Vector3(0, 1, 0))),
    ).toBe(false);
    expect(
      sc.strokeFromRay(new Ray(new Vector3(0, 0, 4), new Vector3(0, 1, 0))),
    ).toBe(false);
    sc.dispose();
    geom.dispose();
  });

  it("publishes computed float pixels to a native texture", () => {
    const compute = new GPUComputationRenderer(2, 1);
    const variable = compute.addVariable(
      "value",
      (x, y, _w, _h, read) => {
        const [r] = read("value", x, y);
        return [r + 1.5, x, 0, 1];
      },
      compute.createTexture(),
    );
    compute.init();
    const floats = (texture) =>
      Array.from(new Float32Array(texture.native.data.buffer));
    const first = compute.getAlternateRenderTarget(variable).texture;
    const material = new MeshStandardMaterial({ map: first });
    expect(material.native.map).toBe(first.native);
    expect(first.native.format).toBe("rgba32float");
    const version = first.native.version;
    compute.compute();
    expect(compute.getCurrentRenderTarget(variable).texture).toBe(first);
    expect(floats(first)).toEqual([1.5, 0, 0, 1, 1.5, 1, 0, 1]);
    expect(first.native.version).toBeGreaterThan(version);
    const native = first.native;
    compute.dispose();
    expect(native.disposed).toBe(true);
    expect(() => first.native).toThrow(/disposed/);
  });

  it("sculpts the geometry that the mesh draws and picks through the camera", () => {
    const mesh = new Mesh(
      new SphereGeometry(1, 16, 12),
      new MeshStandardMaterial(),
    );
    const camera = new PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(4, 0, 0);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const sculptor = new Sculptor(mesh, camera);
    const working = mesh.native.geometry;
    mesh.syncResources();
    expect(mesh.native.geometry).toBe(working);

    const ray = new Ray(new Vector3(4, 0, 0), new Vector3(-1, 0, 0));
    const before = Array.from(mesh.geometry.getAttribute("position").array);
    for (let i = 0; i < 2; i++) {
      // Remeshing installs a new working geometry, and a draw must keep it.
      expect(sculptor.strokeFromRay(ray, 0.5)).toBe(true);
      const sculpted = mesh.native.geometry;
      mesh.syncResources();
      expect(mesh.native.geometry).toBe(sculpted);
    }
    expect(
      Array.from(mesh.geometry.getAttribute("position").array),
    ).not.toEqual(before);
    sculptor.endStroke();

    expect(sculptor.pickFromPointer(100, 100)).toBe(false);
    const surface = Object.assign(new EventTarget(), {
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 200,
        height: 200,
      }),
    });
    sculptor.connect(surface);
    expect(sculptor.pickFromPointer(100, 100)).toBe(true);
    // The camera looks along -X, so the hit is on the +X side.
    expect(sculptor.getHitPoint().x).toBeGreaterThan(0.8);
    const radius = sculptor.getWorldRadius();
    sculptor.setSize(sculptor.getSize() * 2);
    sculptor.pickFromPointer(100, 100);
    expect(sculptor.getWorldRadius()).toBeCloseTo(radius * 2, 2);
    expect(sculptor.pickFromPointer(1, 1)).toBe(false);
    sculptor.dispose();
  });

  it("exposes MD2 meshes to traversal and raycasts", () => {
    const asset = makeFakeMd2Asset();
    const parts = { body: asset, weapons: [{ name: "staff", asset }] };
    const simple = new MD2Character();
    simple.loadParts(parts);
    const complex = new MD2CharacterComplex();
    complex.loadParts(parts);
    const shared = new MD2CharacterComplex();
    shared.shareParts(complex);
    for (const character of [simple, complex, shared]) {
      const meshes = [];
      character.root.traverse((child) => {
        if (child.isMesh) meshes.push(child);
      });
      expect(meshes).toHaveLength(2);
      expect(meshes[1].name).toBe("staff");
      const [body] = meshes;
      const { geometry } = body;
      expect(geometry.getAttribute("position").count).toBeGreaterThan(0);
      expect(body.geometry).toBe(geometry);
      character.setWireframe(true);
      expect(body.geometry).not.toBe(geometry);
      character.setWireframe(false);

      character.root.updateMatrixWorld(true);
      const p = geometry.getAttribute("position").array;
      const corner = (i) =>
        new Vector3(p[3 * i], p[3 * i + 1], p[3 * i + 2]).applyMatrix4(
          body.matrixWorld,
        );
      const index = geometry.index.array;
      const [a, b, c] = [0, 1, 2].map((i) => corner(index[i]));
      const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      const center = a
        .clone()
        .add(b)
        .add(c)
        .multiplyScalar(1 / 3);
      const caster = new Raycaster(
        center.clone().add(normal),
        normal.clone().negate(),
      );
      const hits = caster.intersectObject(character.root, true);
      expect(hits.some((hit) => hit.object === body)).toBe(true);
      character.dispose();
      expect(character.root.children).toHaveLength(0);
    }
  });

  it("keeps the body time in a weapon sync and the position in an animation step", () => {
    const asset = makeFakeMd2Asset();
    const parts = { body: asset, weapons: [{ name: "staff", asset }] };
    const pose = (character, name) => {
      const meshes = [];
      character.root.traverse((child) => child.isMesh && meshes.push(child));
      const mesh = meshes.find(
        (m) => (m.name === "staff") === (name === "staff"),
      );
      return Array.from(mesh.geometry.getAttribute("position").array);
    };
    const character = new MD2Character();
    character.loadParts(parts);
    character.setWeapon(0);
    character.setAnimation("run");
    character.update(0.07);
    const body = pose(character, "body");
    character.syncWeaponAnimation();
    expect(pose(character, "staff")).toEqual(body);
    character.update(0);
    expect(pose(character, "body")).toEqual(body);

    const complex = new MD2CharacterComplex();
    complex.loadParts(parts);
    complex.animations = { move: "run" };
    complex.controls = { moveForward: true };
    complex.updateMovementModel(0.1);
    const { speed } = complex;
    const [root] = complex.root.children;
    const position = root.position.clone();
    complex.updateBehaviors();
    complex.updateAnimations(0.1);
    expect(complex.speed).toBe(speed);
    expect(root.position.equals(position)).toBe(true);

    const whole = new MD2CharacterComplex();
    whole.loadParts(parts);
    whole.animations = complex.animations;
    whole.controls = complex.controls;
    whole.update(0.1);
    expect(whole.speed).toBe(speed);
    expect(pose(whole, "body")).toEqual(pose(complex, "body"));
  });

  it("binds the baked atlas and restarts it for new objects", () => {
    const makeMesh = () => {
      const box = new BoxGeometry(1, 1, 1);
      box.setAttribute(
        "uv1",
        new BufferAttribute(box.getAttribute("uv").array.slice(), 2),
      );
      return new Mesh(box, new MeshStandardMaterial());
    };
    const first = makeMesh();
    const second = makeMesh();
    const baker = new ProgressiveLightMap(null, 16);
    baker.addObjectsToLightMap([first, new Mesh(first.geometry)]);
    baker.update(undefined, 2);
    const atlas = baker.lightmapTexture;
    expect(first.material.native.lightMap).toBe(atlas);
    expect(first.material.native.lightMapChannel).toBe(1);
    const baked = atlas.data.slice();

    baker.update(undefined, 2);
    expect(baker.samples).toBe(4);
    const sun = new DirectionalLight(0xffffff, 2);
    sun.position.set(0, 5, 0);
    baker.addObjectsToLightMap([second, sun]);
    expect(baker.samples).toBe(0);
    baker.update(undefined, 2);
    expect(second.material.native.lightMap).toBe(atlas);
    expect(atlas.data).not.toEqual(baked);

    baker.dispose();
    expect(first.material.native.lightMap).toBeNull();
    expect(second.material.native.lightMapChannel).toBe(0);
  });

  it("finds a sphere that touches only an edge of a large triangle", () => {
    const triangle = [
      [0, 0, 0],
      [10, 0, 0],
      [0, 10, 0],
    ];
    expect(triangleInsideSphere(...triangle, [5, 0, 0], 0.1)).toBe(true);
    expect(triangleInsideSphere(...triangle, [5, -1, 0], 0.5)).toBe(false);
  });
});

describe("compat misc add-on regressions", () => {
  it("resizes and releases the float texture with its computation target", () => {
    const compute = new GPUComputationRenderer(1, 1);
    const target = compute.createRenderTarget();
    target.setSize(2, 2);
    expect(target.texture.image.width).toBe(2);
    expect(target.texture.image.data).toHaveLength(16);
    const native = target.texture.native;
    expect([native.width, native.height]).toEqual([2, 2]);
    target.dispose();
    expect(target.texture.disposed).toBe(true);
  });

  it("rejects unsupported storage types and shader strings", () => {
    const compute = new GPUComputationRenderer(1, 1);
    expect(() => compute.setDataType(FloatType + 1)).toThrow(/FloatType/);
    compute.addVariable("v", "void main() {}", compute.createTexture());
    expect(compute.init()).toMatch(/ComputationKernel/);
  });

  it("does not report vertices for reserved faces", () => {
    const geometry = new BoxGeometry(1, 1, 1);
    const mesh = new SculptorMesh().initFromGeometry(geometry.native);
    const faces = geometry.native.indices.length / 3;
    mesh.expandsFaces(1);
    expect(mesh.getVerticesFromFaces([faces])).toEqual([]);
  });

  it("creates the MD2 clips at the configured rate", () => {
    const loaded = [];
    const spy = vi
      .spyOn(NativeMd2Character.prototype, "setAnimation")
      .mockImplementation(function () {
        loaded.push(this);
      });
    try {
      for (const fps of [24, 12]) {
        const character = new MD2Character();
        character.animationFPS = fps;
        character.loadParts({ body: makeFakeMd2Asset() });
        character.setAnimation("stand");
      }
      const [fast, slow] = loaded.map(
        (native) => [...native.body.clips.values()][0].duration,
      );
      expect(slow).toBeCloseTo(fast * 2);
    } finally {
      spy.mockRestore();
    }
  });

  it("fills the last free lightmap samples with a wider window", () => {
    const box = new BoxGeometry(1, 1, 1);
    box.setAttribute(
      "uv1",
      new BufferAttribute(box.getAttribute("uv").array.slice(), 2),
    );
    const mesh = new Mesh(box, new MeshStandardMaterial({ color: 0xffffff }));
    const map = new ProgressiveLightMap(null, 16);
    map.addObjectsToLightMap([mesh]);
    map.update(undefined, 3);
    for (let i = 0; i < 70; i++) map.update(undefined, 4);
    expect(map.samples).toBe(256);
    map.dispose();
  });
});
