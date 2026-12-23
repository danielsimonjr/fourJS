import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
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
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it.each([false, true])(
  "matches authored r187 mesh frames, Phong parameters and texture slots in wire mode %s",
  (wire) => {
    const bytes = framedTds(wire);
    const handles = [];
    try {
      // The r187 TDSLoader mesh for the same bytes.
      const ref = reference(`mesh, wire ${wire}`);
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
          ref.matrixWorld,
        );
        const a = mesh.geometry.positions;
        expect([...a]).toEqual(ref.positions);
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
          world.fromArray(a, i).applyMatrix4({ elements: ref.matrixWorld });
          world
            .toArray()
            .forEach((value, c) =>
              expect(value).toBeCloseTo(parsed.meshes[0].positions[i + c], 5),
            );
        }
        expect(mat.side).toBe(ref.material.side);
        expect(mat.transparent).toBe(ref.material.transparent);
        expect(mat.opacity).toBe(ref.material.opacity);
        expect(mat.getUniform("shininess")[0]).toBe(ref.material.shininess);
        for (const [name, src] of [
          ["color", ref.material.color],
          ["specular", ref.material.specular],
        ])
          // FourJS converts gamma-tagged 3DS colors to its linear working space.
          (wire ? src.authored : src.linear).forEach((v, i) =>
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
          expect(map.name).toBe(ref.textures[name].name);
          expect(map.offset).toEqual(ref.textures[name].offset);
          ref.textures[name].repeat.forEach((v, i) =>
            expect(map.scale[i]).toBeCloseTo(v, 6),
          );
        }
      } finally {
        scene.dispose();
      }
      expect(handles.every((t) => !t.disposed)).toBe(true);
    } finally {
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
  const w = resolveWorldTransform(group),
    buf = shear.meshes[0].geometry.positions;
  for (let i = 0; i < buf.length; i += 3) {
    const world = new Vector3().fromArray(buf, i).applyMatrix4(w);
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
  const { material } = reference("plain material");
  const scene = instantiateTds(createTdsLoader().parse(bytes));
  try {
    expect(scene.meshes[0].material.getUniform("shininess")[0]).toBe(
      material.shininess,
    );
    material.specular.authored.forEach((v, i) =>
      expect(scene.meshes[0].material.getUniform("specular")[i]).toBeCloseTo(
        v,
        7,
      ),
    );
  } finally {
    scene.dispose();
  }
});
