import * as T from "three";
import { BokehDepthShader } from "three/addons/shaders/BokehShader2.js";
import {
  GTAODepthShader,
  GTAOBlendShader,
} from "three/addons/shaders/GTAOShader.js";
import {
  SSAODepthShader,
  SSAOBlurShader,
} from "three/addons/shaders/SSAOShader.js";
import {
  SSRDepthShader,
  SSRBlurShader,
} from "three/addons/shaders/SSRShader.js";
import { RenderTarget, Texture, createBokehDepthPass } from "@fourjs/render";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { registerEffectPipeline } from "@fourjs/render-webgl";
import { createAddonSceneInputs } from "./addon-scene-inputs-page.mjs";
import { GATES, SIZE } from "./addon-scene-inputs-expected.mjs";
import { rows, pattern } from "./addon-scene-helpers-expected.mjs";
const shaders = {
  BokehDepthShader,
  GTAODepthShader,
  GTAOBlendShader,
  SSAODepthShader,
  SSAOBlurShader,
  SSRDepthShader,
  SSRBlurShader,
};

// Compose the auxiliary debug and filter outputs from public screen nodes.
function graph({ name, near, far, stride, intensity }) {
  const b = new ShaderGraphBuilder("screen");
  const uv = b.attribute("uv");
  const tap = (x, y) =>
    b.sampler(
      "pattern",
      uv.add(b.constant([(x * stride) / SIZE, (y * stride) / SIZE])),
    );
  const center = tap(0, 0);
  const gray = (v) => b.vec4(v, v, v, 1);
  if (name.endsWith("DepthShader")) {
    const depth = center.swizzle("x");
    const denominator = b.constant(far).subtract(depth.multiply(far - near));
    b.output.color = gray(
      b.constant(1).subtract(depth.multiply(near).divide(denominator)),
    );
  } else if (name === "GTAOBlendShader") {
    const rgb = b
      .constant([1, 1, 1])
      .mix(center.swizzle("xyz"), b.constant(intensity));
    b.output.color = b.vec4(rgb, center.swizzle("w"));
  } else if (name === "SSAOBlurShader") {
    let total = b.constant(0);
    for (let j = -2; j <= 2; j++)
      for (let i = -2; i <= 2; i++) total = total.add(tap(i, j).swizzle("x"));
    b.output.color = gray(total.divide(25));
  } else {
    const taps = [center, tap(0, -1), tap(0, 1), tap(-1, 0), tap(1, 0)];
    let alpha = b.constant(0),
      rgb = b.constant([0, 0, 0]);
    for (const t of taps) {
      alpha = alpha.add(t.swizzle("w"));
      rgb = rgb.add(t.swizzle("xyz").multiply(t.swizzle("w")));
    }
    b.output.color = b.vec4(rgb.divide(alpha), alpha.divide(5));
  }
  return b.graph();
}
async function probe(gpu) {
  registerEffectPipeline();
  const session = await createAddonSceneInputs(gpu);
  const { native, reference: ref } = session;
  const target = new RenderTarget({ width: SIZE, height: SIZE, depth: false });
  const gl = new T.WebGLRenderer({ alpha: true });
  const rt = new T.WebGLRenderTarget(SIZE, SIZE);
  gl.setRenderTarget(rt);
  gl.setClearColor(0, 1);
  const scene = new T.Scene(),
    cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), null);
  scene.add(quad);
  const texture = new Texture({
    width: SIZE,
    height: SIZE,
    role: "data",
    filter: "nearest",
    data: pattern(),
  });
  const map = new T.DataTexture(pattern(), SIZE, SIZE);
  map.needsUpdate = true;
  const results = [];
  try {
    for (const row of rows) {
      const { name, near, far, intensity, stride } = row;
      const uniforms = {
        tDiffuse: { value: map },
        tDepth: { value: map },
        resolution: { value: new T.Vector2(SIZE / stride, SIZE / stride) },
        intensity: { value: intensity },
        cameraNear: { value: near },
        cameraFar: { value: far },
        mNear: { value: near },
        mFar: { value: far },
      };
      const material = new T.ShaderMaterial({ ...shaders[name], uniforms });
      if (name === "BokehDepthShader") {
        native.renderer.renderEffect(
          createBokehDepthPass(native.color, native.camera, near, far, target),
        );
        ref.scene.overrideMaterial = material;
        gl.render(ref.scene, ref.camera);
        ref.scene.overrideMaterial = null;
      } else {
        native.renderer.renderEffect({
          kind: "effect",
          source: native.color.colorTexture,
          target,
          effect: {
            kind: "graph",
            graph: graph(row),
            textures: { pattern: texture },
          },
        });
        quad.material = material;
        gl.render(scene, cam);
      }
      material.dispose();
      const actual = new Uint8Array(await native.renderer.readPixels(target));
      const reference = new Uint8Array(actual.length);
      gl.readRenderTargetPixels(rt, 0, 0, SIZE, SIZE, reference);
      results.push(
        GATES.map(({ bx, by }) => {
          const i = 4 * (by * SIZE + bx);
          return [
            Array.from(actual.slice(i, i + 4)),
            Array.from(reference.slice(i, i + 4)),
          ];
        }),
      );
    }
    return results;
  } finally {
    for (const item of [target, texture, map, quad.geometry, rt, gl])
      item.dispose();
    await session.dispose();
  }
}
window.helperProbe = probe;
document.body.dataset.helpers = "ready";
