import type { VrmlBackgroundLayer } from "@fourjs/assets";
import { spherePatchGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { srgbToLinear } from "@fourjs/math";

/** Build an inward-facing sky or ground sphere with VRML's height-linear sRGB interpolation. */
export function vrmlBackgroundMesh(layer: VrmlBackgroundLayer) {
  const radius = 10000;
  const geometry = spherePatchGeometry({
    radius,
    widthSegments: 32,
    heightSegments: 16,
    thetaStart: layer.sky ? 0 : Math.PI / 2,
    thetaLength: layer.sky ? Math.PI : 1.5 * Math.PI,
  });
  const stops = layer.colors;
  const gradient = layer.angles.length > 0;
  const material = new StandardMaterial({
    baseColor: gradient
      ? [1, 1, 1, 1]
      : [
          srgbToLinear(stops[0]),
          srgbToLinear(stops[1]),
          srgbToLinear(stops[2]),
          1,
        ],
    unlit: true,
    side: "back",
    vertexColors: gradient,
    depthWrite: false,
    depthTest: false,
  });
  if (gradient) {
    // Both tables ascend from the pole. Work once per latitude for all 33 seam-inclusive vertices.
    const heights = [
      -radius,
      ...layer.angles.map((a) => -radius * Math.cos(a)),
    ];
    const colors = new Float32Array(geometry.vertexCount * 4);
    for (let start = 0; start < geometry.vertexCount; start += 33) {
      const height = geometry.positions[start * 3 + 1] * (layer.sky ? -1 : 1);
      let upper = 1;
      while (upper < heights.length - 1 && height > heights[upper]) upper++;
      const distance = heights[upper] - heights[upper - 1];
      const t =
        distance === 0
          ? 0
          : Math.min(1, Math.max(0, (height - heights[upper - 1]) / distance));
      const rgb = [0, 1, 2].map((channel) => {
        const a = stops[(upper - 1) * 3 + channel],
          b = stops[upper * 3 + channel];
        return srgbToLinear(a + (b - a) * t);
      });
      rgb.push(1);
      for (let i = start; i < start + 33; i++) colors.set(rgb, i * 4);
    }
    geometry.colors = colors;
  }
  return { geometry, material };
}
