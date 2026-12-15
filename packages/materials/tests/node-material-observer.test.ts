/**
 * Host-only r187 comparisons for three of #1399's names: `NodeMaterial`,
 * `NodeMaterialObserver` and `Three_TSL`.
 *
 * None of the three has a pixel of its own. The r187 `NodeMaterial` constructor
 * and its observer are host contracts (`src/materials/nodes/NodeMaterial.js`,
 * `manager/NodeMaterialObserver.js`); `Three_TSL` is the frozen namespace object
 * `three/webgpu` re-exports as `TSL`. Each row calls the named `three/tsl`
 * binding and the fourJS counterpart, and states the expected value here rather
 * than reading it back from either side.
 *
 * The missing `three/tsl` spellings come through the structural runtime view in
 * `three-tsl-1399.ts`: `@types/three@0.187.0` does not publish `NodeMaterial`,
 * `NodeMaterialObserver` or `Three_TSL` on that entry point at all, and its
 * observer module omits the `equals`/`needsRefresh` pair this file calls.
 */

import { StandardMaterial } from "@fourjs/materials";
import * as webgpu from "three/webgpu";
import * as TSL from "three/tsl";
import { describe, expect, it } from "vitest";
import type { RefNodeMaterialShape, Tsl1399 } from "./three-tsl-1399.js";
import {
  NODE_MATERIAL_REFRESH_UNIFORMS,
  NodeMaterialObserver,
} from "../src/index.js";

/** r187's `refreshUniforms` length — the tracked member list the class builds. */
const REFRESH_UNIFORM_COUNT = 77;

/** The runtime `three/tsl` exports, through the view the pinned typings lack. */
const tsl = TSL as unknown as Tsl1399;

/** The r187 `NodeMaterial` runtime class, for the constructor rows. */
const RefNodeMaterial = tsl.NodeMaterial;

/**
 * Builds r187's observer the way r187 does, from a builder-shaped object.
 *
 * A real `NodeBuilder` needs a renderer, a camera and a pipeline, so the host
 * test supplies exactly the three fields the constructor reads.
 */
function r187Observer(material: RefNodeMaterialShape, object: object) {
  return material.setupObserver({ object, material, context: {} });
}

describe("Three_TSL is three/webgpu's TSL namespace", () => {
  it("is the same object through both entry points", () => {
    // The plan's own instruction: the test is `three/tsl`'s exported
    // `Three_TSL` against `three/webgpu`'s `TSL`, not a fresh
    // `import * as` namespace, which is a different object by construction.
    expect(tsl.Three_TSL).toBe(webgpu.TSL);
    expect(Object.isFrozen(tsl.Three_TSL)).toBe(true);
  });

  it("carries the exports a namespace object carries", () => {
    // A frozen empty object would satisfy neither check above on its own. The
    // namespace is the generated object from `three.tsl.js`; the audit's 819
    // counts exported spellings across bundles, not this object's keys.
    const keys = Object.keys(tsl.Three_TSL);
    expect(keys.length).toBe(687);
    expect(keys).toContain("vec4");
    expect(keys).toContain("reference");
    expect(typeof tsl.Three_TSL.vec4).toBe("function");
    expect(tsl.Three_TSL.vec4).toBe(webgpu.TSL.vec4);
    // The namespace holds the authored barrel's ordinary property factory. The
    // base-node factory is a module export beside the object, not a member of
    // it, which is why the two spellings are separate credits.
    expect(keys).not.toContain("referenceBase");
  });
});

describe("NodeMaterial mirrors r187's base node material", () => {
  it("constructs with r187's observable defaults", () => {
    const reference = new RefNodeMaterial();
    // Nothing in the constructor reads a renderer, so a bare instance is the
    // whole contract: the discriminant, fog on, lights off, and Material's own
    // defaults through the chain.
    expect(reference.isNodeMaterial).toBe(true);
    expect(reference.type).toBe("NodeMaterial");
    expect(reference.fog).toBe(true);
    expect(reference.lights).toBe(false);
    expect(reference.transparent).toBe(false);
    expect(reference.opacity).toBe(1);
    expect(reference.visible).toBe(true);
    expect(reference.envNode).toBe(null);
    expect(reference.lightsNode).toBe(null);
  });

  it("is the base class of the concrete node materials", () => {
    const basic = new webgpu.MeshBasicNodeMaterial();
    expect(basic).toBeInstanceOf(RefNodeMaterial);
    expect(basic.type).toBe("MeshBasicNodeMaterial");
  });

  it("seeds an observer from the builder it is given", () => {
    const material = new RefNodeMaterial();
    const observer = r187Observer(material, { isSkinnedMesh: false });
    expect(observer.constructor.name).toBe("NodeMaterialObserver");
    expect(observer.renderId).toBe(0);
    expect(observer.hasNode).toBe(false);
    expect(observer.hasAnimation).toBe(false);
    expect(observer.refreshUniforms).toHaveLength(REFRESH_UNIFORM_COUNT);
  });
});

describe("NodeMaterialObserver tracks r187's refresh members", () => {
  it("uses r187's own member list, in r187's order", () => {
    const reference = r187Observer(new RefNodeMaterial(), {
      isSkinnedMesh: false,
    });
    // Independent statement of the list rather than a copy of the source: the
    // first two members, the last, and the count are r187's.
    expect(reference.refreshUniforms).toHaveLength(REFRESH_UNIFORM_COUNT);
    expect(reference.refreshUniforms[0]).toBe("alphaMap");
    expect(reference.refreshUniforms[1]).toBe("alphaTest");
    expect(reference.refreshUniforms.at(-1)).toBe("wireframe");
    expect([...NODE_MATERIAL_REFRESH_UNIFORMS]).toEqual([
      ...reference.refreshUniforms,
    ]);
  });

  it("reports a uniform write once, and only the member that moved", () => {
    const material = new StandardMaterial({ roughness: 1, metalness: 0 });
    const observer = new NodeMaterialObserver();
    // The first pass seeds the snapshot, as r187's first `equals()` stores
    // without reporting a change.
    expect(observer.observe(material, 1)).toEqual({
      refresh: false,
      changed: [],
    });
    expect(observer.observe(material, 2)).toEqual({
      refresh: false,
      changed: [],
    });
    material.roughness = 0.6;
    expect(observer.observe(material, 3)).toEqual({
      refresh: true,
      changed: ["roughness"],
    });
    // A repeat pass with no edit is clean, so the report cannot be a constant.
    expect(observer.observe(material, 4)).toEqual({
      refresh: false,
      changed: [],
    });
    material.metalness = 0.25;
    expect(observer.observe(material, 5)).toEqual({
      refresh: true,
      changed: ["metalness"],
    });
    expect(observer.renderId).toBe(5);
  });

  it("agrees with r187 about a one-write pass", () => {
    // The independent side of the same claim: r187's own `equals()` answers
    // false for a render object after its material's roughness moved, and true
    // on a repeat pass at the same render id.
    const material = new webgpu.MeshStandardNodeMaterial();
    const mesh = new webgpu.Mesh(new webgpu.BoxGeometry(1, 1, 1), material);
    const scene = new webgpu.Scene();
    scene.add(mesh);
    mesh.updateMatrixWorld(true);
    const observer = r187Observer(
      material as unknown as RefNodeMaterialShape,
      mesh,
    );
    const renderObject = {
      object: mesh,
      material,
      geometry: mesh.geometry,
      scene,
      context: { width: 8, height: 8 },
      lightsNode: new webgpu.LightsNode(),
      bundle: null,
      renderer: {
        getMRT: () => null,
        getRenderTarget: () => null,
        getOutputRenderTarget: () => null,
        getCanvasTarget: () => ({ width: 8, height: 8 }),
      },
      _geometries: { attributes: new Map(), disposeVersion: 0 },
      getVertexBuffers: () => [],
      getIndex: () => null,
    };
    expect(observer.equals(renderObject, [], 1)).toBe(true);
    material.roughness = 0.7;
    expect(observer.equals(renderObject, [], 2)).toBe(false);
    expect(observer.equals(renderObject, [], 3)).toBe(true);
    // A write to a member r187's list does not name stays clean.
    material.userData.seen = 1;
    expect(observer.equals(renderObject, [], 4)).toBe(true);
  });

  it("sees an in-place mutation of a live colour array", () => {
    // r187 clones colour-like members for exactly this reason. A snapshot that
    // held the array by reference would report nothing here.
    const material = new StandardMaterial();
    const observer = new NodeMaterialObserver();
    observer.observe(material, 1);
    material.emissive[0] = 0.5;
    expect(observer.observe(material, 2).changed).toContain("emissive");
  });

  it("compares typed arrays and vector records by component", () => {
    // r187 clones anything with a `clone` method; the two remaining shapes a
    // tracked member takes here are a typed array and an `{x, y, z}` record,
    // and both must be compared by value, not by reference.
    const record: Record<string, unknown> = {
      values: new Float32Array([0.25, 0.5, 0.75]),
      vector: { x: 0.1, y: 0.2, z: 0.3 },
      nested: { deep: true },
    };
    const observer = new NodeMaterialObserver({
      tracked: ["values", "vector", "nested", "absent"],
    });
    expect(observer.observe(record, 1).changed).toEqual([]);
    (record["values"] as Float32Array)[1] = 0.75;
    expect(observer.observe(record, 2).changed).toEqual(["values"]);
    (record["vector"] as { x: number }).x = 0.4;
    expect(observer.observe(record, 3).changed).toEqual(["vector"]);
    // A member replaced outright is a change too; `nested` is compared by
    // identity because it is neither a number, an array nor a vector record.
    record["nested"] = { deep: true };
    expect(observer.observe(record, 4).changed).toEqual(["nested"]);
  });

  it("tracks only the members the material declares", () => {
    // A plain material has no `roughness`; an override list must not invent one
    // and must not throw over the missing member.
    const observer = new NodeMaterialObserver({ tracked: ["depthTest"] });
    const target = new StandardMaterial();
    expect(observer.observe(target, 1).changed).toEqual([]);
    target.depthTest = !target.depthTest;
    expect(observer.observe(target, 2).changed).toEqual(["depthTest"]);
  });
});

/* ------------------------------------------------------------------ *
 * Challenger rows (#1399 relay). The rows above already pin the 77-member
 * list and one scalar write; these attack the edits the first pass did
 * not name: a texture swap, a side change, and the texture's own state,
 * which r187's equals() tracks beyond bare identity.
 * ------------------------------------------------------------------ */

/** The stub render object shape r187's `equals` reads on the host. */
function r187RenderObject() {
  const material = new webgpu.MeshStandardNodeMaterial();
  const mesh = new webgpu.Mesh(new webgpu.BoxGeometry(1, 1, 1), material);
  const scene = new webgpu.Scene();
  scene.add(mesh);
  mesh.updateMatrixWorld(true);
  const observer = r187Observer(
    material as unknown as RefNodeMaterialShape,
    mesh,
  );
  const renderObject = {
    object: mesh,
    material,
    geometry: mesh.geometry,
    scene,
    context: { width: 8, height: 8 },
    lightsNode: new webgpu.LightsNode(),
    bundle: null,
    renderer: {
      getMRT: () => null,
      getRenderTarget: () => null,
      getOutputRenderTarget: () => null,
      getCanvasTarget: () => ({ width: 8, height: 8 }),
    },
    _geometries: { attributes: new Map(), disposeVersion: 0 },
    getVertexBuffers: () => [],
    getIndex: () => null,
  };
  return { material, observer, renderObject };
}

describe("challenger: the dirty report after texture and side edits", () => {
  it("reports a map swap on both engines, then silence on a repeat pass", () => {
    // fourJS: the swapped texture is a new object, so the identity snapshot moves.
    const target: Record<string, unknown> = {
      map: { isTexture: true, id: 1, version: 0 },
    };
    const observer = new NodeMaterialObserver();
    observer.observe(target, 1);
    target["map"] = { isTexture: true, id: 2, version: 0 };
    expect(observer.observe(target, 2)).toEqual({
      refresh: true,
      changed: ["map"],
    });
    expect(observer.observe(target, 3)).toEqual({
      refresh: false,
      changed: [],
    });
    // r187: the same edit through its own equals().
    const {
      material,
      observer: refObserver,
      renderObject,
    } = r187RenderObject();
    expect(refObserver.equals(renderObject, [], 1)).toBe(true);
    material.map = new webgpu.Texture();
    expect(refObserver.equals(renderObject, [], 2)).toBe(false);
    expect(refObserver.equals(renderObject, [], 3)).toBe(true);
  });

  it("leaves a side change unreported on both engines", () => {
    // `side` is in neither engine's tracked list: r187's refreshUniforms has
    // no "side" member, so neither observer may report one.
    const target: Record<string, unknown> = {
      map: { isTexture: true, id: 1, version: 0 },
      roughness: 0.5,
    };
    const observer = new NodeMaterialObserver();
    observer.observe(target, 1);
    target["side"] = 2;
    expect(observer.observe(target, 2)).toEqual({
      refresh: false,
      changed: [],
    });
    const {
      material,
      observer: refObserver,
      renderObject,
    } = r187RenderObject();
    expect(refObserver.equals(renderObject, [], 1)).toBe(true);
    material.side = webgpu.DoubleSide;
    expect(refObserver.equals(renderObject, [], 2)).toBe(true);
    expect(refObserver.equals(renderObject, [], 3)).toBe(true);
  });

  it("sees a texture content change through r187's equals", () => {
    // r187 stores texture members as {id, version, cacheVersion, transform};
    // a version bump (what `needsUpdate` performs) is a change even though
    // the texture object is the same.
    const {
      material,
      observer: refObserver,
      renderObject,
    } = r187RenderObject();
    material.map = new webgpu.Texture();
    expect(refObserver.equals(renderObject, [], 1)).toBe(true);
    material.map.needsUpdate = true;
    expect(refObserver.equals(renderObject, [], 2)).toBe(false);
    expect(refObserver.equals(renderObject, [], 3)).toBe(true);
    // The UV transform is tracked too: moving the offset dirties the pass.
    material.map.offset.set(0.25, 0);
    expect(refObserver.equals(renderObject, [], 4)).toBe(false);
  });

  it("sees a texture content change through the fourJS observer too", () => {
    // fourJS's MaterialTexture carries the same version counter (§53, §77),
    // so the mirror should treat a texture version bump as a change to the
    // member holding it, exactly as r187's equals() does. Today the
    // snapshot keeps texture-shaped objects by identity, so the bump below
    // goes unreported — r187 answers dirty where fourJS answers clean.
    const target: Record<string, unknown> = {
      map: { isTexture: true, id: 7, version: 0 },
    };
    const observer = new NodeMaterialObserver();
    observer.observe(target, 1);
    (target["map"] as { version: number }).version = 1;
    expect(observer.observe(target, 2)).toEqual({
      refresh: true,
      changed: ["map"],
    });
  });

  it("reports a texture cacheVersion bump", () => {
    const target: Record<string, unknown> = {
      map: { isTexture: true, id: 3, version: 0, cacheVersion: 0 },
    };
    const observer = new NodeMaterialObserver();
    observer.observe(target, 1);
    (target["map"] as { cacheVersion: number }).cacheVersion = 2;
    expect(observer.observe(target, 2)).toEqual({
      refresh: true,
      changed: ["map"],
    });
  });

  it("reports a uv transform edit on a texture member", () => {
    const target: Record<string, unknown> = {
      map: {
        isTexture: true,
        id: 4,
        version: 0,
        offset: { x: 0, y: 0 },
        repeat: { x: 1, y: 1 },
        center: { x: 0.5, y: 0.5 },
        rotation: 0,
        matrix: {
          elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        },
      },
    };
    const observer = new NodeMaterialObserver();
    observer.observe(target, 1);
    (target["map"] as { offset: { x: number } }).offset.x = 0.25;
    expect(observer.observe(target, 2)).toEqual({
      refresh: true,
      changed: ["map"],
    });
    expect(observer.observe(target, 3)).toEqual({
      refresh: false,
      changed: [],
    });
  });
});

it("tracks native texture records and partial transforms across automatic and manual modes", () => {
  const observer = new NodeMaterialObserver();
  const map: Record<string, unknown> = {
    id: "texture-1",
    version: 1,
    width: 1,
    height: 1,
    data: new Uint8Array(4),
  };
  const target = { map, color: { r: 1, g: 0, b: 0 } };
  const changed = () => observer.observe(target).changed;
  expect(changed()).toEqual([]);
  target.color.g = 0.25;
  map["version"] = 2;
  expect(changed()).toEqual(["color", "map"]);
  map["offset"] = { x: 0 };
  expect(changed()).toEqual(["map"]);
  map["center"] = {};
  expect(changed()).toEqual([]);
  map["repeat"] = { x: 1, y: 2 };
  expect(changed()).toEqual(["map"]);
  map["center"] = { x: 0.5, y: 0.5 };
  expect(changed()).toEqual(["map"]);
  map["rotation"] = 1;
  expect(changed()).toEqual(["map"]);
  const matrix = { elements: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
  map["matrix"] = matrix;
  expect(changed()).toEqual(["map"]);
  map["matrixAutoUpdate"] = true;
  matrix.elements[7] = 2;
  expect(changed()).toEqual([]);
  map["matrixAutoUpdate"] = false;
  expect(changed()).toEqual(["map"]);
  map["rotation"] = 0.1;
  expect(changed()).toEqual([]);
  delete map["matrix"];
  expect(changed()).toEqual(["map"]);
  delete map["offset"];
  expect(changed()).toEqual(["map"]);
});
