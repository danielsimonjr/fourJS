import * as T from "three";
import {
  SMAAEdgesShader,
  SMAAWeightsShader,
  SMAABlendShader,
} from "three/addons/shaders/SMAAShader.js";
import { RenderTarget, SmaaPass } from "@fourjs/render";
import { registerEffectPipeline } from "@fourjs/render-webgl";
import { createAddonSceneInputs } from "./addon-scene-inputs-page.mjs";
import { SIZE } from "./addon-scene-inputs-expected.mjs";
import { lookup, edges, horizontal } from "./addon-scene-smaa-expected.mjs";

async function probe({ gpu, source }) {
  registerEffectPipeline();
  const area = await lookup(source, "Area", 160, 560);
  const search = await lookup(source, "Search", 66, 33);
  const session = await createAddonSceneInputs(gpu);
  const { native, reference: ref } = session;
  const make = (format = "rgba16float") =>
    new RenderTarget({ width: SIZE, height: SIZE, format, depth: false });
  const edge = make(),
    weights = make(),
    target = make("rgba8");
  const pass = new SmaaPass();
  const gl = new T.WebGLRenderer({ alpha: true });
  gl.setClearColor(0, 0);
  const scene = new T.Scene(),
    cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), null);
  scene.add(quad);
  const rt = () => new T.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: false });
  const re = rt(),
    rw = rt(),
    rc = rt();
  const raw = await ref.renderer.readRenderTargetPixelsAsync(
    ref.color,
    0,
    0,
    SIZE,
    SIZE,
  );
  const color = new Uint8Array(raw.length);
  const stride = SIZE * 4;
  for (let y = 0; y < SIZE; y++)
    color.set(
      raw.subarray(y * stride, (y + 1) * stride),
      (gpu ? SIZE - 1 - y : y) * stride,
    );
  const image = (data, w, h, filter = T.LinearFilter) => {
    const texture = new T.DataTexture(data, w, h);
    texture.magFilter = texture.minFilter = filter;
    texture.needsUpdate = true;
    return texture;
  };
  const diffuse = image(color, SIZE, SIZE),
    ta = image(area, 160, 560),
    ts = image(search, 66, 33, T.NearestFilter);
  function draw(shader, uniforms, out) {
    const material = new T.ShaderMaterial({
      ...shader,
      uniforms: Object.fromEntries(
        Object.entries({
          resolution: new T.Vector2(1 / SIZE, 1 / SIZE),
          ...uniforms,
        }).map(([name, value]) => [name, { value }]),
      ),
    });
    quad.material = material;
    gl.setRenderTarget(out);
    gl.render(scene, cam);
    const result = new Uint8Array(color.length);
    gl.readRenderTargetPixels(out, 0, 0, SIZE, SIZE, result);
    material.dispose();
    return result;
  }
  const results = [];
  try {
    const nativeColor = new Uint8Array(
      await native.renderer.readPixels(native.color),
    );
    for (const threshold of [0.1, 0.98]) {
      for (const p of pass.createPasses({
        source: native.color,
        edges: edge,
        weights,
        target,
        threshold,
      }))
        native.renderer.renderEffect(p);
      const actualEdges = new Float32Array(
        await native.renderer.readPixels(edge),
      );
      const actualWeights = new Float32Array(
        await native.renderer.readPixels(weights),
      );
      const actualColor = new Uint8Array(
        await native.renderer.readPixels(target),
      );
      const referenceEdges = draw(
        { ...SMAAEdgesShader, defines: { SMAA_THRESHOLD: String(threshold) } },
        { tDiffuse: diffuse },
        re,
      );
      const referenceWeights = draw(
        SMAAWeightsShader,
        { tDiffuse: re.texture, tArea: ta, tSearch: ts },
        rw,
      );
      const referenceColor = draw(
        SMAABlendShader,
        { tDiffuse: rw.texture, tColor: diffuse },
        rc,
      );
      const expected = edges(color, threshold),
        nativeExpected = edges(nativeColor, threshold);
      let nonzero = 0,
        edgeError = 0,
        weightError = 0,
        blendError = 0;
      const samples = [];
      for (let i = 0; i < color.length; i++) {
        if (expected[i]) nonzero++;
        edgeError = Math.max(
          edgeError,
          Math.abs(expected[i] - referenceEdges[i]),
          Math.abs(nativeExpected[i] - 255 * actualEdges[i]),
          Math.abs(referenceEdges[i] - 255 * actualEdges[i]),
        );
        weightError = Math.max(
          weightError,
          Math.abs(referenceWeights[i] - 255 * actualWeights[i]),
        );
        blendError = Math.max(
          blendError,
          Math.abs(referenceColor[i] - actualColor[i]),
        );
        if (i % 4 === 1 && expected[i]) {
          const x = ((i - 1) / 4) % SIZE,
            y = Math.floor(i / stride);
          samples.push({
            x,
            y,
            oracle: horizontal(expected, area, search, x, y),
            native: Array.from(
              actualWeights.slice(i - 1, i + 1),
              (v) => 255 * v,
            ),
            reference: Array.from(referenceWeights.slice(i - 1, i + 1)),
          });
        }
      }
      results.push({
        threshold,
        nonzero,
        edgeError,
        weightError,
        blendError,
        samples,
      });
    }
    return results;
  } finally {
    for (const item of [
      edge,
      weights,
      target,
      pass,
      quad.geometry,
      re,
      rw,
      rc,
      diffuse,
      ta,
      ts,
      gl,
    ])
      item.dispose();
    await session.dispose();
  }
}
window.smaaScene = probe;
document.body.dataset.smaaScene = "ready";
