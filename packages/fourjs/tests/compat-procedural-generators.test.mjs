import { describe, expect, it } from "vitest";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { Matrix4, Vector3 } from "../src/compat/math.js";
import { BoxGeometry } from "../src/compat/geometry.js";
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
});
