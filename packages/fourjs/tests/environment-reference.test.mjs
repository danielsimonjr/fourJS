import { expect, it } from "vitest";
import { Color, DataUtils, Raycaster, Vector3 } from "three";
import { ColorEnvironment } from "three/addons/environments/ColorEnvironment.js";
import { RoomEnvironment as Studio } from "three/addons/environments/RoomEnvironment.js";
import { DebugEnvironment as Diagnostic } from "three/addons/environments/DebugEnvironment.js";
import { RoomEnvironment } from "../src/room-environment.js";
import { DebugEnvironment } from "../src/debug-environment.js";
import { createColorEnvironment } from "../src/color-environment.js";

it("matches the linear color hit by each cube axis inside the r187 sphere", () => {
  const color = new Color(0.25, 0, 2);
  const ref = new ColorEnvironment(color);
  const cube = createColorEnvironment(color.toArray());
  try {
    const pixels = new Uint16Array(cube.data.buffer, cube.data.byteOffset, 24);
    for (let face = 0; face < 6; face++) {
      const direction = new Vector3().setComponent(
        Math.floor(face / 2),
        face % 2 ? -1 : 1,
      );
      const [hit] = new Raycaster(new Vector3(), direction).intersectObject(
        ref,
      );
      expect(
        Array.from(
          pixels.subarray(face * 4, face * 4 + 3),
          DataUtils.fromHalfFloat,
        ),
      ).toEqual(hit.object.material.color.toArray());
    }
  } finally {
    cube.dispose();
    ref.dispose();
  }
});

it.each([
  [Studio, RoomEnvironment],
  [Diagnostic, DebugEnvironment],
])(
  "preserves %s transforms, emitter radiance and light placement",
  (Reference, Native) => {
    const ref = new Reference(),
      room = new Native();
    try {
      expect(room.position.toArray()).toEqual(ref.position.toArray());
      ref.updateMatrixWorld();
      let index = 0;
      for (const source of ref.children) {
        for (let i = 0; i < (source.isInstancedMesh ? source.count : 1); i++) {
          const node = room.children[index++];
          node.transform.updateLocalMatrix();
          const expected = source.matrix.clone();
          if (source.isInstancedMesh) source.getMatrixAt(i, expected);
          expect(
            Array.from(node.transform.localMatrix.elements, Math.fround),
          ).toEqual(expected.elements.map(Math.fround));
          if (source.isPointLight) {
            expect(node.intensity).toBe(
              source.intensity / (Reference === Diagnostic ? Math.PI : 1),
            );
            if (Reference === Studio) expect(node.range).toBe(source.distance);
          } else if (source.material.emissiveIntensity > 1) {
            const rgb = source.material.emissive
              .clone()
              .multiplyScalar(source.material.emissiveIntensity)
              .toArray();
            expect(
              Reference === Studio
                ? node.material.color.slice(0, 3)
                : node.material.emissive,
            ).toEqual(rgb);
            if (Reference === Diagnostic)
              expect(node.material.baseColor.slice(0, 3)).toEqual(
                source.material.color.toArray(),
              );
          }
        }
      }
      expect(room.children).toHaveLength(index);
    } finally {
      room.dispose();
      ref.dispose();
    }
  },
);
