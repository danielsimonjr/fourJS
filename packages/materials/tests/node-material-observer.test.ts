/**
 * r187 comparisons for `NodeMaterial` and `NodeMaterialObserver`, two host
 * contracts without a pixel of their own
 * (`src/materials/nodes/NodeMaterial.js`, `manager/NodeMaterialObserver.js`).
 * The tracked member list and the clean or dirty answers come from three
 * 0.187.0. `Three_TSL`, r187's frozen namespace object, has no fourJS
 * counterpart to compare.
 */

import { StandardMaterial } from "@fourjs/materials";
import { describe, expect, it } from "vitest";
import {
  NODE_MATERIAL_REFRESH_UNIFORMS,
  NodeMaterialBuilder,
  NodeMaterialObserver,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

/** r187's `refreshUniforms` length — the tracked member list the class builds. */
const REFRESH_UNIFORM_COUNT = 77;

/**
 * Runs one edit per later pass and returns whether each pass was clean, the
 * answer r187's `NodeMaterialObserver.equals()` gives for the same edits.
 */
function cleanPasses(target: object, edits: ReadonlyArray<() => void>) {
  const observer = new NodeMaterialObserver();
  return [() => undefined, ...edits].map((edit, pass) => {
    edit();
    return !observer.observe(target, pass + 1).refresh;
  });
}

describe("NodeMaterial mirrors r187's base node material", () => {
  it("constructs with r187's observable defaults", () => {
    const builder = new NodeMaterialBuilder();
    builder.output.color = builder.vec4(1, 1, 1, 1);
    const material = builder.build();
    // `new NodeMaterial()` in three r187 has the same visibility, opacity
    // and opaque state.
    expect(material.visible).toBe(true);
    expect(material.opacity).toBe(1);
    expect(material.transparent).toBe(false);
    material.dispose();
  });
});

describe("NodeMaterialObserver tracks r187's refresh members", () => {
  it("uses r187's own member list, in r187's order", () => {
    const refreshUniforms = recorded(import.meta.url)("refreshUniforms");
    expect(refreshUniforms).toHaveLength(REFRESH_UNIFORM_COUNT);
    expect([...NODE_MATERIAL_REFRESH_UNIFORMS]).toEqual(refreshUniforms);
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
    // r187's equals() answers false after the roughness write and true on the
    // next pass. A write to a member its list does not name stays clean.
    const material = new StandardMaterial();
    expect(
      cleanPasses(material, [
        () => {
          material.roughness = 0.7;
        },
        () => undefined,
        () => {
          Object.assign(material, { userData: { seen: 1 } });
        },
      ]),
    ).toEqual([true, false, true, true]);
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

describe("challenger: the dirty report after texture and side edits", () => {
  it("reports a map swap as r187 does, then silence on a repeat pass", () => {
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
    // r187's equals() gives the same answers when a map is first assigned.
    const empty: Record<string, unknown> = { map: null };
    expect(
      cleanPasses(empty, [
        () => {
          empty["map"] = { isTexture: true, id: 1, version: 0 };
        },
        () => undefined,
      ]),
    ).toEqual([true, false, true]);
  });

  it("leaves a side change unreported as r187 does", () => {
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
    // r187's equals() stays true for the same edit.
    expect(observer.observe(target, 3).refresh).toBe(false);
  });

  it("answers texture version and offset edits like r187's equals", () => {
    // r187 stores texture members as {id, version, cacheVersion, transform};
    // a version bump (what `needsUpdate` performs) is a change even though
    // the texture object is the same.
    const map = {
      isTexture: true,
      id: 1,
      version: 0,
      offset: { x: 0, y: 0 },
    };
    expect(
      cleanPasses({ map }, [
        () => {
          map.version++;
        },
        () => undefined,
        // The UV transform is tracked too: moving the offset dirties the pass.
        () => {
          map.offset.x = 0.25;
        },
      ]),
    ).toEqual([true, false, true, false]);
  });

  it("sees a texture content change through the fourJS observer too", () => {
    // fourJS's MaterialTexture carries the same version counter (§53, §77),
    // so the mirror treats a texture version bump as a change to the member
    // holding it, exactly as r187's equals() does.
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
