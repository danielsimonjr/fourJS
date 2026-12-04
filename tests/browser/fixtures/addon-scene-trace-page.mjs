import * as THREE from "three";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { FXAAShader } from "three/addons/shaders/FXAAShader.js";
import { SSRBlurShader, SSRShader } from "three/addons/shaders/SSRShader.js";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { RenderTarget, createScreenSpaceReflectionPass } from "@fourjs/render";
import { registerEffectPipeline } from "@fourjs/render-webgl";
import { PerspectiveCamera } from "@fourjs/scene";
import { createAddonSceneInputs } from "./addon-scene-inputs-page.mjs";
import {
  FAR,
  NEAR,
  SIZE,
  TARGET,
  cameraPose,
} from "./addon-scene-inputs-expected.mjs";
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

/**
 * The #1409e-5 trace comparison over the shared #1409e scene-input harness:
 * r187 `SSRShader` and `FXAAShader` drawn over the harness's `tColor` /
 * `tDepth` / `tNormal`, against the native fourJS passes
 * (`createScreenSpaceReflectionPass({ kernel: "r187" })` and
 * `{kind: "fxaa", variant: "r187"}`) and
 * the renderer-free CPU ports in `addon-scene-trace-expected.mjs`.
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
 * **unblurred scratch buffer**, which is r187 `SSRPass` `OUTPUT.SSR`, not
 * `OUTPUT.Default`. Default (`this.blur = true`) composites `blurRenderTarget2`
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

/** The harness textures as r187 `DataTexture`s for the add-on passes. */
function referenceTextures(colourBytes, depthWords, normalWords) {
  const colour = new THREE.DataTexture(colourBytes, SIZE, SIZE);
  colour.minFilter = THREE.LinearFilter;
  colour.magFilter = THREE.LinearFilter;
  colour.needsUpdate = true;
  // `readPixels` returns RGBA-interleaved words; the depth lives in the red
  // channel, and the RedFormat DataTexture wants one component per texel.
  // Nearest filtering keeps the float texture filterable without the
  // float-linear extension and matches fourJS's unfilterable attachment.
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
  depth.minFilter = THREE.NearestFilter;
  depth.magFilter = THREE.NearestFilter;
  depth.needsUpdate = true;
  const normal = new THREE.DataTexture(
    Uint16Array.from(normalWords, (word) => THREE.DataUtils.toHalfFloat(word)),
    SIZE,
    SIZE,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  normal.minFilter = THREE.LinearFilter;
  normal.magFilter = THREE.LinearFilter;
  normal.needsUpdate = true;
  // The packet's constant metalness: 1×1 white, so SELECTIVE excludes nothing.
  const metalness = new THREE.DataTexture(
    Uint8Array.of(255, 255, 255, 255),
    1,
    1,
  );
  metalness.needsUpdate = true;
  return { colour, depth, normal, metalness };
}

/** The r187 `SSRShader` pass with this packet's defines and harness inputs. */
function ssrPass(textures, projectionCamera) {
  const pass = new ShaderPass({
    ...SSRShader,
    defines: {
      ...SSRShader.defines,
      MAX_STEP: SSR_MAX_STEP,
      DISTANCE_ATTENUATION: false,
      FRESNEL: false,
      SELECTIVE: true,
    },
  });
  pass.uniforms.tNormal.value = textures.normal;
  pass.uniforms.tMetalness.value = textures.metalness;
  pass.uniforms.tDepth.value = textures.depth;
  pass.uniforms.cameraNear.value = NEAR;
  pass.uniforms.cameraFar.value = FAR;
  pass.uniforms.resolution.value.set(SIZE, SIZE);
  pass.uniforms.cameraProjectionMatrix.value =
    projectionCamera.projectionMatrix;
  pass.uniforms.cameraInverseProjectionMatrix.value =
    projectionCamera.projectionMatrixInverse;
  pass.uniforms.opacity.value = SSR_OPACITY;
  return pass;
}

/** The r187 `FXAAShader` pass: harness colour and texel-size resolution. */
function fxaaPass() {
  const pass = new ShaderPass(FXAAShader);
  pass.uniforms.resolution.value.set(1 / SIZE, 1 / SIZE);
  return pass;
}

/** A straight copy of the colour image, drawn as the SSR destination's prefill. */
function prefillQuad(colourTexture) {
  const material = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: colourTexture } },
    vertexShader: `varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`,
    fragmentShader: `uniform sampler2D tDiffuse;
varying vec2 vUv;
void main() {
  gl_FragColor = texture2D( tDiffuse, vUv );
}`,
  });
  return new FullScreenQuad(material);
}

/**
 * Straight-alpha copy of the unblurred SSR scratch (`OUTPUT.SSR`) over the
 * beauty prefill. `OUTPUT.Default` would sample `blurRenderTarget2` instead;
 * this packet does not claim Default parity.
 */
function compositeQuad() {
  const material = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: `varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`,
    fragmentShader: `uniform sampler2D tDiffuse;
varying vec2 vUv;
void main() {
  gl_FragColor = texture2D( tDiffuse, vUv );
}`,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendEquation: THREE.AddEquation,
    blendSrcAlpha: THREE.SrcAlphaFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    blendEquationAlpha: THREE.AddEquation,
  });
  return new FullScreenQuad(material);
}

async function probe(gpu) {
  // The `{kind: "fxaa"}` fixed effect compiles lazily under WebGL only after
  // this registration; the harness session's graph effects need the node
  // pipeline instead, which `createAddonSceneInputs` registers itself.
  registerEffectPipeline();
  const session = await createAddonSceneInputs(gpu);
  const native = session.native.renderer;
  session.native.camera.updateProjectionMatrix();
  // three's WebGPURenderer rewrites the camera's projectionMatrix in place to
  // the [0, 1] depth convention while rendering, so the session camera's
  // The dedicated r187 scene camera (WebGL depth convention), kept in sync
  // with the harness and reflective poses by `createAddonSceneInputs`.
  const projectionCamera = session.reference.camera;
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

  const textures = referenceTextures(colourBytes, depthWords, normalWords);
  const reference = new THREE.WebGLRenderer({
    antialias: false,
    premultipliedAlpha: false,
  });
  reference.setSize(SIZE, SIZE, false);
  // The SSR destination is prefilled with the module's own tDiffuse and the
  // module's scratch output is composited over it with SSRPass's own blend —
  // see the module header for the convention.
  reference.autoClear = false;
  const halfFloatTarget = () =>
    new THREE.WebGLRenderTarget(SIZE, SIZE, {
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
    });
  const writeTarget = halfFloatTarget();
  const scratchTarget = halfFloatTarget();
  const readTarget = halfFloatTarget();
  readTarget.texture.dispose();
  readTarget.texture = textures.colour;
  const ssr = ssrPass(textures, projectionCamera);
  const fxaa = fxaaPass();
  const prefill = prefillQuad(textures.colour);
  const composite = compositeQuad();
  const blurRenderTarget = halfFloatTarget();
  const blurRenderTarget2 = halfFloatTarget();
  const blurPass1 = new ShaderPass({
    ...SSRBlurShader,
    uniforms: {
      ...SSRBlurShader.uniforms,
      resolution: { value: new THREE.Vector2(SIZE, SIZE) },
    },
  });
  blurPass1.uniforms.tDiffuse.value = scratchTarget.texture;
  const blurPass2 = new ShaderPass({
    ...SSRBlurShader,
    uniforms: {
      ...SSRBlurShader.uniforms,
      resolution: { value: new THREE.Vector2(SIZE, SIZE) },
    },
  });
  blurPass2.uniforms.tDiffuse.value = blurRenderTarget.texture;
  // Compared image is OUTPUT.SSR (unblurred scratch). OUTPUT.Default would
  // bind blurRenderTarget2; that blurred composite is not compared.
  composite.material.uniforms.tDiffuse.value = scratchTarget.texture;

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
    texturePack,
    projCamera,
  ) => {
    ssr.uniforms.tDiffuse.value = texturePack.colour;
    ssr.uniforms.tDepth.value = texturePack.depth;
    ssr.uniforms.tNormal.value = texturePack.normal;
    ssr.uniforms.maxDistance.value = row.settings.maxDistance;
    ssr.uniforms.thickness.value = row.settings.thickness;
    ssr.uniforms.cameraProjectionMatrix.value.copy(projCamera.projectionMatrix);
    ssr.uniforms.cameraInverseProjectionMatrix.value.copy(
      projCamera.projectionMatrixInverse,
    );
    readTarget.texture = texturePack.colour;
    prefill.material.uniforms.tDiffuse.value = texturePack.colour;
    reference.setRenderTarget(writeTarget);
    prefill.render(reference);
    reference.setRenderTarget(scratchTarget);
    reference.setClearColor(new THREE.Color(0, 0, 0), 0);
    reference.clear();
    ssr.render(reference, scratchTarget, readTarget, 0, false);
    blurPass1.render(reference, blurRenderTarget, scratchTarget, 0, false);
    blurPass2.render(reference, blurRenderTarget2, blurRenderTarget, 0, false);
    reference.setRenderTarget(writeTarget);
    composite.render(reference);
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
  let reflectiveColourImage = null;
  let reflectiveDepth24 = null;
  let reflectiveDepthImage = null;
  let reflectiveNormalImage = null;
  try {
    let harnessTextures = referenceTextures(
      colourBytes,
      depthWords,
      normalWords,
    );
    ssr.uniforms.tDiffuse.value = harnessTextures.colour;
    ssr.uniforms.tDepth.value = harnessTextures.depth;
    ssr.uniforms.tNormal.value = harnessTextures.normal;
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
        harnessTextures = referenceTextures(
          captured.colourBytes,
          captured.depthWords,
          captured.normalWords,
        );
        ssr.uniforms.tDiffuse.value = harnessTextures.colour;
        ssr.uniforms.tDepth.value = harnessTextures.depth;
        ssr.uniforms.tNormal.value = harnessTextures.normal;
        rows.push(
          await runSsrRow(
            row,
            captured.colourBytes,
            captured.depthWords,
            captured.normalWords,
            captured.depth24,
            harnessTextures,
            projectionCamera,
          ),
        );
        continue;
      }
      rows.push(
        await runSsrRow(
          row,
          colourBytes,
          depthWords,
          normalWords,
          depth24,
          harnessTextures,
          projectionCamera,
        ),
      );
    }
    const harnessPose = cameraPose();
    await session.rerenderAtLookAt(
      harnessPose.position,
      TARGET,
      harnessPose.quaternion,
    );
    readTarget.texture = textures.colour;
    for (const row of FXAA_ROWS) {
      fxaa.uniforms.tDiffuse.value = textures.colour;
      fxaa.render(reference, writeTarget, readTarget, 0, false);
      native.renderEffect({
        kind: "effect",
        source: session.native.color.colorTexture,
        target: fxaaDestination,
        effect: { kind: "fxaa", variant: "r187" },
      });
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
      const actual = Array.from(
        new Float32Array(await native.readPixels(fxaaDestination)),
      );
      rows.push({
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
  } finally {
    ssr.dispose();
    fxaa.dispose();
    blurPass1.dispose();
    blurPass2.dispose();
    prefill.dispose();
    composite.dispose();
    writeTarget.dispose();
    scratchTarget.dispose();
    blurRenderTarget.dispose();
    blurRenderTarget2.dispose();
    readTarget.dispose();
    textures.colour.dispose();
    textures.depth.dispose();
    textures.normal.dispose();
    textures.metalness.dispose();
    ssrDestination.dispose();
    fxaaDestination.dispose();
    reference.dispose();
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
