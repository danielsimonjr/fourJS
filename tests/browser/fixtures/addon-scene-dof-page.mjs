import * as THREE from "three";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { BokehShader } from "three/addons/shaders/BokehShader.js";
import { DepthLimitedBlurShader } from "three/addons/shaders/DepthLimitedBlurShader.js";
import {
  createBokehPass,
  createDepthLimitedBlurPass,
  RenderTarget,
} from "@fourjs/render";
import {
  createFullscreenViewport,
  PerspectiveCamera,
  Scene,
} from "@fourjs/scene";
import { createAddonSceneInputs } from "./addon-scene-inputs-page.mjs";
import { CLEAR, FAR, NEAR, SIZE } from "./addon-scene-inputs-expected.mjs";
import {
  DOF_BACKGROUND_TEXEL,
  DOF_ROWS,
  DOF_TEXELS,
} from "./addon-scene-dof-expected.mjs";

/**
 * The #1409e-1 depth-of-field comparison over the shared #1409e scene-input
 * harness: r187 `BokehShader` and `DepthLimitedBlurShader` drawn per uniform
 * over the harness's `tColor` / `tDepth`, against the native fourJS passes
 * (`createBokehPass`, `createDepthLimitedBlurPass`) and the renderer-free CPU
 * oracle in `addon-scene-dof-expected.mjs`.
 *
 * ## Inputs
 *
 * `createAddonSceneInputs` renders the shared 32×32 box-and-sphere scene and
 * leaves the live `tColor` (RGBA8) and `tDepth` (window depth in the red
 * channel of a half-float target — **not** RGBA-packed depth) targets in
 * place. Both engines' DOF passes consume the *same* textures: fourJS
 * samples them in-engine, and r187 samples `DataTexture` copies built from
 * the fourJS readback, whose gate texels the #1409e-0 check proved equal to
 * r187's own scene renders and to the CPU oracle — so the only difference
 * under test is the shader.
 *
 * Both `BokehShader` rows set `defines.DEPTH_PACKING = 0` (the module
 * default is 1, RGBA `unpackRGBAToDepth`, which this harness does not
 * produce) so `getDepth` reads `.x`; `DepthLimitedBlurShader` needs the same
 * override for the same reason. `KERNEL_RADIUS` stays at the module's own
 * default 4, `PERSPECTIVE_CAMERA` at its default 1, and the Bokeh
 * `aspect`/`nearClip`/`farClip` and blur `size`/`cameraNear`/`cameraFar`
 * uniforms stay at the harness camera's values.
 *
 * ## Readback conventions
 *
 * The DOF destinations are half-float 32×32 targets cleared to the scene
 * clear colour before every row, so a discarded fragment (the
 * depth-limited shader's far-plane behaviour) reads back as the clear. The
 * r187 side draws through a `ShaderPass` on a plain `THREE.WebGLRenderer`
 * (the add-on GLSL passes are WebGL programs), whose
 * `readRenderTargetPixelsAsync` returns raw half-float words decoded with
 * `DataUtils.fromHalfFloat`; its row order is bottom-up like fourJS
 * `readPixels`, so no flip is applied — the same convention
 * `addon-rest-b-page.mjs` names.
 */

/** The harness textures as r187 `DataTexture`s: linear RGBA8 colour, red float depth. */
async function referenceTextures(native) {
  const colourBytes = new Uint8Array(
    await native.renderer.readPixels(native.color),
  );
  const colour = new THREE.DataTexture(colourBytes, SIZE, SIZE);
  colour.minFilter = THREE.LinearFilter;
  colour.magFilter = THREE.LinearFilter;
  colour.needsUpdate = true;
  // `readPixels` returns RGBA-interleaved words; the depth lives in the red
  // channel, and the RedFormat DataTexture wants one component per texel.
  const depthWords = new Float32Array(
    await native.renderer.readPixels(native.depth),
  );
  const depth = new THREE.DataTexture(
    Float32Array.from(
      { length: SIZE * SIZE },
      (_, texel) => depthWords[4 * texel],
    ),
    SIZE,
    SIZE,
    THREE.RedFormat,
    THREE.FloatType,
  );
  // The depth is only ever sampled at exact texel centres, so nearest
  // filtering is exact and keeps the float texture filterable without the
  // OES_texture_float_linear extension.
  depth.minFilter = THREE.NearestFilter;
  depth.magFilter = THREE.NearestFilter;
  depth.needsUpdate = true;
  return { colour, depth };
}

/** The r187 `BokehShader` pass: `DEPTH_PACKING` 0 over the harness depth. */
function bokehPass(textures) {
  const pass = new ShaderPass(
    {
      ...BokehShader,
      defines: { ...BokehShader.defines, DEPTH_PACKING: 0 },
    },
    "tColor",
  );
  pass.uniforms.tDepth.value = textures.depth;
  pass.uniforms.aspect.value = 1;
  pass.uniforms.nearClip.value = NEAR;
  pass.uniforms.farClip.value = FAR;
  return pass;
}

/** The r187 `DepthLimitedBlurShader` pass: `DEPTH_PACKING` 0, kernel radius 4. */
function depthLimitedBlurPass(textures) {
  const pass = new ShaderPass({
    ...DepthLimitedBlurShader,
    defines: { ...DepthLimitedBlurShader.defines, DEPTH_PACKING: 0 },
  });
  pass.uniforms.tDepth.value = textures.depth;
  pass.uniforms.size.value.set(SIZE, SIZE);
  pass.uniforms.cameraNear.value = NEAR;
  pass.uniforms.cameraFar.value = FAR;
  return pass;
}

/** The native fourJS pass one row draws with. */
function nativePass(row, session, destination) {
  const s = row.settings;
  if (row.module === "BokehShader")
    return createBokehPass({
      source: session.native.color,
      camera: session.native.camera,
      target: destination,
      focusDistance: s.focus,
      aperture: s.aperture,
      maxBlur: s.maxblur,
      aspect: s.aspect,
      depthTexture: session.native.depth.colorTexture,
    });
  return createDepthLimitedBlurPass({
    source: session.native.color,
    camera: session.native.camera,
    target: destination,
    depthCutoff: s.cutoff,
    weights: s.weights,
    offsets: s.offsets,
    depthTexture: session.native.depth.colorTexture,
  });
}

/** Writes one row's settings into the r187 pass's uniform objects. */
function applyUniforms(pass, row) {
  const s = row.settings;
  if (row.module === "BokehShader") {
    pass.uniforms.focus.value = s.focus;
    pass.uniforms.aperture.value = s.aperture;
    pass.uniforms.maxblur.value = s.maxblur;
    return;
  }
  // The r187 uniform arrays are KERNEL_RADIUS + 1 long; index 0 (the
  // centre, never sampled by the loop) must still be populated or the
  // array upload reads past the supplied entries. `sampleWeights` already
  // carries kernelRadius + 1 gaussian weights.
  pass.uniforms.sampleWeights.value = [...s.weights];
  pass.uniforms.sampleUvOffsets.value = [[0, 0], ...s.offsets].map(
    ([x, y]) => new THREE.Vector2(x, y),
  );
  pass.uniforms.depthCutoff.value = s.cutoff;
}

async function probe(gpu) {
  const session = await createAddonSceneInputs(gpu);
  const native = session.native.renderer;
  session.native.camera.updateProjectionMatrix();
  const destination = new RenderTarget({
    width: SIZE,
    height: SIZE,
    format: "rgba16float",
    depth: false,
  });
  const clearScene = new Scene();
  const clearView = createFullscreenViewport(new PerspectiveCamera());
  const reference = new THREE.WebGLRenderer({ premultipliedAlpha: false });
  const writeTarget = new THREE.WebGLRenderTarget(SIZE, SIZE, {
    type: THREE.HalfFloatType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: false,
  });
  const readTarget = new THREE.WebGLRenderTarget(SIZE, SIZE, {
    type: THREE.HalfFloatType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: false,
  });
  const textures = await referenceTextures(session.native);
  readTarget.texture.dispose();
  readTarget.texture = textures.colour;

  const passes = new Map(
    Object.entries({
      BokehShader: bokehPass(textures),
      DepthLimitedBlurShader: depthLimitedBlurPass(textures),
    }),
  );

  const rows = [];
  try {
    for (const row of DOF_ROWS) {
      native.render(
        clearScene,
        [{ ...clearView, clearColor: CLEAR }],
        undefined,
        destination,
      );
      reference.setRenderTarget(writeTarget);
      reference.setClearColor(
        new THREE.Color(CLEAR[0], CLEAR[1], CLEAR[2]),
        CLEAR[3],
      );
      reference.clear();
      reference.setRenderTarget(null);
      const pass = passes.get(row.module);
      applyUniforms(pass, row);
      native.renderEffect(nativePass(row, session, destination));
      pass.render(reference, writeTarget, readTarget, 0, false);
      const actual = Array.from(
        new Float32Array(await native.readPixels(destination)),
      );
      const words = new Uint16Array(SIZE * SIZE * 4);
      await reference.readRenderTargetPixelsAsync(
        writeTarget,
        0,
        0,
        SIZE,
        SIZE,
        words,
      );
      const drawn = Array.from(words, (word) =>
        THREE.DataUtils.fromHalfFloat(word),
      );
      const texels = [...DOF_TEXELS, DOF_BACKGROUND_TEXEL].map(
        ({ name, bx, by }) => {
          const offset = 4 * (by * SIZE + bx);
          return {
            name,
            bx,
            by,
            actual: actual.slice(offset, offset + 4),
            reference: drawn.slice(offset, offset + 4),
          };
        },
      );
      rows.push({
        id: row.id,
        module: row.module,
        uniform: row.uniform,
        values: row.values,
        settings: row.settings,
        texels,
      });
    }
  } finally {
    for (const pass of passes.values()) pass.dispose();
    textures.colour.dispose();
    textures.depth.dispose();
    readTarget.dispose();
    writeTarget.dispose();
    reference.dispose();
    destination.dispose();
    await session.dispose();
  }
  return rows;
}

window.addonSceneDofProbe = probe;
document.body.dataset.addonSceneDof = "ready";
