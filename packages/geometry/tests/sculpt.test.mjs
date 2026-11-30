import { expect, it } from "vitest";
import {
  toolDrag,
  toolScale,
  toolPinch,
} from "three/addons/misc/SculptorTools.js";
import { BufferGeometry, sculptGeometry } from "../src/index.js";
const center = { x: 0, y: 0, z: 0 };
it.each(["drag", "scale", "pinch"])(
  "matches r187 %s movement and publishes edited normals",
  (tool) => {
    const positions = new Float32Array([
      0, 0, 0, 0.25, 0, 0, 0, 0.5, 0, 1, 0, 0, 2, 1, 0, 3, 0, 0,
    ]);
    for (const strength of [-3, 2]) {
      const g = new BufferGeometry({ positions: positions.slice() });
      const input = positions.slice(),
        mesh = { getVertices: () => input };
      const args = [mesh, [0, 1, 2], [0, 0, 0], 1];
      const stroke =
        tool === "drag"
          ? { tool, offset: { x: 0.25, y: 0, z: strength } }
          : { tool, strength };
      if (tool === "drag") toolDrag(...args, [0.25, 0, strength]);
      else if (tool === "scale") toolScale(...args, strength);
      else toolPinch(...args, Math.abs(strength), strength < 0);
      const previous = g.version;
      expect(sculptGeometry(g, center, 1, stroke)).toBe(
        tool === "drag" ? 3 : 2,
      );
      expect(g.positions).toEqual(input);
      expect(g.normals.length).toBe(positions.length);
      expect(g.version).toBeGreaterThan(previous);
      const after = g.version;
      expect(sculptGeometry(g, { x: 10, y: 10, z: 10 }, 1, stroke)).toBe(0);
      expect(g.version).toBe(after);
      expect(() => sculptGeometry(g, center, 0, stroke)).toThrow();
      g.dispose();
      expect(() => sculptGeometry(g, center, 1, stroke)).toThrow();
    }
  },
);
