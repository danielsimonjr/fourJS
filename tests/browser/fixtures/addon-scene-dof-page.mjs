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
import { CLEAR, SIZE } from "./addon-scene-inputs-expected.mjs";
import {
  DOF_BACKGROUND_TEXEL,
  DOF_ROWS,
  DOF_TEXELS,
} from "./addon-scene-dof-expected.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/addon-scene-dof-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/**
 * The #1409e-1 depth-of-field comparison over the shared #1409e scene-input
 * harness: r187 `BokehShader` and `DepthLimitedBlurShader` drawn per uniform
 * over the harness's `tColor` / `tDepth`, against the native fourJS passes
 * (`createBokehPass`, `createDepthLimitedBlurPass`) and the renderer-free CPU
 * oracle in `addon-scene-dof-expected.mjs`.
 *
 * ## Recorded r187 values
 *
 * No r187 code runs here. `recorded/addon-scene-dof-page.json` holds what three 0.187.0
 * drew with the setup described below.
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

async function probe(gpu) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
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

  const rows = [];
  try {
    for (const row of DOF_ROWS) {
      native.render(
        clearScene,
        [{ ...clearView, clearColor: CLEAR }],
        undefined,
        destination,
      );
      native.renderEffect(nativePass(row, session, destination));
      const actual = Array.from(
        new Float32Array(await native.readPixels(destination)),
      );
      const sampled = [...DOF_TEXELS, DOF_BACKGROUND_TEXEL];
      const expected = r187(row.id);
      const texels = sampled.map(({ name, bx, by }, index) => {
        const offset = 4 * (by * SIZE + bx);
        return {
          name,
          bx,
          by,
          actual: actual.slice(offset, offset + 4),
          reference: expected[index],
        };
      });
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
    destination.dispose();
    await session.dispose();
  }
  return rows;
}

window.addonSceneDofProbe = probe;
document.body.dataset.addonSceneDof = "ready";
