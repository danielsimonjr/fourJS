import { BufferGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  shaderCotangentFrame,
  shaderParallaxDirection,
  shaderParallaxUv,
  shaderAnisotropicBentNormal,
} from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-tangent-frame-page.json" with { type: "json" };

function nativeMaterial(mode, authored) {
  const b = new NodeMaterialBuilder();
  const p = b.attribute("position").subtract([0, 0, 4]),
    normal = b.attribute("normal").normalize(),
    texUv = b.uv();
  const view = b.constant([0, 0, 0]).subtract(p).normalize();
  const derived = shaderCotangentFrame(b, p, normal, texUv);
  const frame = authored
    ? b.matrixFromColumns(
        b.attribute("worldTangent"),
        b.attribute("worldBitangent"),
        normal,
      )
    : derived;
  const eye = shaderParallaxDirection(frame, view);
  let result;
  if (mode === "tangent") result = derived.multiply([1, 0, 0]);
  if (mode === "bitangent") result = derived.multiply([0, 1, 0]);
  if (mode === "basis") result = frame.multiply([0.3, 0.7, 0.1]);
  if (mode === "direction") result = eye;
  if (mode === "parallax")
    result = b.vec3(shaderParallaxUv(texUv, eye, [0.4, -0.2]), 0.05);
  if (mode === "bent")
    result = shaderAnisotropicBentNormal(
      b,
      normal,
      view,
      b.constant([0.6, 0.8, 0]),
      0.8,
      0.15,
    );
  b.output.color = b.vec4(result.multiply(0.26).add(0.431), 1);
  return b.build();
}
window.shaderTangentFrameProbe = async function (gpu) {
  const r187 = recordedPage(recording).inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const w = 8,
    h = 8;
  const out = new RenderTarget({ width: w, height: h });
  const camera = new PerspectiveCamera({
    fieldOfView: Math.PI / 3,
    aspect: 1,
    near: 0.1,
    far: 20,
  });
  camera.position.z = 4;
  const view = createFullscreenViewport(camera);
  const result = [];
  try {
    for (const profile of ["ordinary", "mirrored", "collapsed", "authored"]) {
      // The four corners of r187's PlaneGeometry(6, 6).
      const uvs = [
        [0, 1],
        [1, 1],
        [0, 0],
        [1, 0],
      ].flatMap(([x, y]) =>
        profile === "mirrored"
          ? [0.1 + y * 1.7 - x * 0.2, 0.7 + x * 0.8]
          : profile === "collapsed"
            ? [0.25, 0.25]
            : [x, y],
      );
      const streams = {
        positions: new Float32Array([-3, 3, 0, 3, 3, 0, -3, -3, 0, 3, -3, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
        uvs: new Float32Array(uvs),
        indices: new Uint16Array([0, 2, 1, 2, 3, 1]),
        tangents:
          profile === "authored"
            ? new Float32Array([0, 0, 0, 0].flatMap(() => [0.6, 0.8, 0, -1]))
            : undefined,
      };
      const geo = new BufferGeometry(streams);
      try {
        for (const mode of [
          "tangent",
          "bitangent",
          "basis",
          "direction",
          "parallax",
          "bent",
        ]) {
          const mat = nativeMaterial(mode, profile === "authored");
          try {
            const scene = new Scene();
            scene.add(new Mesh(geo, mat));
            resolveWorldTransforms(scene);
            native.render(scene, [view], undefined, out);
            const actual = new Uint8Array(await native.readPixels(out)),
              raw = r187(`${profile} ${mode}`);
            let max = 0;
            const colors = new Set();
            for (let y = 0; y < h; y++)
              for (let x = 0; x < w; x++) {
                const offset = (y * w + x) * 4,
                  refOffset = ((gpu ? h - y - 1 : y) * w + x) * 4;
                colors.add(actual.slice(offset, offset + 3).join(","));
                for (let c = 0; c < 4; c++)
                  max = Math.max(
                    max,
                    Math.abs(actual[offset + c] - raw[refOffset + c]),
                  );
              }
            result.push({ profile, mode, max, colors: colors.size });
          } finally {
            mat.dispose();
          }
        }
      } finally {
        geo.dispose();
      }
    }
    return result;
  } finally {
    out.dispose();
    native.dispose();
  }
};
document.body.dataset.tangentFrame = "ready";
