import { tubeGeometry } from "@fourjs/geometry";
import { Vector3 } from "@fourjs/math";
import { ArcLengthPath, CubicBezierTrajectory } from "@fourjs/motion";
import { expect, it } from "vitest";

it("sweeps native trajectory sections at uniform travel distances", () => {
  const controls = [
    new Vector3(-3, 0, 0),
    new Vector3(-1, 3, 1),
    new Vector3(1, 1, 3),
    new Vector3(3, 0, 4),
  ];
  const curve = new CubicBezierTrajectory({
    p0: controls[0],
    p1: controls[1],
    p2: controls[2],
    p3: controls[3],
    duration: 4,
  });
  const path = new ArcLengthPath([curve]);
  const segments = 12;
  const tube = tubeGeometry({
    path,
    tubularSegments: segments,
    radialSegments: 4,
    radius: 0.2,
  });
  expect(tube.vertexCount).toBe((segments + 1) * 5);
  for (let ring = 0; ring <= segments; ring++) {
    const center = path.sampleDistance((ring * path.length) / segments);
    const first = ring * 5 * 3;
    for (let lane = 0; lane < 3; lane++) {
      const measured =
        (tube.positions[first + lane] + tube.positions[first + 6 + lane]) / 2;
      expect(measured).toBeCloseTo(center.getComponent(lane), 5);
    }
  }
});
