import {
  RenderTarget,
  createGroundTruthAmbientOcclusionPasses,
  createScalableObscurancePasses,
} from "@fourjs/render";
import { ShaderGraphBuilder } from "@fourjs/materials";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
} from "@fourjs/scene";
import { createAddonSceneInputs } from "./addon-scene-inputs-page.mjs";
import { CLEAR, SIZE } from "./addon-scene-inputs-expected.mjs";
import { AO_ROWS, AO_TEXELS, aoExpected } from "./addon-scene-ao-expected.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/addon-scene-ao-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/**
 * The #1409e-3 comparison page: r187 `GTAOShader` and `SAOShader` drawn per
 * uniform on the shared #1409e scene-input harness, against fourJS's native
 * passes (`createGroundTruthAmbientOcclusionPasses` in its raw horizon output
 * and `createScalableObscurancePasses` in its visibility output) and against
 * the renderer-free CPU oracle in `addon-scene-ao-expected.mjs`.
 *
 * ## Recorded r187 values
 *
 * No r187 code runs here. `recorded/addon-scene-ao-page.json` holds what three 0.187.0
 * drew with the setup described below.
 *
 * ## Inputs
 *
 * Both engines sample the harness's own `tDepth` (window depth in the red
 * channel of a half-float target — neither module packs depth, and both
 * default `PERSPECTIVE_CAMERA: 1`, matching the harness camera) and `tNormal`
 * (packed view-space normals). The fourJS passes read the depth from the
 * harness colour render's sampleable depth attachment and the normals from
 * the harness normal target; the r187 passes run in a dedicated
 * `WebGLRenderer`, so the harness's r187 textures are read back once and
 * re-uploaded as `DataTexture`s with identical values — half-float round
 * trips are exact. The depth upload uses nearest filtering because fourJS's
 * depth attachment is unfilterable (per-texel reads), while the normals keep
 * the linear filtering both engines' colour targets use.
 *
 * Feeding fourJS the harness half-float copy through the optional
 * `depthTexture` (as #1409e-1 does for Bokeh) is a wiring choice the
 * production pass supports, but it does not tighten this comparison on both
 * backends: on Chromium SwiftShader the engine-against-engine GTAO worst
 * stays 0.0151 and the radius row pair stops moving. The GTAO graph is
 * written against the 24-bit attachment.
 *
 * `tNoise` is the fixed magic-square rotation the oracle file transcribes —
 * the bytes are constants, not a random source — uploaded to r187 while
 * fourJS recomputes the same rotation procedurally. The r187 passes never
 * read `tDiffuse` (`GTAOShader` has no diffuse input; `SAOShader` runs with
 * the default `DIFFUSE_TEXTURE: 0`), so the harness colour texture is not
 * uploaded.
 *
 * ## Readback conventions
 *
 * The dedicated r187 renderer is a WebGL renderer, so its
 * `readRenderTargetPixelsAsync` is bottom-up on both projects; fourJS
 * `readPixels` is bottom-up too (§7a). Only the *harness* readback needs the
 * WebGPU flip, and only under project `webgpu`, where the session's r187
 * renderer really runs WebGPU and returns top-down rows.
 */

/** Drops a decoded RGBA image to its packed RGB triples for the oracle. */
function packed3(image) {
  const out = new Array((image.length / 4) * 3);
  for (let i = 0, o = 0; i < image.length; i += 4, o += 3) {
    out[o] = image[i];
    out[o + 1] = image[i + 1];
    out[o + 2] = image[i + 2];
  }
  return out;
}

/**
 * Reads a target's sampleable depth attachment back at the full 24-bit
 * precision the attachment holds, through an RGBA8 integer packing of the
 * window depth (`round(depth * 16777215)` split into three bytes) — the
 * `readPackedDepth` technique, inlined here because that helper is not on
 * `@fourjs/render`'s published surface. This is the depth fourJS's AO passes
 * read; the half-float export beside it is a *coarser* copy (r187's side).
 */
async function readDepth24(renderer, source) {
  const builder = new ShaderGraphBuilder("screen");
  const word = builder.unary(
    "round",
    builder.sampler("sourceDepth").swizzle("x").multiply(16777215),
  );
  builder.output.color = builder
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
  try {
    renderer.renderEffect({
      kind: "effect",
      source: source.colorTexture,
      target: staging,
      effect: { kind: "graph", graph: builder.graph(), sourceDepth: true },
    });
    return new Uint8Array(await renderer.readPixels(staging));
  } finally {
    staging.dispose();
  }
}

async function probe(gpu) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  const session = await createAddonSceneInputs(gpu);
  const referenceImages = r187("harness images");
  // fourJS's own depth copy and normal target, read back for the input-exact
  // predictions. The GTAO/SAO passes themselves sample the colour render's
  // depth attachment, which the copy matches to one half-float write unit.
  const nativeDepth = new Float32Array(
    await session.native.renderer.readPixels(session.native.depth),
  );
  const nativeNormal = new Float32Array(
    await session.native.renderer.readPixels(session.native.normal),
  );
  const nativeImages = {
    depth: Array.from(nativeDepth.filter((_, i) => i % 4 === 0)),
    normal: packed3(nativeNormal),
  };
  // The depth the fourJS passes actually sample: the colour render's own
  // 24-bit fixed-point attachment, read back at full 24-bit precision. This is
  // deliberately *not* `nativeImages.depth` (the half-float export above): the
  // challenger's hash-free reconstruction is evaluated on the depth the shader
  // beneath it read, so a pass reading a different depth source cannot hide
  // inside an angle tolerance.
  const packedDepth = await readDepth24(
    session.native.renderer,
    session.native.color,
  );
  const nativeActualDepth = Array.from(
    { length: SIZE * SIZE },
    (_, i) =>
      (packedDepth[4 * i] * 65536 +
        packedDepth[4 * i + 1] * 256 +
        packedDepth[4 * i + 2]) /
      16777215,
  );

  const options = {
    width: SIZE,
    height: SIZE,
    format: "rgba16float",
    depth: false,
  };
  const scratchA = new RenderTarget(options);
  const scratchB = new RenderTarget(options);
  const gtaoTarget = new RenderTarget(options);
  const saoTarget = new RenderTarget(options);
  // An empty scene whose only job is clearing a fourJS target to the clear
  // colour before each row, the way addon-rest-b-page.mjs does.
  const clearScene = new Scene();
  const clearView = createFullscreenViewport(new OrthographicCamera());

  const rows = [];

  try {
    for (const row of AO_ROWS) {
      const settings = row.settings;
      // Clear the fourJS destination to the scene clear colour so "off the
      // clear colour" is an assertion about a drawn frame.
      session.native.renderer.render(
        clearScene,
        [{ ...clearView, clearColor: CLEAR }],
        undefined,
        row.module === "GTAOShader" ? gtaoTarget : saoTarget,
      );
      if (row.module === "GTAOShader") {
        for (const pass of createGroundTruthAmbientOcclusionPasses({
          source: session.native.color,
          camera: session.native.camera,
          scratch: [scratchA, scratchB],
          target: gtaoTarget,
          normals: session.native.normal.colorTexture,
          output: "raw",
          radius: settings.radius,
          scale: settings.scale,
          denoiseRadius: 0,
        }))
          session.native.renderer.renderEffect(pass);
      } else {
        for (const pass of createScalableObscurancePasses({
          source: session.native.color,
          camera: session.native.camera,
          target: saoTarget,
          normals: session.native.normal.colorTexture,
          output: "visibility",
          kernelRadius: settings.kernelRadius,
          scale: settings.scale,
          randomSeed: settings.randomSeed,
          intensity: 0.1,
          bias: 0.5,
          minResolution: 0,
          blurRadius: 0,
        }))
          session.native.renderer.renderEffect(pass);
      }

      const actual = Array.from(
        new Float32Array(
          await session.native.renderer.readPixels(
            row.module === "GTAOShader" ? gtaoTarget : saoTarget,
          ),
        ),
      );
      // The r187 side: the module's own uniforms over the same harness inputs.
      const expected = r187(row.id);
      rows.push({
        id: row.id,
        module: row.module,
        uniform: row.uniform,
        values: row.values,
        settings,
        // The depth image each side's own shader read, red channel only.
        // fourJS's SAO pass samples `sourceDepth` on the colour render — a
        // 24-bit fixed-point attachment, finer than the half-float copy this
        // harness exports — and r187 samples the half-float copy uploaded as
        // `tDepth`. The hash-free reconstruction is evaluated on exactly
        // these images.
        depthImages: {
          actual: nativeActualDepth,
          reference: referenceImages.depth,
        },
        texels: AO_TEXELS.map(({ name, bx, by }, index) => {
          const offset = 4 * (by * SIZE + bx);
          const prediction = aoExpected(row, bx, by);
          return {
            name,
            bx,
            by,
            actual: actual.slice(offset, offset + 4),
            reference: expected[index],
            prediction: prediction ?? [],
            predictionNative: aoExpected(row, bx, by, nativeImages) ?? [],
            predictionReference: aoExpected(row, bx, by, referenceImages) ?? [],
          };
        }),
      });
    }
  } finally {
    scratchA.dispose();
    scratchB.dispose();
    gtaoTarget.dispose();
    saoTarget.dispose();
    // The harness textures outlive every pass above; dispose the session last.
    await session.dispose();
  }
  return {
    rows,
    nativeDepthImage: nativeImages.depth,
    referenceDepthImage: referenceImages.depth,
    /** 24-bit depth on fourJS's own sampled attachment, red-channel order, bottom-up. */
    nativeSampledDepthImage: nativeActualDepth,
  };
}

window.addonSceneAoProbe = probe;
document.body.dataset.addonSceneAo = "ready";
