import { decodeFloat16 } from "@fourjs/core";
import { expect, it } from "vitest";
import { RoomEnvironment } from "../src/room-environment.js";
import { DebugEnvironment } from "../src/debug-environment.js";
import { createColorEnvironment } from "../src/color-environment.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches the linear color hit by each cube axis inside the r187 sphere", () => {
  const r187 = recording.inOrder("the linear color hit by each cube axis");

  const cube = createColorEnvironment([0.25, 0, 2]);
  try {
    const pixels = new Uint16Array(cube.data.buffer, cube.data.byteOffset, 24);
    for (let face = 0; face < 6; face++) {
      expect(
        Array.from(pixels.subarray(face * 4, face * 4 + 3), decodeFloat16),
      ).toEqual(r187("color"));
    }
  } finally {
    cube.dispose();
  }
});

// The recordings list every placed child, with instances one by one.
it.each([
  ["RoomEnvironment", RoomEnvironment],
  ["DebugEnvironment", DebugEnvironment],
])(
  "preserves %s transforms, emitter radiance and light placement",
  (name, Native) => {
    const room = new Native(),
      studio = Native === RoomEnvironment;
    try {
      expect(room.position.toArray()).toEqual(recording(name + " position"));
      const expected = recording(name + " children");
      for (const [
        i,
        { matrix, light, color, radiance },
      ] of expected.entries()) {
        const node = room.children[i];
        node.transform.updateLocalMatrix();
        expect(
          Array.from(node.transform.localMatrix.elements, Math.fround),
        ).toEqual(matrix);
        if (light) {
          expect(node.intensity).toBe(light.intensity / (studio ? 1 : Math.PI));
          if (studio) expect(node.range).toBe(light.distance);
        } else if (radiance) {
          expect(
            studio ? node.material.color.slice(0, 3) : node.material.emissive,
          ).toEqual(radiance);
          if (!studio)
            expect(node.material.baseColor.slice(0, 3)).toEqual(color);
        }
      }
      expect(room.children).toHaveLength(expected.length);
    } finally {
      room.dispose();
    }
  },
);
