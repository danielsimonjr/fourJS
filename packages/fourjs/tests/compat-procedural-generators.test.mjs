import { describe, expect, it, vi } from "vitest";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { Matrix4, Vector3 } from "../src/compat/math.js";
import { BoxGeometry } from "../src/compat/geometry.js";
import { MeshBasicMaterial } from "../src/compat/basic.js";
import { MeshStandardMaterial } from "../src/compat/standard.js";
import { float, vec4 } from "../src/compat/tsl.js";
import {
  bumpNormal,
  part,
} from "../src/compat/addons/generators/city/CityGeneratorUtils.js";
import {
  InstancedMeshGenerator,
  createInstances,
  updateInstances,
} from "../src/compat/addons/generators/city/InstancedMeshGenerator.js";
import { BenchGenerator } from "../src/compat/addons/generators/city/BenchGenerator.js";
import { HydrantGenerator } from "../src/compat/addons/generators/city/HydrantGenerator.js";
import { StreetlightGenerator } from "../src/compat/addons/generators/city/StreetlightGenerator.js";
import { TrafficlightGenerator } from "../src/compat/addons/generators/city/TrafficlightGenerator.js";
import { TrashcanGenerator } from "../src/compat/addons/generators/city/TrashcanGenerator.js";
import { StreetTreeGenerator } from "../src/compat/addons/generators/city/StreetTreeGenerator.js";
import { CarGenerator } from "../src/compat/addons/generators/city/CarGenerator.js";
import { PersonGenerator } from "../src/compat/addons/generators/city/PersonGenerator.js";
import { SidewalkGenerator } from "../src/compat/addons/generators/city/SidewalkGenerator.js";
import {
  SkyscraperGenerator,
  buildingPalette,
  createSkyscraperMaterial,
  pickBuildingColor,
} from "../src/compat/addons/generators/city/SkyscraperGenerator.js";
import {
  CityGenerator,
  createBuildingMaterial,
  createRoadMaterial,
} from "../src/compat/addons/generators/CityGenerator.js";
import { TerrainGenerator } from "../src/compat/addons/generators/TerrainGenerator.js";
import {
  TreeGenerator,
  createTreeMaterial,
} from "../src/compat/addons/generators/TreeGenerator.js";
import {
  ForestGenerator,
  createForestMaterial,
} from "../src/compat/addons/generators/ForestGenerator.js";
import {
  BufferGeometry as NativeGeometry,
  generateTerrain,
  treeGeometry,
  forestCanopyGeometry,
  placeForest,
  generateCity,
} from "@fourjs/geometry";
import { skyscraperColor } from "../src/skyscraper.js";

describe("three/addons/generators/* compatibility layer", () => {
  it("tags geometry partId via CityGeneratorUtils.part and builds typed bumpNormal TSL graphs", () => {
    const geom = new BoxGeometry(1, 1, 1);
    const tagged = part(geom, 3);
    expect(tagged).toBe(geom);
    const attr = geom.getAttribute("partId");
    expect(attr).toBeDefined();
    expect(attr.itemSize).toBe(1);
    expect(attr.count).toBe(geom.getAttribute("position").count);
    expect(Array.from(attr.array).every((v) => v === 3)).toBe(true);
    geom.dispose();

    const normalNode = bumpNormal(float(0.5), 0.25);
    const builder = new ShaderGraphBuilder("screen");
    const expr = normalNode.build(builder);
    expect(builder.typeOf(expr)).toBe("vec3");
    builder.output.color = vec4(normalNode, 1).build(builder);
    const graph = builder.graph();
    const glsl = emitShaderGraphGlsl(graph);
    const wgsl = emitShaderGraphWgsl(graph);
    expect(glsl.fragment).toContain("dFdx");
    expect(wgsl.source ?? wgsl.code ?? JSON.stringify(wgsl)).toContain("dpdx");
  });

  it("creates and updates native-backed instanced mesh batches", () => {
    const geom = new BoxGeometry(1, 2, 1);
    const mat = new MeshStandardMaterial({ color: 0x6688aa });
    const m0 = new Matrix4().makeTranslation(0, 0, 0);
    const m1 = new Matrix4().makeTranslation(3, 1, -2);
    const group = createInstances(geom, mat, [m0, m1], [0xff0000, 0x00ff00]);
    expect(group.children).toHaveLength(2);
    expect(group.count).toBe(2);

    const readBack = new Matrix4();
    group.getMatrixAt(1, readBack);
    expect(readBack.elements[12]).toBeCloseTo(3, 5);
    expect(readBack.elements[13]).toBeCloseTo(1, 5);
    expect(readBack.elements[14]).toBeCloseTo(-2, 5);
    group.getMatrixAt(99, readBack);
    expect(readBack.elements[12]).toBe(0);

    const mShift = new Matrix4().makeTranslation(7, 2, -1);
    group.setMatrixAt(0, mShift);
    group.setMatrixAt(-1, mShift);
    group.getMatrixAt(0, readBack);
    expect(readBack.elements[12]).toBeCloseTo(7, 5);

    const m2 = new Matrix4().makeTranslation(5, 0, 4);
    updateInstances(group, [m0, m1, m2]);
    expect(group.children).toHaveLength(3);
    expect(group.count).toBe(3);

    group.count = 2;
    expect(group.children).toHaveLength(2);
    expect(group.count).toBe(2);

    updateInstances(group, [m2]);
    expect(group.children).toHaveLength(1);
    expect(group.count).toBe(1);
    group.dispose();

    const base = new InstancedMeshGenerator(() => new BoxGeometry(1, 1, 1));
    const built = base.build([m0, m1]);
    expect(built.children).toHaveLength(2);
    base.dispose();
    geom.dispose();
    mat.dispose();
  });

  it("keeps the base material when it colors an instance and reuses the copy", () => {
    const geom = new BoxGeometry(1, 1, 1);
    const mat = new MeshStandardMaterial({
      color: 0x112233,
      roughness: 0.32,
      metalness: 0.55,
      transparent: true,
    });
    const batch = createInstances(
      geom,
      mat,
      [new Matrix4(), new Matrix4()],
      [0xff0000],
    );
    const tint = batch.children[0].material;
    expect(tint).not.toBe(mat);
    expect(tint.roughness).toBeCloseTo(0.32, 6);
    expect(tint.metalness).toBeCloseTo(0.55, 6);
    expect(tint.transparent).toBe(true);
    expect(tint.color.getHex()).toBe(0xff0000);
    expect(batch.children[1].material).toBe(mat);
    expect(mat.color.getHex()).toBe(0x112233);

    batch.setColorAt(0, 0x00ff00);
    expect(batch.children[0].material).toBe(tint);
    expect(tint.color.getHex()).toBe(0x00ff00);

    const dispose = vi.spyOn(tint, "dispose");
    batch.count = 0;
    expect(dispose).toHaveBeenCalledTimes(1);
    batch.dispose();

    const basic = new MeshBasicMaterial({ color: 0xffffff });
    const unlit = createInstances(geom, basic, [new Matrix4()], [0x0000ff]);
    expect(unlit.children[0].material).toBeInstanceOf(MeshBasicMaterial);
    unlit.dispose();
  });

  it("accepts the live matrix list of a batch as the update input", () => {
    const batch = createInstances(
      new BoxGeometry(1, 1, 1),
      new MeshStandardMaterial(),
      [new Matrix4().makeTranslation(1, 0, 0), new Matrix4()],
    );
    const children = batch.children;
    updateInstances(batch, batch.matrices);
    expect(batch.count).toBe(2);
    expect(batch.children).toEqual(children);
    expect(batch.children[0].position.x).toBe(1);
  });

  it("accepts terrain material options and releases a queried terrain", () => {
    const terrain = new TerrainGenerator({
      segments: 8,
      talusPasses: 1,
      material: { roughness: 0.4 },
    });
    expect(Number.isFinite(terrain.sampleHeight(0, 0))).toBe(true);
    const mesh = terrain.build();
    expect(mesh.material.roughness).toBeCloseTo(0.4, 6);

    const queried = new TerrainGenerator({ segments: 8, talusPasses: 1 });
    const dispose = vi.spyOn(NativeGeometry.prototype, "dispose");
    queried.sampleSlope(0, 0);
    queried.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
    dispose.mockRestore();
    terrain.dispose();
  });

  it("hides distant trees and bounds the default tree count", () => {
    const terrain = new TerrainGenerator({ segments: 16, talusPasses: 1 });
    const forest = new ForestGenerator(terrain, {
      count: 4000,
      from: 10,
      to: 60,
    });
    const trees = forest.build().children;
    expect(trees.length).toBeGreaterThan(20);
    const camera = trees[0].position.clone();
    forest.setCameraPosition(camera);
    const visible = () => trees.filter((tree) => tree.visible);
    const near = visible().length;
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThan(trees.length);
    for (const tree of trees) {
      const distance = tree.position.distanceTo(camera);
      if (distance <= 10) expect(tree.visible).toBe(true);
      if (distance > 60) expect(tree.visible).toBe(false);
    }
    forest.setCameraPosition(1e4, 0, 0);
    expect(visible()).toHaveLength(0);
    forest.dispose();

    const unset = new ForestGenerator(terrain);
    expect(unset.build().count).toBeLessThanOrEqual(5000);
    unset.dispose();
    terrain.dispose();
  });

  it("builds all street furniture generators with native partId attributes", () => {
    const matrices = [
      new Matrix4().makeTranslation(0, 0, 0),
      new Matrix4().makeTranslation(4, 0, 2),
    ];
    for (const Gen of [
      BenchGenerator,
      HydrantGenerator,
      StreetlightGenerator,
      TrafficlightGenerator,
      TrashcanGenerator,
      StreetTreeGenerator,
    ]) {
      const gen = new Gen();
      const group = gen.build(matrices);
      expect(group.children).toHaveLength(2);
      const firstMesh = group.children[0];
      expect(firstMesh.geometry.getAttribute("position").count).toBeGreaterThan(
        0,
      );
      expect(firstMesh.geometry.getAttribute("partId")).toBeDefined();
      gen.dispose();
    }
  });

  it("uses the current batch transform when culling a moved tree", () => {
    const forest = new ForestGenerator(new TerrainGenerator({ size: 40 }), {
      count: 20,
      from: 100,
      to: 200,
    });
    try {
      const batch = forest.build();
      expect(batch.children[0].visible).toBe(true);
      batch.setMatrixAt(0, new Matrix4().makeTranslation(1000, 0, 0));
      forest.setCameraPosition(0);
      expect(batch.children[0].visible).toBe(false);
      batch.setMatrixAt(0, new Matrix4());
      forest.setCameraPosition(0);
      expect(batch.children[0].visible).toBe(true);
    } finally {
      forest.dispose();
    }
  });

  it("uses authored pedestrian seeds for pose selection and proportions", () => {
    const generator = new PersonGenerator();
    try {
      const matrix = new Matrix4();
      const explicit = generator.build([{ matrix, pose: "walk", seed: 1 }]);
      expect(explicit.children[0].name).toBe("walk");
      expect(explicit.children[0].children[0].scale.y).toBeCloseTo(1.02155);
      const automatic = generator.build([{ matrix, seed: 1 }]);
      expect(automatic.children[0].name).toBe("stand");
      expect(automatic.children[0].children[0].scale.y).toBeCloseTo(1.02155);
      expect(automatic.children[0].children[0].userData.seed).toBe(1);
    } finally {
      generator.dispose();
    }
  });

  it("builds CarGenerator, PersonGenerator and SidewalkGenerator over native city builders", () => {
    const carGen = new CarGenerator();
    const cars = carGen.build([
      {
        type: "sedan",
        color: 0xcc3322,
        matrix: new Matrix4().makeTranslation(0, 0, 0),
      },
      {
        type: "suv",
        color: 0x224488,
        matrix: new Matrix4().makeTranslation(5, 0, 0),
      },
      {
        type: "taxi",
        color: 0xf5c518,
        matrix: new Matrix4().makeTranslation(10, 0, 0),
      },
    ]);
    expect(cars.children.length).toBeGreaterThanOrEqual(3);
    const autoCars = carGen.build([
      { color: 0xcc3322, matrix: new Matrix4().makeTranslation(0, 0, 0) },
      { color: 0xf5c518, matrix: new Matrix4().makeTranslation(4, 0, 0) },
    ]);
    expect(autoCars.children.length).toBeGreaterThanOrEqual(2);
    carGen.dispose();

    const personGen = new PersonGenerator();
    const people = personGen.build([
      {
        pose: "walk",
        seed: 7,
        matrix: new Matrix4().makeTranslation(1, 0, 2),
      },
      {
        pose: "stand",
        seed: 13,
        matrix: new Matrix4().makeTranslation(-1, 0, 2),
      },
      new Matrix4().makeTranslation(2, 0, 2),
      { matrix: new Matrix4().makeTranslation(3, 0, 2) },
    ]);
    expect(people.children.length).toBeGreaterThanOrEqual(2);
    personGen.dispose();

    const sidewalkGen = new SidewalkGenerator({ width: 30, depth: 20 });
    const sidewalks = sidewalkGen.build([
      new Matrix4().makeTranslation(0, 0, 0),
    ]);
    expect(sidewalks.children).toHaveLength(2); // slab + curb
    sidewalkGen.dispose();
  });

  it("builds and rebuilds SkyscraperGenerator with matching native palette", () => {
    expect(buildingPalette.length).toBeGreaterThanOrEqual(10);
    const seedColor = pickBuildingColor(35);
    expect(seedColor.getHex()).toBe(skyscraperColor(35));

    const mat = createSkyscraperMaterial({ color: 0xa8553c });
    expect(mat.isMeshStandardMaterial).toBe(true);
    mat.dispose();

    const gen = new SkyscraperGenerator({
      seed: 35,
      footprint: { width: 14, depth: 12 },
      totalHeight: 20,
    });
    const first = gen.build();
    expect(first.isMesh).toBe(true);
    const initialVerts = first.geometry.getAttribute("position").count;
    expect(initialVerts).toBeGreaterThan(0);

    gen.setParameters({ totalHeight: 36 });
    const rebuilt = gen.rebuild();
    expect(rebuilt.geometry.getAttribute("position").count).toBeGreaterThan(
      initialVerts,
    );
    gen.dispose();
  });

  it("builds CityGenerator detailed city, furniture and proxy blocks matching native layout", () => {
    const options = { blocksX: 1, blocksZ: 1, seed: 7 };
    const nativeLayout = generateCity(options);
    const bMat = createBuildingMaterial({ color: 0xb8b2a6 });
    const rMat = createRoadMaterial({ color: 0x333538 });
    expect(bMat.isMeshStandardMaterial).toBe(true);
    expect(rMat.isMeshStandardMaterial).toBe(true);
    bMat.dispose();
    rMat.dispose();

    const cityGen = new CityGenerator(options);
    const group = cityGen.build();
    expect(group.isGroup).toBe(true);
    expect(group.children.length).toBeGreaterThan(0);
    expect(cityGen.layout.towers.length).toBe(nativeLayout.towers.length);

    const furniture = cityGen.buildFurniture();
    expect(furniture.isGroup).toBe(true);

    const proxy = cityGen.buildProxy();
    expect(proxy.isGroup).toBe(true);
    expect(proxy.children.length).toBe(nativeLayout.towers.length);

    cityGen.dispose();
  });

  it("matches native TerrainGenerator height/slope sampling and geometry", () => {
    const opts = { seed: 3, size: 60, segments: 24, talusPasses: 4 };
    const nativeTerrain = generateTerrain(opts);
    const gen = new TerrainGenerator(opts);
    const mesh = gen.build();
    expect(mesh.isMesh).toBe(true);
    expect(mesh.geometry.getAttribute("position").count).toBe(
      nativeTerrain.geometry.vertexCount,
    );
    expect(gen.sampleHeight(4, -7)).toBeCloseTo(
      nativeTerrain.sampleHeight(4, -7),
      6,
    );
    expect(gen.sampleSlope(4, -7)).toBeCloseTo(
      nativeTerrain.sampleSlope(4, -7),
      6,
    );
    expect(gen.minY).toBeCloseTo(nativeTerrain.minY, 6);
    expect(gen.maxY).toBeCloseTo(nativeTerrain.maxY, 6);
    expect(gen.heights.length).toBe(nativeTerrain.heights.length);
    expect(gen.gridSize).toBe(nativeTerrain.gridSize);
    nativeTerrain.geometry.dispose();
    gen.dispose();
  });

  it("builds TreeGenerator and ForestGenerator over native geometry and placement", () => {
    const treeOpts = { seed: 11, levels: 2 };
    const nativeTree = treeGeometry(treeOpts);
    const treeMat = createTreeMaterial({ color: 0x6b4f3a });
    const defaultTreeMat = createTreeMaterial();
    expect(treeMat.isMeshStandardMaterial).toBe(true);
    expect(defaultTreeMat.isMeshStandardMaterial).toBe(true);
    treeMat.dispose();
    defaultTreeMat.dispose();

    const treeGen = new TreeGenerator(treeOpts);
    const treeMesh = treeGen.build();
    expect(treeMesh.isMesh).toBe(true);
    expect(treeMesh.geometry.getAttribute("position").count).toBe(
      nativeTree.vertexCount,
    );
    nativeTree.dispose();
    treeGen.dispose();

    const terrainGen = new TerrainGenerator({
      seed: 2,
      size: 80,
      segments: 32,
      talusPasses: 2,
    });
    terrainGen.build();
    const forestMat = createForestMaterial({ color: 0x2f5a32 });
    expect(forestMat.isMeshStandardMaterial).toBe(true);
    forestMat.dispose();

    const forestOpts = { seed: 5, count: 24 };
    const nativePlacement = placeForest(terrainGen, forestOpts);
    const nativeCanopy = forestCanopyGeometry();
    const forestGen = new ForestGenerator(terrainGen, forestOpts);
    expect(() => new ForestGenerator().build()).toThrow(TypeError);
    forestGen.setCameraPosition(new Vector3(10, 20, 30));
    expect(forestGen.cameraPosition.x).toBe(10);
    forestGen.setCameraPosition(1, 2, 3);
    expect(forestGen.cameraPosition.z).toBe(3);

    const forestGroup = forestGen.build();
    expect(forestGroup.isGroup).toBe(true);
    expect(forestGroup.count).toBe(nativePlacement.count);
    if (forestGroup.children.length > 0) {
      expect(
        forestGroup.children[0].geometry.getAttribute("position").count,
      ).toBe(nativeCanopy.vertexCount);
    }
    nativeCanopy.dispose();
    forestGen.dispose();
    terrainGen.dispose();
  });

  it("exercises default arguments, custom materials, clamping, and fallback branches across generators", () => {
    // InstancedMeshGenerator & InstancedMeshBatch edge branches
    const geom = new BoxGeometry(1, 1, 1);
    const mat = new MeshStandardMaterial({ color: 0x334455 });
    const m0 = new Matrix4().makeTranslation(1, 0, 0);
    const m1 = new Matrix4().makeTranslation(2, 0, 0);
    const batch = createInstances(geom, mat, [m0, m1], [0xff0000]);
    batch.setColorAt(99, 0x00ff00); // out of bounds no-op
    batch.count = 99; // clamps to current length (2)
    expect(batch.count).toBe(2);
    batch.count = 0; // shrinks to 0
    expect(batch.count).toBe(0);
    expect(batch.children).toHaveLength(0);
    batch.dispose();

    const customGen = new InstancedMeshGenerator(
      () => new BoxGeometry(1, 1, 1),
      () => new MeshStandardMaterial({ color: 0x112233 }),
      { variant: "custom" },
      "CustomBatch",
    );
    const defaultBatch = customGen.build();
    expect(defaultBatch.name).toBe("CustomBatch");
    expect(defaultBatch.count).toBe(1);
    customGen.dispose();
    geom.dispose();
    mat.dispose();

    // CarGenerator default build & explicit mixed type inference (taxi vs sedan)
    const carGen = new CarGenerator();
    const defaultCars = carGen.build();
    expect(defaultCars.children).toHaveLength(1);
    const mixedCars = carGen.build([
      {
        type: "suv",
        color: 0x224488,
        matrix: new Matrix4().makeTranslation(0, 0, 0),
      },
      { color: 0xf5c518, matrix: new Matrix4().makeTranslation(4, 0, 0) },
      { color: 0x335577, matrix: new Matrix4().makeTranslation(8, 0, 0) },
    ]);
    expect(mixedCars.children.map((c) => c.name).sort()).toEqual([
      "sedan",
      "suv",
      "taxi",
    ]);
    carGen.dispose();

    // PersonGenerator default, walk-only, and stand-only batches
    const personGen = new PersonGenerator();
    expect(personGen.build().children.length).toBeGreaterThanOrEqual(1);
    const walkOnly = personGen.build([
      { pose: "walk", matrix: new Matrix4().makeTranslation(1, 0, 0) },
    ]);
    expect(walkOnly.children.map((c) => c.name)).toEqual(["walk"]);
    const standOnly = personGen.build([
      { pose: "stand", matrix: new Matrix4().makeTranslation(2, 0, 0) },
    ]);
    expect(standOnly.children.map((c) => c.name)).toEqual(["stand"]);
    personGen.dispose();

    // SidewalkGenerator default options & default build
    const defaultSidewalk = new SidewalkGenerator();
    expect(defaultSidewalk.build().children).toHaveLength(2);
    defaultSidewalk.dispose();

    // SkyscraperGenerator defaults, custom material, and rebuild(options)
    expect(pickBuildingColor().getHex()).toBe(skyscraperColor(35));
    const defaultSkyMat = createSkyscraperMaterial();
    expect(defaultSkyMat.isMeshStandardMaterial).toBe(true);
    const defaultSkyGen = new SkyscraperGenerator();
    const externalSkyMesh = defaultSkyGen.build(defaultSkyMat);
    expect(externalSkyMesh.material).toBe(defaultSkyMat);
    const rebuiltSky = defaultSkyGen.rebuild({
      seed: 12,
      footprint: { width: 10, depth: 10 },
      totalHeight: 28,
    });
    expect(rebuiltSky.isMesh).toBe(true);
    expect(defaultSkyGen.parameters.totalHeight).toBe(28);
    defaultSkyGen.dispose();
    defaultSkyMat.dispose();

    // TreeGenerator default options & custom material
    const customTreeMat = createTreeMaterial({ barkScale: [2, 2, 2] });
    const defaultTreeGen = new TreeGenerator({ levels: 1 });
    const customTreeMesh = defaultTreeGen.build(customTreeMat);
    expect(customTreeMesh.material).toBe(customTreeMat);
    defaultTreeGen.dispose();
    customTreeMat.dispose();

    // TerrainGenerator lazy sampling before build() & default options
    const lazyTerrain = new TerrainGenerator({
      seed: 9,
      size: 40,
      segments: 8,
      talusPasses: 1,
    });
    expect(Number.isFinite(lazyTerrain.sampleHeight(0, 0))).toBe(true);
    expect(Number.isFinite(lazyTerrain.sampleSlope(0, 0))).toBe(true);
    expect(lazyTerrain.gridSize).toBe(9);
    lazyTerrain.dispose();

    // ForestGenerator custom material & default cameraPosition y/z
    const terrainForForest = new TerrainGenerator({
      seed: 4,
      size: 60,
      segments: 16,
      talusPasses: 1,
    });
    const defaultForestMat = createForestMaterial();
    const customForest = new ForestGenerator(terrainForForest, {
      seed: 8,
      count: 6,
    });
    customForest.setCameraPosition(5);
    expect(customForest.cameraPosition.x).toBe(5);
    expect(customForest.cameraPosition.y).toBe(0);
    expect(customForest.cameraPosition.z).toBe(0);
    const forestBatch = customForest.build(terrainForForest, defaultForestMat);
    expect(forestBatch.material).toBe(defaultForestMat);
    customForest.dispose();
    defaultForestMat.dispose();
    terrainForForest.dispose();

    // CityGenerator default materials & explicit curb parameters
    const defaultBuildMat = createBuildingMaterial();
    const defaultRoadMat = createRoadMaterial();
    expect(defaultBuildMat.isMeshStandardMaterial).toBe(true);
    expect(defaultRoadMat.isMeshStandardMaterial).toBe(true);
    defaultBuildMat.dispose();
    defaultRoadMat.dispose();

    const customCity = new CityGenerator({
      blocksX: 1,
      blocksZ: 1,
      seed: 19,
      curbHeight: 0.2,
      curbRadius: 3,
    });
    const customCityGroup = customCity.build();
    expect(customCityGroup.children.length).toBeGreaterThan(0);
    const customProxy = customCity.buildProxy();
    expect(customProxy.children.length).toBe(customCity.layout.towers.length);
    customCity.dispose();
  });
});

describe("compat generator regressions", () => {
  it("keeps the color of each car when placements share one matrix", () => {
    const matrix = new Matrix4();
    const group = new CarGenerator().build([
      { matrix, color: 0xff0000 },
      { matrix, color: 0x0000ff },
    ]);
    const colors = group.children
      .flatMap((batch) => batch.children)
      .map((car) => car.material.color.getHex());
    expect(colors.sort((a, b) => a - b)).toEqual([0x0000ff, 0xff0000]);
  });

  it("renders a sheared instance matrix and ignores a fractional count", () => {
    const geometry = new BoxGeometry(1, 1, 1);
    const material = new MeshBasicMaterial();
    const shear = new Matrix4().set(
      ...[1, 0.5, 0, 0],
      ...[0, 1, 0, 0],
      ...[0, 0, 1, 0],
      ...[0, 0, 0, 1],
    );
    const batch = createInstances(geometry, material, [shear, new Matrix4()]);
    batch.updateMatrixWorld(true);
    expect(batch.children[0].matrixWorld.elements[4]).toBeCloseTo(0.5);
    batch.count = 1.5;
    expect(batch.count).toBe(1);
    expect(batch.children).toHaveLength(1);
    batch.dispose();
  });

  it("culls a moved forest in world space", () => {
    const terrain = new TerrainGenerator({ segments: 16, talusPasses: 1 });
    const forest = new ForestGenerator(terrain, {
      count: 4000,
      from: 1,
      to: 5,
    });
    const group = forest.build();
    group.position.x = 1000;
    const camera = group.children[0].position.clone();
    camera.x += 1000;
    forest.setCameraPosition(camera);
    expect(group.children[0].visible).toBe(true);
    forest.dispose();
    terrain.dispose();
  });

  it("rebuilds the skyscraper mesh that the scene already holds", () => {
    const generator = new SkyscraperGenerator();
    const mesh = generator.build();
    const before = mesh.geometry;
    // Compare identities as booleans. A failed deep diff of a mesh is very slow.
    expect(generator.rebuild({ totalHeight: 36 }) === mesh).toBe(true);
    expect(mesh.geometry === before).toBe(false);
    expect(mesh.native.geometry === mesh.geometry.native).toBe(true);
    generator.dispose();
  });
});
