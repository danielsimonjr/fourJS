import { describe, expect, it } from "vitest";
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
    expect(gpu2.init()).toBeNull();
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
});
