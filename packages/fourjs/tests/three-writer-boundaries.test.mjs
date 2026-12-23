import { it, expect } from "vitest";
import { BufferGeometry, BufferAttribute } from "@fourjs/geometry";
import { Mesh, Texture } from "@fourjs/render";
import {
  UnlitMaterial,
  StandardMaterial,
  ShadowMaterial,
  ToonMaterial,
} from "@fourjs/materials";
import { Skeleton, Bone, Group } from "@fourjs/scene";
import { parseThreeObject, writeThreeObject } from "../src/index.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readByThree } from "./three-export.mjs";
import { numberIds } from "./numbered-ids.mjs";

const reference = recorded(import.meta.url);

it("checks material maps, reserved attributes and inconsistent skeletal inputs before export", () => {
  const geo = new BufferGeometry({ positions: new Float32Array(9) });
  const tex = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(255, 255, 255, 255),
  });
  for (const material of [
    new UnlitMaterial({ map: tex }),
    new ShadowMaterial({ map: tex }),
    new ToonMaterial({ gradientMap: tex }),
    new StandardMaterial({ map: tex }),
    new StandardMaterial({ normalMap: tex }),
    new StandardMaterial({ emissiveMap: tex }),
    new StandardMaterial({ occlusionMap: tex }),
    new StandardMaterial({ lightMap: tex }),
  ]) {
    expect(() => writeThreeObject(new Mesh(geo, material))).toThrow(/texture/);
    material.dispose();
  }
  const mat = new UnlitMaterial(),
    m = new Mesh(geo, mat),
    attr = new BufferAttribute(new Float32Array(3), 1);
  attr.semantic = "position";
  geo.setAttribute("custom", attr);
  expect(() => writeThreeObject(m)).toThrow(/Duplicate/);
  const bone = new Bone();
  m.skeleton = new Skeleton([bone]);
  expect(() => writeThreeObject(m)).toThrow(/weighted triangle/);
  tex.dispose();
  geo.dispose();
  mat.dispose();
});

it("emits identity binds for native rigs and preserves untinted, empty and nested instanced scene records", () => {
  const bone = new Bone(),
    g = new BufferGeometry({
      positions: new Float32Array(9),
      joints: new Uint16Array(12),
      weights: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
    });
  const m = new Mesh(g, new UnlitMaterial());
  m.skeleton = new Skeleton([bone]);
  const root = new Group();
  root.add(m, bone);
  const rig = numberIds(writeThreeObject(root));
  const { bindMatrix } = readByThree(reference, "native rig export", rig);
  expect(bindMatrix).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  // An empty r187 InstancedMesh and one with a nested group.
  const asset = parseThreeObject(reference("empty and nested instances"));
  const written = numberIds(writeThreeObject(asset.root));
  const [none, single] = readByThree(
    reference,
    "instanced scene export",
    written,
  );
  expect(none.count).toBe(0);
  expect(single.instanceColor).toBeNull();
  expect(single.childIsGroup).toBe(true);
  asset.dispose();
});
