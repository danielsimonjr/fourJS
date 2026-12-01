import { expect, it, vi } from "vitest";
import { TDSLoader } from "three/addons/loaders/TDSLoader.js";
import {
  DoubleSide,
  TextureLoader,
  Texture as RefTexture,
  Vector3,
} from "three";
import { createTdsLoader } from "@fourjs/assets";
import { Texture } from "@fourjs/render";
import { resolveWorldTransform } from "@fourjs/scene";
import {
  framedTds,
  file,
  chunk,
  str,
  part,
  points,
  face,
  word,
} from "../../assets/tests/tds-fixture.js";
import { instantiateTds } from "../src/tds.js";

it.each([false, true])(
  "matches authored r187 mesh frames, Phong parameters and texture slots in wire mode %s",
  (wire) => {
    const bytes = framedTds(wire);
    const image = vi
      .spyOn(TextureLoader.prototype, "load")
      .mockImplementation((name) => {
        const t = new RefTexture();
        t.name = name;
        return t;
      });
    const handles = [];
    try {
      const ref = new TDSLoader().parse(bytes, "").children[0];
      ref.updateMatrixWorld(true);
      const parsed = createTdsLoader().parse(bytes);
      const maps = new Map();
      const scene = instantiateTds(parsed, (map, slot) => {
        const t = new Texture({
          width: 1,
          height: 1,
          data: Uint8Array.of(128, 128, 128, 255),
        });
        maps.set(slot, { t, map });
        handles.push(t);
        return t;
      });
      try {
        const mesh = scene.meshes[0],
          mat = mesh.material,
          group = scene.scene.children[0];
        expect(group.name).toBe(ref.name);
        expect(Array.from(resolveWorldTransform(group).elements)).toEqual(
          ref.matrixWorld.elements,
        );
        const a = mesh.geometry.positions,
          b = ref.geometry.attributes.position.array;
        expect([...a]).toEqual([...b]);
        expect(mesh.geometry.mode).toBe(wire ? "lines" : "triangles");
        if (wire) {
          expect(Array.from(mesh.geometry.indices)).toEqual([
            0, 1, 1, 2, 2, 0, 0, 2, 2, 3, 3, 0,
          ]);
          expect(parsed.materials[0].wireWidth).toBe(
            ref.material.wireframeLinewidth,
          );
        }
        const world = new Vector3();
        for (let i = 0; i < a.length; i += 3) {
          world.fromArray(a, i).applyMatrix4(ref.matrixWorld);
          world
            .toArray()
            .forEach((value, c) =>
              expect(value).toBeCloseTo(parsed.meshes[0].positions[i + c], 5),
            );
        }
        expect(mat.side).toBe(
          ref.material.side === DoubleSide ? "double" : "front",
        );
        expect(mat.transparent).toBe(ref.material.transparent);
        expect(mat.opacity).toBe(ref.material.opacity);
        expect(mat.getUniform("shininess")[0]).toBe(ref.material.shininess);
        for (const [name, src] of [
          ["color", ref.material.color],
          ["specular", ref.material.specular],
        ])
          // FourJS converts gamma-tagged 3DS colors to its linear working space.
          (wire ? src : src.clone().convertSRGBToLinear())
            .toArray()
            .forEach((v, i) =>
              expect(mat.getUniform(name)[i]).toBeCloseTo(v, 6),
            );
        for (const [name, slot] of [
          ["map", "diffuse"],
          ["specularMap", "specular"],
          ["bumpMap", "bump"],
          ["alphaMap", "opacity"],
        ]) {
          const { map, t } = maps.get(slot);
          expect(mat.getTexture(name)).toBe(t);
          expect(map.name).toBe(ref.material[name].name);
          expect(map.offset).toEqual(ref.material[name].offset.toArray());
          ref.material[name].repeat
            .toArray()
            .forEach((v, i) => expect(map.scale[i]).toBeCloseTo(v, 6));
          ref.material[name].dispose();
        }
        ref.material.dispose();
        ref.geometry.dispose();
      } finally {
        scene.dispose();
      }
      expect(handles.every((t) => !t.disposed)).toBe(true);
    } finally {
      image.mockRestore();
      for (const t of handles) t.dispose();
    }
  },
);
it("preserves singular-frame world vertices and retains shear in an exact matrix", () => {
  const parser = createTdsLoader(),
    singular = parser.parse(framedTds(false, Array(12).fill(0)));
  expect(() =>
    createTdsLoader({ maximumBytes: 1 }).parse(framedTds(false)),
  ).toThrow(/maximumBytes/);
  const s = instantiateTds(singular);
  expect(s.meshes[0].geometry.positions).toEqual(singular.meshes[0].positions);
  s.dispose();
  const parsed = parser.parse(
    framedTds(false, [1, 0, 0, 0, 1, 0, 0.5, 0, 1, 0, 0, 0]),
  );
  const shear = instantiateTds(parsed);
  const group = shear.scene.children[0];
  expect(group.transform.matrixAutoUpdate).toBe(false);
  const w = resolveWorldTransform(group).elements,
    buf = shear.meshes[0].geometry.positions;
  for (let i = 0; i < buf.length; i += 3) {
    const world = new Vector3().fromArray(buf, i).applyMatrix4({ elements: w });
    expect(world.toArray()).toEqual([
      ...parsed.meshes[0].positions.slice(i, i + 3),
    ]);
  }
  shear.dispose();
});

it("uses the r187 Phong defaults for material records without authored highlights", () => {
  const bytes = Uint8Array.from(
    file(
      chunk(0xafff, chunk(0xa000, str("plain"))),
      part(
        points,
        chunk(
          0x4120,
          word(1),
          face,
          chunk(0x4130, str("plain"), word(1), word(0)),
        ),
      ),
    ),
  ).buffer;
  const ref = new TDSLoader().parse(bytes, "").children[0];
  const scene = instantiateTds(createTdsLoader().parse(bytes));
  try {
    expect(scene.meshes[0].material.getUniform("shininess")[0]).toBe(
      ref.material.shininess,
    );
    ref.material.specular
      .toArray()
      .forEach((v, i) =>
        expect(scene.meshes[0].material.getUniform("specular")[i]).toBeCloseTo(
          v,
          7,
        ),
      );
  } finally {
    scene.dispose();
    ref.geometry.dispose();
    ref.material.dispose();
  }
});
