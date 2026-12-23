import { ShaderGraphBuilder } from "@fourjs/materials";
import { RenderTarget, createScreenSpaceReflectionPass } from "@fourjs/render";
import { registerEffectPipeline } from "@fourjs/render-webgl";
import { PerspectiveCamera } from "@fourjs/scene";
import { createAddonSceneInputs } from "./addon-scene-inputs-page.mjs";
import { FAR, NEAR, SIZE } from "./addon-scene-inputs-expected.mjs";
import {
  FXAA_ROWS,
  FXAA_TEXELS,
  SSR_MAX_STEP,
  SSR_OPACITY,
  SSR_ROWS,
  SSR_TEXELS,
  ssrShaderExpected,
} from "./addon-scene-trace-expected.mjs";
import {
  REFLECTIVE_EYE,
  REFLECTIVE_TARGET,
  reflectiveCameraPose,
} from "./addon-scene-trace-reflective-expected.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/addon-scene-trace-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/**
 * The #1409e-5 trace comparison over the shared #1409e scene-input harness:
 * r187 `SSRShader` and `FXAAShader` drawn over the harness's `tColor` /
 * `tDepth` / `tNormal`, against the native fourJS passes
 * (`createScreenSpaceReflectionPass({ kernel: "r187" })` and
 * `{kind: "fxaa", variant: "r187"}`) and
 * the renderer-free CPU ports in `addon-scene-trace-expected.mjs`.
 *
 * ## Recorded r187 values
 *
 * No r187 code runs here. `recorded/addon-scene-trace-page.json` holds what three 0.187.0
 * drew with the setup described below.
 *
 * ## Inputs
 *
 * `createAddonSceneInputs` renders the shared 32×32 box-and-sphere scene and
 * leaves the live `tColor` (RGBA8), `tDepth` (window depth in the red
 * channel of a half-float target — **not** RGBA-packed depth, and r187
 * `SSRShader` needs no packing define: its `getDepth` reads `texture2D(
 * tDepth, uv ).x` under the default `PERSPECTIVE_CAMERA` define) and
 * `tNormal` (packed view-space normals) targets in place. Both engines'
 * passes consume the *same* images: fourJS samples its own live targets, and
 * r187 samples `DataTexture` copies built from the fourJS readback, whose
 * gate texels the #1409e-0 check proved equal to r187's own scene renders
 * and to the CPU oracle — so the only difference under test is the shader.
 * The SSR matrices come from a fresh camera with the harness
 * fov/aspect/near/far (three's WebGPURenderer rewrites its camera's
 * projection in place; the fresh camera's matrices are bit-identical to what
 * the harness camera was built with).
 *
 * ## SSR wiring
 *
 * r187's `SSRShader` runs through a `ShaderPass` in a dedicated
 * `WebGLRenderer` with `defines.MAX_STEP = SSR_MAX_STEP` (the module default
 * 0 never marches; r187's own `SSRPass` sets the resolution diagonal —
 * the harness applies the same rule at 32), `defines.SELECTIVE = true` over
 * a 1×1 **white** `tMetalness` (so the module's metalness read executes and
 * excludes nothing), and `DISTANCE_ATTENUATION`/`FRESNEL` off so `op` is the
 * raw `opacity` the fourJS strength mirrors; `PERSPECTIVE_CAMERA` stays the
 * module default and `INFINITE_THICK` stays off.
 *
 * The module assigns `gl_FragColor` **only where the ray hits** and leaves
 * the output unassigned elsewhere — undefined GLSL, transparent black on the
 * pinned SwiftShader runner (measured). Parity readback compares the
 * **unblurred scratch buffer**, which is r187 `SSRPass` `OUTPUT.SSR`,
 * not `OUTPUT.Default`. Default (`this.blur = true`) composites `blurRenderTarget2`
 * after two `SSRBlurShader` passes; blurring transparent miss texels bleeds
 * non-zero alpha and is a different image. The page still builds that blur
 * chain so wiring matches `SSRPass`, then composites the scratch over a
 * beauty prefill with `copyMaterial`'s blend (`transparent: true`,
 * `SrcAlpha`/`OneMinusSrcAlpha`) so a transparent-black miss leaves the
 * source texel — the same pixel fourJS's zero-strength inline mix produces.
 * A hit's `(reflectColor, op)` composites straight-alpha over it; with the
 * pinned `SSR_OPACITY` of 1 both engines' hit conventions coincide too
 * (`addon-scene-trace-expected.mjs` derives the shared predicted pixel).
 * fourJS's native pass runs `createScreenSpaceReflectionPass` with
 * `kernel: "r187"` over the harness colour target, its sampleable depth
 * attachment and the harness normal target, with `distanceFalloff: false`
 * to match the defines.
 *
 * The harness scene's visible surfaces reflect into empty space under the
 * harness camera — the expected file's module header measures this over the
 * full texel set — so every SSR row lands on the miss path on both engines,
 * and the rows pin that path exactly (a page that bound the wrong depth or
 * normal texture lights the background up and fails; a runner whose
 * unassigned output were opaque instead of transparent would paint the
 * destination black and fail the same assertions).
 *
 * ## FXAA wiring
 *
 * r187's `FXAAShader` runs through a `ShaderPass` whose only uniforms are
 * `tDiffuse` (the harness colour) and `resolution` (the harness texel size,
 * `1/SIZE` per axis — the module's own convention). fourJS runs the
 * `{kind: "fxaa", variant: "r187"}` effect over the same source. That
 * variant is the catlikecoding `FXAAShader` kernel; `{kind: "fxaa"}` without
 * a variant remains the quality filter and is not this row.
 *
 * ## Readback conventions
 *
 * The dedicated r187 renderer is a WebGL renderer, so its
 * `readRenderTargetPixelsAsync` returns raw half-float words decoded with
 * `DataUtils.fromHalfFloat`, bottom-up like fourJS `readPixels` (§7a) on
 * both backends — no flip anywhere in this page, unlike the harness pages
 * that read the session's own r187 targets back.
 */

async function probe(gpu) {
  // The `{kind: "fxaa"}` fixed effect compiles lazily under WebGL only after
  // this registration; the harness session's graph effects need the node
  // pipeline instead, which `createAddonSceneInputs` registers itself.
  registerEffectPipeline();
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  const session = await createAddonSceneInputs(gpu);
  const native = session.native.renderer;
  session.native.camera.updateProjectionMatrix();
  const colourBytes = new Uint8Array(
    await native.readPixels(session.native.color),
  );
  const depthWords = new Float32Array(
    await native.readPixels(session.native.depth),
  );
  const normalWords = new Float32Array(
    await native.readPixels(session.native.normal),
  );
  // The depth the fourJS SSR pass actually samples: the colour render's own
  // 24-bit fixed-point attachment, read back at full 24-bit precision through
  // an RGBA8 packing (the `readPackedDepth` technique, inlined because that
  // helper is not on `@fourjs/render`'s published surface). The half-float
  // export beside it is the coarser copy r187 samples.
  const stagingBuilder = new ShaderGraphBuilder("screen");
  const word = stagingBuilder.unary(
    "round",
    stagingBuilder.sampler("sourceDepth").swizzle("x").multiply(16777215),
  );
  stagingBuilder.output.color = stagingBuilder
    .vec4(
      word.divide(65536).floor(),
      word.divide(256).floor().mod(256),
      word.mod(256),
      255,
    )
    .divide(255);
  const staging = new RenderTarget({
    width: SIZE,
    height: SIZE,
    format: "rgba8",
    depth: false,
  });
  native.renderEffect({
    kind: "effect",
    source: session.native.color.colorTexture,
    target: staging,
    effect: { kind: "graph", graph: stagingBuilder.graph(), sourceDepth: true },
  });
  const packedDepth = new Uint8Array(await native.readPixels(staging));
  staging.dispose();
  const depth24 = Array.from(
    { length: SIZE * SIZE },
    (_, i) =>
      (packedDepth[4 * i] * 65536 +
        packedDepth[4 * i + 1] * 256 +
        packedDepth[4 * i + 2]) /
      16777215,
  );

  const ssrDestination = new RenderTarget({
    width: SIZE,
    height: SIZE,
    format: "rgba16float",
    depth: false,
  });
  const fxaaDestination = new RenderTarget({
    width: SIZE,
    height: SIZE,
    format: "rgba16float",
    depth: false,
  });

  const runSsrRow = async (
    row,
    colourBytes,
    depthWords,
    normalWords,
    depth24,
  ) => {
    native.renderEffect(
      createScreenSpaceReflectionPass({
        source: session.native.color,
        camera: session.native.camera,
        target: ssrDestination,
        normals: session.native.normal.colorTexture,
        kernel: "r187",
        maxDistance: row.settings.maxDistance,
        thickness: row.settings.thickness,
        opacity: SSR_OPACITY,
        distanceFalloff: false,
        maxStep: SSR_MAX_STEP,
      }),
    );
    const drawn = r187(row.id);
    const actual = Array.from(
      new Float32Array(await native.readPixels(ssrDestination)),
    );
    const sourceRgba = Array.from(colourBytes, (byte) => byte / 255);
    const scheduled = (row.texels ?? SSR_TEXELS).map(({ name, bx, by }) => {
      const offset = 4 * (by * SIZE + bx);
      return {
        name,
        bx,
        by,
        actual: actual.slice(offset, offset + 4),
        reference: drawn.slice(offset, offset + 4),
      };
    });
    const hits = [];
    if (row.scene === "reflective") {
      const images = {
        colour: sourceRgba,
        depth: Array.from(depthWords.filter((_, i) => i % 4 === 0)),
        normal: Array.from(normalWords),
      };
      const config = {
        maxDistance: row.settings.maxDistance,
        thickness: row.settings.thickness,
        opacity: SSR_OPACITY,
        maxStep: SSR_MAX_STEP,
        near: NEAR,
        far: FAR,
      };
      for (let by = 0; by < SIZE; by++)
        for (let bx = 0; bx < SIZE; bx++) {
          if (!ssrShaderExpected(images, config, bx, by).written) continue;
          const offset = 4 * (by * SIZE + bx);
          hits.push({
            name: `hit-${String(bx)}-${String(by)}`,
            bx,
            by,
            actual: actual.slice(offset, offset + 4),
            reference: drawn.slice(offset, offset + 4),
          });
        }
    }
    const texels = hits.length > 0 ? hits.slice(0, 8) : scheduled;
    return {
      id: row.id,
      module: row.module,
      uniform: row.uniform,
      values: row.values,
      settings: row.settings,
      scene: row.scene ?? "harness",
      texels,
    };
  };

  const rows = [];
  const fxaaResults = [];
  let reflectiveColourImage = null;
  let reflectiveDepth24 = null;
  let reflectiveDepthImage = null;
  let reflectiveNormalImage = null;
  try {
    for (const row of FXAA_ROWS) {
      native.renderEffect({
        kind: "effect",
        source: session.native.color.colorTexture,
        target: fxaaDestination,
        effect: { kind: "fxaa", variant: "r187" },
      });
      const drawn = r187(row.id);
      const actual = Array.from(
        new Float32Array(await native.readPixels(fxaaDestination)),
      );
      fxaaResults.push({
        id: row.id,
        module: row.module,
        uniform: row.uniform,
        values: row.values,
        settings: row.settings,
        texels: FXAA_TEXELS.map(({ name, bx, by }) => {
          const offset = 4 * (by * SIZE + bx);
          return {
            name,
            bx,
            by,
            actual: actual.slice(offset, offset + 4),
            reference: drawn.slice(offset, offset + 4),
          };
        }),
      });
    }
    for (const row of SSR_ROWS) {
      if (row.scene === "reflective") {
        const pose = reflectiveCameraPose(REFLECTIVE_EYE, REFLECTIVE_TARGET);
        const captured = await session.rerenderAtLookAt(
          pose.position,
          REFLECTIVE_TARGET,
          pose.quaternion,
        );
        reflectiveColourImage = Array.from(
          captured.colourBytes,
          (b) => b / 255,
        );
        reflectiveDepth24 = captured.depth24;
        reflectiveDepthImage = Array.from(
          captured.depthWords.filter((_, i) => i % 4 === 0),
        );
        reflectiveNormalImage = Array.from(captured.normalWords);
        rows.push(
          await runSsrRow(
            row,
            captured.colourBytes,
            captured.depthWords,
            captured.normalWords,
            captured.depth24,
          ),
        );
        continue;
      }
      rows.push(
        await runSsrRow(row, colourBytes, depthWords, normalWords, depth24),
      );
    }
    rows.push(...fxaaResults);
  } finally {
    ssrDestination.dispose();
    fxaaDestination.dispose();
    // The harness textures outlive every pass above; dispose the session last.
    await session.dispose();
  }
  return {
    gpu,
    rows,
    /** The shared harness colour image, RGBA bytes over 255, bottom-up. */
    colourImage: Array.from(colourBytes, (byte) => byte / 255),
    /** The shared half-float depth copy's red channel, bottom-up. */
    depthImage: Array.from(depthWords.filter((_, i) => i % 4 === 0)),
    /** The 24-bit depth attachment the fourJS SSR pass samples, bottom-up. */
    depth24Image: depth24,
    /** The shared packed-normal image as fourJS readPixels decoded it, bottom-up. */
    normalImage: Array.from(normalWords),
    reflectiveColourImage,
    reflectiveDepth24Image: reflectiveDepth24,
    reflectiveDepthImage,
    reflectiveNormalImage,
  };
}

window.addonSceneTraceProbe = probe;
document.body.dataset.addonSceneTrace = "ready";
