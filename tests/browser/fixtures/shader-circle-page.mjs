import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, shaderShapeCircle } from "@fourjs/materials";
import { Renderable, RenderTarget } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-circle-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const size = 24;
// Match the neighboring fragments of each 2x2 derivative quad in bottom-up target coordinates.
function expectedMask(x, y, transform, soft) {
  function distanceSquared(px, py) {
    const u = ((px + 0.5) / size) * transform[0] + transform[2],
      v = ((py + 0.5) / size) * transform[1] + transform[3];
    return (2 * u - 1) ** 2 + (2 * v - 1) ** 2;
  }
  const radius = distanceSquared(x, y);
  if (!soft) return radius <= 1 ? 255 : 0;
  const width =
    Math.abs(distanceSquared(x ^ 1, y) - radius) +
    Math.abs(distanceSquared(x, y ^ 1) - radius);
  const t = Math.max(0, Math.min(1, (radius - 1 + width) / (2 * width)));
  return Math.round(255 * (1 - t * t * (3 - 2 * t)));
}
const transforms = [
  [1, 1, 0, 0],
  [-1.4, 0.85, 1.14, -0.09],
];
window.circleProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const geom = planeGeometry({ width: 2, height: 2 }),
    rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    const supportsFour = native.capabilities.maxSamples >= 4;
    for (const [samples, coverage, applyMask] of [
      [1, false, false],
      [1, true, false],
      [4, false, false],
      [4, true, false],
      [4, true, true],
    ]) {
      if (samples === 4 && !supportsFour) continue;
      const soft = coverage && samples > 1;
      const r187 = recorded.inOrder(
        `${gpu ? "webgpu" : "webgl"} ${samples} samples${coverage ? " coverage" : ""}${applyMask ? " mask" : ""}`,
      );
      const target = new RenderTarget({ width: size, height: size, samples });
      const scene = new Scene(),
        camera = new OrthographicCamera({
          left: -1,
          right: 1,
          top: 1,
          bottom: -1,
          near: 0.1,
          far: 4,
        });
      camera.position.z = 2;
      camera.updateProjectionMatrix();
      const b = new NodeMaterialBuilder(),
        point = b.uniform("point", "vec2"),
        opts = { alphaToCoverage: coverage, samples };
      const one = shaderShapeCircle(b, undefined, opts),
        two = shaderShapeCircle(
          b,
          b
            .uv()
            .multiply(transforms[1].slice(0, 2))
            .add(transforms[1].slice(2)),
          opts,
        );
      // A hard uniform probe distinguishes corners, exact radius and just-outside points.
      const boundary = shaderShapeCircle(b, point);
      b.output.color = applyMask
        ? b.vec4(1, 1, 1, one)
        : b.vec4(one, two, boundary, 1);
      const material = b.build({
        alphaToCoverage: coverage,
        uniforms: applyMask ? {} : { point: [0, 0.5] },
      });
      scene.add(new Renderable(geom, material), camera);
      try {
        resolveWorldTransforms(scene);
        for (const coord of soft
          ? [[0.5, 0.5]]
          : [
              [0, 0.5],
              [1.0001, 0.5],
              [-0.25, -0.25],
              [0.5, 0.5],
            ]) {
          if (!applyMask) material.setUniform("point", coord);
          native.render(
            scene,
            [createFullscreenViewport(camera)],
            undefined,
            target,
          );
          const actual = new Uint8Array(await native.readPixels(target)),
            // Bottom row first.
            other = r187("frame");
          let oracleError = 0,
            pairError = 0,
            partial = 0,
            covered = 0;
          for (let y = 0; y < size; y++)
            for (let x = 0; x < size; x++) {
              const offset = 4 * (y * size + x);
              const a = expectedMask(x, y, transforms[0], soft),
                d = expectedMask(x, y, transforms[1], soft);
              const expected = [
                a,
                d,
                (2 * coord[0] - 1) ** 2 + (2 * coord[1] - 1) ** 2 <= 1
                  ? 255
                  : 0,
                255,
              ];
              for (let c = 0; c < (applyMask ? 1 : 4); c++) {
                const n = actual[offset + c],
                  r = other[offset + c];
                pairError = Math.max(pairError, Math.abs(n - r));
                if (applyMask) {
                  // A four-sample resolve can only contain zero to four covered samples.
                  for (const value of [n, r]) {
                    // RGBA8 hardware may round either way when a quarter sample is fractional.
                    const resolved = (Math.round((value * 4) / 255) * 255) / 4;
                    oracleError = Math.max(
                      oracleError,
                      Math.floor(resolved) - value,
                      value - Math.ceil(resolved),
                      Math.abs(value - a) - 64,
                    );
                  }
                  if (a === 0 || a === 255)
                    oracleError = Math.max(
                      oracleError,
                      Math.abs(n - a),
                      Math.abs(r - a),
                    );
                  else if (n > 0 && n < 255) partial++;
                } else {
                  oracleError = Math.max(
                    oracleError,
                    Math.abs(n - expected[c]),
                    Math.abs(r - expected[c]),
                  );
                  if (c === 0 && n > 0 && n < 255) partial++;
                }
                if (c === 0 && n === 255) covered++;
              }
            }
          rows.push({
            samples,
            coverage,
            applyMask,
            coord,
            oracleError,
            pairError,
            partial,
            covered,
          });
        }
      } finally {
        target.dispose();
        material.dispose();
      }
    }
    return { supportsFour, rows };
  } finally {
    geom.dispose();
    native.dispose();
  }
};
document.body.dataset.shaderCircle = "ready";
