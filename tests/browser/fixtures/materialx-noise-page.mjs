import {
  NodeMaterialBuilder,
  materialXPerlin,
  materialXCell,
  materialXFractal,
  materialXUnifiedNoise,
} from "@fourjs/materials";
import { withNoiseTargets } from "./materialx-noise-targets.mjs";
import {
  perlinReference,
  cellReference,
  fractalReference,
  unifiedReference,
} from "./materialx-noise-reference.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/materialx-noise-page.json" with { type: "json" };
const recorded = recordedPage(recording);
const fields = [
  ["mx_noise_float", "perlin", 1, [2, 3]],
  ["mx_noise_vec3", "perlin", 3, [2, 3]],
  ["mx_noise_vec4", "perlin", 4, [2, 3]],
  ["mx_cell_noise_float", "cell", 1, [2, 3]],
  ["mx_cell_noise_vec3", "cell", 3, [2, 3]],
  ["mx_fractal_noise_float_2d", "fractal", 1, [2]],
  ["mx_fractal_noise_float", "fractal", 1, [3]],
  ["mx_fractal_noise_vec2", "fractal", 2, [3]],
  ["mx_fractal_noise_vec3", "fractal", 3, [3]],
  ["mx_fractal_noise_vec4", "fractal", 4, [3]],
  ["mx_unifiednoise2d", "unified", 1, [2]],
  ["mx_unifiednoise3d", "unified", 1, [3]],
];
const points = [
  [-2.125, 0.625, 3.375],
  [1.375, -3.125, 2.625],
  [-3, 5, -2],
  [-0.0009765625, -2.9990234375, 0.25],
];
const expanded = (v) =>
  v.length === 1
    ? [v[0], v[0], v[0], 1]
    : v.length === 2
      ? [...v, 0, 1]
      : v.length === 3
        ? [...v, 1]
        : v;
function output(b, n, w) {
  return w === 1
    ? b.vec4(n, n, n, 1)
    : w === 2
      ? b.vec4(n, 0, 1)
      : w === 3
        ? b.vec4(n, 1)
        : n;
}
window.materialXNoiseProbe = async (gpu, wideFractals = false) =>
  withNoiseTargets(
    gpu,
    recorded.inOrder(wideFractals ? "wide fractals" : gpu ? "webgpu" : "webgl"),
    async (render) => {
      const rows = [];
      for (const [name, field, width, dimensions] of fields) {
        if ((field === "fractal" && width >= 3) !== wideFractals) continue;
        for (const dim of dimensions) {
          const b = new NodeMaterialBuilder(),
            p = b.uniform("point", dim === 2 ? "vec2" : "vec3"),
            opts = b.uniform("settings", "vec4");
          const freq = [1.5, -0.75, 0.5].slice(0, dim),
            offset = [0.25, 0.125, -0.375].slice(0, dim);
          const a = opts.swizzle("x"),
            b1 = opts.swizzle("y"),
            c = opts.swizzle("z"),
            d = opts.swizzle("w");
          let n;
          if (field === "cell") {
            n = materialXCell(b, p, width);
          } else if (field === "perlin") {
            n = materialXPerlin(b, p, {
              channels: width,
              amplitude: a,
              pivot: b1,
            });
          } else if (field === "fractal") {
            n = materialXFractal(b, p, {
              channels: width,
              octaves: a,
              lacunarity: b1,
              diminish: c,
              amplitude: d,
            });
          } else {
            n = materialXUnifiedNoise(b, a, p, {
              frequency: freq,
              offset,
              jitter: b1,
              minimum: -0.25,
              maximum: 0.75,
              clampOutput: c,
              octaves: 3,
              lacunarity: 1.75,
              diminish: 0.5,
              style: d,
            });
          }
          b.output.color = output(b, n, width);
          const material = b.build();
          await render(material, async (draw) => {
            const settings =
              field === "unified"
                ? [
                    [0, 1, 0, 0],
                    [1, 1 + 1 / 1024, 1, 0],
                    [2, 0.5, 0, 0],
                    [2, 1.25, 0, 1],
                    [3, 1, 0, 0],
                    [3, 1 - 1 / 1024, 1, 0],
                  ]
                : field === "fractal"
                  ? [
                      [0, 2, 0.5, 1],
                      [1, 2, 0.5, 1],
                      [4, 1.75, -0.25, 1.5],
                      [3, -1.5, 0.375, -0.5],
                    ]
                  : field === "perlin"
                    ? [
                        [1, 0, 0, 0],
                        [-1.5, 0.25, 0, 0],
                        [0.5, -0.125, 0, 0],
                        [1, 0, 0, 0],
                      ]
                    : [
                        [0, 0, 0, 0],
                        [0, 0, 0, 0],
                        [0, 0, 0, 0],
                        [0, 0, 0, 0],
                      ];
            for (const [i, values] of settings.entries()) {
              const point = points[i % points.length].slice(0, dim);
              material.setUniform("point", point);
              if (field !== "cell") material.setUniform("settings", values);

              const [aa, bb, cc, dd] = values;
              const expected =
                field === "perlin"
                  ? perlinReference(point, width).map((v) => v * aa + bb)
                  : field === "cell"
                    ? cellReference(point, width)
                    : field === "fractal"
                      ? fractalReference(point, width, aa, bb, cc).map(
                          (v) => v * dd,
                        )
                      : unifiedReference(point, aa, {
                          frequency: freq,
                          offset,
                          jitter: bb,
                          minimum: -0.25,
                          maximum: 0.75,
                          clampOutput: cc,
                          octaves: 3,
                          lacunarity: 1.75,
                          diminish: 0.5,
                          style: dd,
                        });
              rows.push({
                name,
                dim,
                point,
                values,
                expected: expanded(expected),
                ...(await draw()),
              });
            }
          });
        }
      }
      return rows;
    },
    wideFractals,
  );
document.body.dataset.materialxNoise = "ready";
