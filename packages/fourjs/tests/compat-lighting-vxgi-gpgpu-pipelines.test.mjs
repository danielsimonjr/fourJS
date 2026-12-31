import { describe, expect, it } from "vitest";
import {
  Box3,
  BoxGeometry,
  DirectionalLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PointLight,
  Scene,
  SpotLight,
  Vector3,
} from "../src/compat/three.js";
import { ClusteredLighting } from "../src/compat/addons/lighting/ClusteredLighting.js";
import DynamicLightingDefault, {
  DynamicLighting,
} from "../src/compat/addons/lighting/DynamicLighting.js";
import { LightMapper } from "../src/compat/addons/lighting/LightMapper.js";
import {
  TRIANGLE_STRIDE,
  collectSceneTriangles,
  computeSceneBounds,
  computeSolidVoxels,
} from "../src/compat/addons/lighting/vxgi/VXGISceneCollector.js";
import { VXGIVolume } from "../src/compat/addons/lighting/vxgi/VXGIVolume.js";
import {
  createConeTracer,
  gather,
  intersectVolume,
  sampleDirectional,
} from "../src/compat/addons/lighting/vxgi/VXGIConeTracer.js";
import { vxgiIrradiance } from "../src/compat/addons/lighting/vxgi/VXGIIrradiance.js";
import VXGINode, { vxgi } from "../src/compat/addons/lighting/vxgi/VXGINode.js";
import {
  BitonicSort,
  getBitonicDisperseIndices,
  getBitonicFlipIndices,
} from "../src/compat/addons/gpgpu/BitonicSort.js";
import { CountingSort } from "../src/compat/addons/gpgpu/CountingSort.js";
import {
  MeshletBatch,
  MeshletDrawingPipeline,
  cacheAttributes,
  createDebugMaterial,
  createDrawMaterial,
  createOcclusion,
} from "../src/compat/addons/pipelines/MeshletDrawingPipeline.js";
import { VisibilityBufferDrawingPipeline } from "../src/compat/addons/pipelines/VisibilityBufferDrawingPipeline.js";

function makeBoxScene() {
  const scene = new Scene();
  const boxGeo = new BoxGeometry(1, 1, 1);
  // Copy UV0 to UV1 for LightMapper tests.
  const uv = boxGeo.getAttribute("uv");
  if (uv) boxGeo.setAttribute("uv1", uv.clone());
  const mesh = new Mesh(
    boxGeo,
    new MeshStandardMaterial({ color: 0xcc8844, roughness: 0.7 }),
  );
  mesh.position.set(0, 0, 0);
  scene.add(mesh);

  const emitter = new Mesh(
    new BoxGeometry(0.4, 0.4, 0.4),
    new MeshBasicMaterial({ color: 0xffffff }),
  );
  emitter.position.set(0, 1.5, 0);
  scene.add(emitter);

  const dirLight = new DirectionalLight(0xffffff, 2.0);
  dirLight.position.set(2, 4, 3);
  scene.add(dirLight);

  const pointLight = new PointLight(0xffaa44, 3.0, 10);
  pointLight.position.set(-1.5, 1, 1);
  scene.add(pointLight);

  const spotLight = new SpotLight(0x44aaff, 2.5, 12, Math.PI / 5, 0.3);
  spotLight.position.set(1.5, 2, 2);
  scene.add(spotLight);

  return { scene, mesh, emitter, dirLight, pointLight, spotLight };
}

describe("three/addons/lighting/*", () => {
  it("ClusteredLighting assigns lights into Forward+ clusters and packs RGBA32F data", () => {
    const { scene, pointLight, spotLight } = makeBoxScene();
    const camera = new PerspectiveCamera(60, 1.5, 0.5, 20);
    camera.position.set(0, 1, 5);
    camera.lookAt(0, 0, 0);

    const clustered = new ClusteredLighting({
      columns: 4,
      rows: 2,
      slices: 4,
      capacity: 16,
    });
    const created = clustered.createNode([pointLight, spotLight]);
    expect(created.lights).toHaveLength(2);

    clustered.beginRender(null, scene, camera);
    const node = clustered.getNode([pointLight, spotLight], camera);
    expect(node.clusters).toHaveLength(4 * 2 * 4);
    expect(node.packedData.length).toBeGreaterThan(4);
    expect(node.clusters.some((cell) => cell.length > 0)).toBe(true);
    clustered.finishRender(null, scene, camera);
  });

  it("DynamicLighting creates and caches light nodes with default export alias", () => {
    expect(DynamicLightingDefault).toBe(DynamicLighting);
    const { pointLight, dirLight } = makeBoxScene();
    const camera = new PerspectiveCamera(60, 1, 0.1, 50);
    const dynamic = new DynamicLighting();
    const first = dynamic.createNode([pointLight, dirLight]);
    expect(first.lights).toHaveLength(2);
    const same = dynamic.getNode([pointLight, dirLight], camera);
    expect(same.lights).toHaveLength(2);
    expect(same.camera).toBe(camera);
  });

  it("LightMapper bakes progressive UV1 irradiance into a linear RGBA16F texture", () => {
    const { mesh, dirLight } = makeBoxScene();
    const mapper = new LightMapper(32, {
      lights: [dirLight],
      sampler: (_p, normal, _s, out) => {
        const up = Math.max(0, normal.y) * 0.5 + 0.1;
        out.set(up, up, up);
      },
    });
    mapper.addObjects([mesh]);
    expect(mapper.samples).toBe(0);
    mapper.update(2);
    expect(mapper.samples).toBe(2);
    expect(mapper.texture).toBeTruthy();
    expect(mapper.texture.width).toBe(32);

    mapper.reset();
    expect(mapper.samples).toBe(0);
    mapper.update(1);
    expect(mapper.samples).toBe(1);
    mapper.dispose();

    const defaultMapper = new LightMapper(16);
    defaultMapper.addObjects([mesh, dirLight]);
    defaultMapper.update(1);
    defaultMapper.addObjects([mesh]);
    expect(defaultMapper.samples).toBe(1);
    defaultMapper.dispose();
  });
});

describe("three/addons/lighting/vxgi/*", () => {
  it("collects scene triangles with r187 20-float stride, bounds, and solid voxels", () => {
    const { scene } = makeBoxScene();
    expect(TRIANGLE_STRIDE).toBe(20);
    const collected = collectSceneTriangles(scene);
    expect(collected.count).toBeGreaterThan(0);
    expect(collected.data.length).toBe(collected.count * TRIANGLE_STRIDE);

    const bounds = computeSceneBounds(collected.triangles);
    expect(bounds.isEmpty()).toBe(false);
    expect(bounds.max.y).toBeGreaterThan(1.5);

    const fromSceneBounds = computeSceneBounds(scene);
    expect(fromSceneBounds.min.x).toBeCloseTo(bounds.min.x, 4);

    const dims = [8, 8, 8];
    const solid = computeSolidVoxels(scene, bounds.min, 0.5, dims);
    expect(solid).toBeInstanceOf(Uint8Array);
    expect(solid.length).toBe(8 * 8 * 8);
  });

  it("VXGIVolume, VXGIConeTracer, vxgiIrradiance, and VXGINode trace irradiance and AO", () => {
    const { scene } = makeBoxScene();
    const volume = new VXGIVolume({
      resolution: 8,
      bounces: 1,
      directionalRadiance: true,
    });
    const field = volume.update(scene);
    expect(field.voxelSize).toBeGreaterThan(0);
    expect(volume.traceDistanceNode()).toBeTruthy();

    const tracer = createConeTracer(volume);
    const hit = intersectVolume(
      new Vector3(0, 0, 5),
      new Vector3(0, 0, -1),
      new Box3(new Vector3(-2, -2, -2), new Vector3(2, 2, 2)),
    );
    expect(hit).not.toBeNull();
    expect(hit[0]).toBeCloseTo(3, 5);
    expect(hit[1]).toBeCloseTo(7, 5);
    expect(
      intersectVolume(
        new Vector3(10, 10, 10),
        new Vector3(1, 0, 0),
        new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1)),
      ),
    ).toBeNull();

    const dirSample = sampleDirectional(
      volume,
      new Vector3(0, 0.6, 0),
      new Vector3(0, 1, 0),
    );
    expect(dirSample.alpha).toBeGreaterThanOrEqual(0);

    const gathered = gather(
      tracer,
      new Vector3(0, 0.55, 0),
      new Vector3(0, 1, 0),
      { coneCount: 4, aoDistance: 2 },
    );
    expect(Number.isFinite(gathered.color.x)).toBe(true);
    expect(gathered.ao).toBeGreaterThanOrEqual(0);

    const irr = vxgiIrradiance(volume, { coneCount: 4 });
    const out = new Vector3();
    irr.sample(new Vector3(0, 0.55, 0), new Vector3(0, 1, 0), 0, out);
    expect(Number.isFinite(out.x)).toBe(true);

    const node = vxgi(scene, { resolution: 8, bounces: 1 });
    expect(node).toBeInstanceOf(VXGINode);
    expect(VXGINode.type).toBe("VXGINode");
    node.setSize(64, 64);
    node.setup();
    node.updateBefore();
    expect(node.needsUpdate).toBe(false);
    expect(node.lightingNeedsUpdate).toBe(false);
    expect(node.getGINode()).toBeTruthy();
    expect(node.getAONode()).toBeTruthy();
    node.bounces = 2;
    expect(node.bounces).toBe(2);
    expect(node.lightingNeedsUpdate).toBe(true);
    node.directionalRadiance = true;
    expect(node.directionalRadiance).toBe(true);
    expect(node.needsUpdate).toBe(true);
    node.needsUpdate = false;
    node.lightingNeedsUpdate = false;
    node.updateBefore();
    node.dispose();
    expect(() => volume.update(scene)).not.toThrow();
    volume.dispose();
    expect(() => volume.update(scene)).toThrow();
  });
});

describe("three/addons/gpgpu/*", () => {
  it("BitonicSort computes exact flip/disperse indices and sorts keys + payloads", () => {
    expect(getBitonicFlipIndices(0, 4)).toEqual({ left: 0, right: 3 });
    expect(getBitonicFlipIndices(1, 4)).toEqual({ left: 1, right: 2 });
    expect(getBitonicDisperseIndices(0, 4)).toEqual({ left: 0, right: 2 });
    expect(getBitonicDisperseIndices(1, 4)).toEqual({ left: 1, right: 3 });

    const keys = new Float32Array([5, 1, 4, 2, 8, 0, 3]);
    const values = new Uint32Array([50, 10, 40, 20, 80, 0, 30]);
    const sorter = new BitonicSort(keys, { values });
    sorter.computeStep(0);
    sorter.compute();
    expect(Array.from(keys)).toEqual([0, 1, 2, 3, 4, 5, 8]);
    expect(Array.from(values)).toEqual([0, 10, 20, 30, 40, 50, 80]);

    const desc = new Float32Array([2, 9, 1, 4]);
    new BitonicSort(desc, { descending: true }).compute();
    expect(Array.from(desc)).toEqual([9, 4, 2, 1]);
  });

  it("CountingSort stably sorts integer bins and supports WebGL buffer toggle & custom binNode", () => {
    const sorter = new CountingSort({ count: 6, binCount: 8 });
    sorter.enableWebGLBuffers(true);
    expect(sorter.webglBuffersEnabled).toBe(true);

    const keys = new Uint32Array([3, 1, 3, 0, 2, 1]);
    const indices = sorter.computeCPU(keys);
    expect(Array.from(indices)).toEqual([3, 1, 5, 4, 0, 2]);

    sorter.setBinNode((v) => Math.floor(v * 2));
    const floats = new Float32Array([1.5, 0.2, 2.6, 0.1]);
    const out = sorter.compute(floats);
    expect(Array.from(out)).toEqual([1, 3, 0, 2]);

    const descSorter = new CountingSort({ binCount: 4, descending: true });
    expect(Array.from(descSorter.computeCPU([1, 3, 0, 2]))).toEqual([
      1, 3, 0, 2,
    ]);
    const radixFallback = new CountingSort({ binCount: 2 });
    expect(Array.from(radixFallback.computeCPU([500, 10, 200]))).toEqual([
      1, 2, 0,
    ]);
  });
});

describe("three/addons/pipelines/*", () => {
  it("MeshletDrawingPipeline & VisibilityBufferDrawingPipeline build, project, cull, and update batches", async () => {
    const geo = new BoxGeometry(2, 2, 2, 2, 2, 2);
    const cached = cacheAttributes(geo);
    expect(cached.vertexCount).toBeGreaterThan(0);

    const drawMat = createDrawMaterial({ color: 0x3366ff });
    const debugMat = createDebugMaterial();
    const occlusion = createOcclusion(64, 64);
    expect(drawMat.isMaterial).toBe(true);
    expect(debugMat.isMaterial).toBe(true);
    expect(occlusion.width).toBe(64);

    const pipeline = new MeshletDrawingPipeline({ maxInstances: 16 });
    expect(pipeline.maxInstances()).toBe(16);
    await pipeline.prepareAsync();

    const batch = pipeline.createBatch(geo, drawMat);
    expect(batch).toBeInstanceOf(MeshletBatch);
    batch.writeGeometries([geo]);
    batch.write(0, new Mesh(geo, drawMat));
    expect(batch.getArgsOffset(0)).toBe(0);
    expect(batch.getComputeNodesBefore()).toBeInstanceOf(Array);

    const pulledGeo = batch.createPulledGeometry();
    const pulledCtx = batch.createPulledContext();
    const pulledMesh = batch.createPulledMesh(drawMat);
    const depthMesh = batch.createDepthMesh();
    expect(pulledGeo).toBeTruthy();
    expect(pulledCtx.clusterCount).toBeGreaterThan(0);
    expect(pulledMesh).toBeInstanceOf(Mesh);
    expect(depthMesh).toBeInstanceOf(Mesh);

    const camera = new PerspectiveCamera(60, 1, 0.1, 100);
    camera.position.set(0, 0, 6);
    camera.lookAt(0, 0, 0);

    const view = pipeline.createView(camera, 480);
    pipeline.begin();
    pipeline.beginRenderList();
    pipeline.pushRenderItem(pulledMesh);
    pipeline.updateView(view, camera, 480);
    batch.setupDraw(view);
    batch.update(camera, 480);
    batch.copyHistory();
    batch.relocate(0, 0);
    expect(pipeline.isCulled(pulledMesh, camera)).toBe(false);
    const proj = pipeline.project(new Vector3(0, 0, 0), camera);
    expect(Number.isFinite(proj.x)).toBe(true);
    pipeline.finishRenderList();

    const vis = new VisibilityBufferDrawingPipeline({ maxInstances: 8 });
    expect(vis.maxInstances()).toBe(8);
    const visBatch = vis.createBatch(geo, drawMat);
    const visView = vis.createView(camera, 480);
    vis.updateView(visView, camera, 480);
    expect(visView.visibilityIds).toBeInstanceOf(Uint32Array);

    visBatch.dispose();
    vis.dispose();
    batch.dispose();
    pipeline.dispose();

    // Default arguments & branch edge-cases across ClusteredLighting, LightMapper, MeshletDrawingPipeline, CountingSort
    const defaultCluster = new ClusteredLighting();
    expect(defaultCluster.createNode().lights).toEqual([]);
    expect(defaultCluster.getNode().clusters).toEqual([]);
    const nonLightScene = new Scene();
    defaultCluster.beginRender(null, nonLightScene, camera);
    expect(defaultCluster.getNode().clusters).toEqual([]);
    defaultCluster.finishRender();

    const defaultLM = new LightMapper(undefined, { lights: [nonLightScene] });
    defaultLM.addObjects([
      new PointLight(0xffffff, 1),
      new SpotLight(0xffffff, 1),
      nonLightScene,
    ]);
    defaultLM.update();
    defaultLM.dispose();

    const defDrawMat = createDrawMaterial();
    const defDebugMat = createDebugMaterial({});
    const defOcc = createOcclusion();
    expect(defOcc.width).toBe(256);
    const defPipe = new MeshletDrawingPipeline();
    const defBatch = defPipe.createBatch(geo);
    expect(typeof defBatch.level).toBe("number");
    expect(defBatch.createPulledMesh().isMesh).toBe(true);
    defBatch.relocate(99, 100);
    const defView = defPipe.createView(camera);
    defPipe.updateView(defView);
    defBatch.update();
    expect(defPipe.isCulled(nonLightScene, camera)).toBe(false);
    defPipe.dispose();
    defDrawMat.dispose();
    defDebugMat.dispose();

    const defVis = new VisibilityBufferDrawingPipeline();
    const defVisView = defVis.createView(camera);
    defVis.updateView(defVisView);
    defVis.dispose();

    const defCount = new CountingSort();
    defCount.enableWebGLBuffers();
    expect(defCount.webglBuffersEnabled).toBe(true);
  });
});
