import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { liveGeometryCount } from "@fourjs/geometry";
import { Rhino3dmLoader } from "../src/compat/addons/loaders/3DMLoader.js";
import { LDrawLoader } from "../src/compat/addons/loaders/LDrawLoader.js";
import { LWOLoader } from "../src/compat/addons/loaders/LWOLoader.js";
import { LoadingManager } from "../src/compat/loading-manager.js";
import { LineBasicMaterial } from "../src/compat/primitive-materials.js";
import { MeshStandardMaterial } from "../src/compat/standard.js";
import { disposeCompatTree } from "../src/compat/addons/loaders/native-scene.js";
import { rhinoFixture } from "../../assets/tests/rhino-fixture.ts";

it("transfers a Rhino model, preserves layer metadata, and rejects use after disposal", async () => {
  const bytes = rhinoFixture("cached");
  const manager = new LoadingManager();
  const loader = new Rhino3dmLoader(manager);
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response(bytes));
  try {
    expect(() => loader.setLibraryPath(null)).toThrow(TypeError);
    expect(() => loader.setWorkerLimit(0)).toThrow(RangeError);
    expect(() => loader.setSubdivisionLevel(-1)).toThrow(RangeError);
    const root = await loader.loadAsync("design.3dm");
    try {
      expect(root.userData.layers.map((layer) => layer.name)).toContain(
        "Design",
      );
      const counts = [];
      root.getObjectByName("Quad").traverse((part) => {
        if (part.isMesh)
          counts.push(part.geometry.getAttribute("position").count);
      });
      expect(counts).toEqual([4]);
    } finally {
      disposeCompatTree(root);
    }
    const count = liveGeometryCount();
    await new Promise((resolve, reject) => {
      manager.onLoad = resolve;
      loader.load("design.3dm", undefined, undefined, reject);
    });
    expect(liveGeometryCount()).toBe(count);
    await expect(loader.dispose().parseAsync(bytes)).rejects.toThrow(
      "Rhino3dmLoader has been disposed.",
    );
  } finally {
    fetch.mockRestore();
  }
});

it("transfers a LightWave object with UVs and returns each used material once", async () => {
  const bytes = readFileSync(
    new URL("../../assets/tests/fixtures/lwo/boxuv.lwo", import.meta.url),
  );
  const manager = new LoadingManager();
  const loader = new LWOLoader(manager);
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response(bytes));
  try {
    const { meshes, materials } = await loader.loadAsync("boxuv.lwo");
    try {
      expect(meshes).toHaveLength(1);
      expect(materials).toEqual([meshes[0].material]);
      const geometry = meshes[0].geometry;
      expect(geometry.getAttribute("uv").count).toBe(
        geometry.getAttribute("position").count,
      );
      expect(geometry.index.count).toBe(36);
    } finally {
      for (const mesh of meshes) disposeCompatTree(mesh);
    }
    const count = liveGeometryCount();
    await new Promise((resolve, reject) => {
      manager.onLoad = resolve;
      loader.load("boxuv.lwo", undefined, undefined, reject);
    });
    expect(liveGeometryCount()).toBe(count);
  } finally {
    fetch.mockRestore();
  }
});

it("loads an LDraw triangle with preloaded color and checks material fallback", async () => {
  const loader = new LDrawLoader();
  const materials = [
    "0 palette",
    "0 !COLOUR Sun CODE 302 VALUE #FFFF00 EDGE #333333 ALPHA 128 CHROME",
    "0 !COLOUR Iron CODE 303 VALUE #0000FF EDGE #333333 METAL",
  ].join("\n");
  const source = "0 Part\n3 302 0 0 0 2 0 0 0 3 0\n";
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (url) => {
      if (url === "palette.ldr") return new Response(materials);
      if (url === "panel.ldr") return new Response(source);
      return new Response(null, { status: 404 });
    });
  const edge = new LineBasicMaterial();
  const numeric = new MeshStandardMaterial();
  numeric.userData.code = 4;
  try {
    loader.setMaterials([numeric]);
    expect(loader.getMaterial("4")).toBe(numeric);
    expect(loader.getMainMaterial().color.toArray()).toEqual([0.5, 0.5, 0.5]);
    expect(loader.setConditionalLineMaterial(edge).getMainEdgeMaterial()).toBe(
      edge,
    );
    expect(loader.parseColorMetaDirective("0 ordinary comment")).toBeNull();
    await expect(loader.preloadMaterials("absent.ldr")).rejects.toThrow(
      "Failed to preload LDraw materials from absent.ldr.",
    );
    await loader.preloadMaterials("palette.ldr");
    expect(loader.getMaterial(302).opacity).toBe(128 / 255);
    expect(loader.getMaterial(302).metalness).toBe(1);
    expect(loader.getMaterial(303).metalness).toBe(0.85);
    const root = await loader.loadAsync("panel.ldr");
    try {
      const meshes = [];
      root.traverse((node) => {
        if (node.isMesh) meshes.push(node);
      });
      expect(meshes).toHaveLength(1);
      expect(
        Array.from(meshes[0].geometry.getAttribute("position").array),
      ).toEqual([0, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0, 0, 0, 3, 0, 2, 0, 0]);
      expect(root.userData.numBuildingSteps).toBe(1);
      expect(root.userData.files).toEqual(["panel.ldr"]);
    } finally {
      disposeCompatTree(root);
    }
  } finally {
    edge.dispose();
    for (const material of loader.materials) material.dispose();
    fetch.mockRestore();
  }
});

it("looks up LDraw material codes supplied by application material metadata", () => {
  const loader = new LDrawLoader().clearMaterials();
  const getterCode = {
    get toString() {
      return () => "palette-getter";
    },
  };
  const inheritedCode = Object.create({ toString: () => "palette-inherited" });
  const integerCode = { valueOf: () => 17 };
  const symbolCode = Symbol("palette");
  const callbackCode = () => "palette";
  const entries = [
    [getterCode, "palette-getter"],
    [inheritedCode, "palette-inherited"],
    [integerCode, "17"],
    [symbolCode, "Symbol(palette)"],
    [callbackCode, callbackCode.toString()],
    [true, "true"],
    [42n, "42"],
    [{}, "[object Object]"],
  ].map(([code, key]) => {
    const material = new MeshStandardMaterial();
    material.userData.code = code;
    return { key, material };
  });
  try {
    loader.addMaterials(entries.map(({ material }) => material));
    for (const { key, material } of entries) {
      expect(loader.getMaterial(key)).toBe(material);
    }
    expect(loader.materials).toHaveLength(entries.length);
  } finally {
    for (const { material } of entries) material.dispose();
  }
});

it("applies a parent material to a parsed LDraw mesh and counts explicit steps", async () => {
  const loader = new LDrawLoader().clearMaterials();
  const source = "0 Part\n0 BFC CERTIFY CCW\n3 16 0 0 0 2 0 0 0 3 0\n";
  const root = await new Promise((resolve, reject) =>
    loader.parse(source, resolve, reject),
  );
  const inherited = new MeshStandardMaterial({ color: 0xa00000 });
  try {
    let mesh;
    root.traverse((part) => {
      if (part.isMesh) mesh = part;
    });
    expect(Array.from(mesh.geometry.getAttribute("position").array)).toEqual([
      0, 0, 0, 2, 0, 0, 0, 3, 0,
    ]);
    const material = mesh.material;
    mesh.material = null;
    loader.applyMaterialsToMesh(root, 8, new Map([["8", inherited]]));
    expect(mesh.material).toBe(inherited);
    material.dispose();
    mesh.userData.buildingStep = 2;
    loader.computeBuildingSteps(root);
    expect(root.userData.numBuildingSteps).toBe(3);
  } finally {
    disposeCompatTree(root);
  }
});
