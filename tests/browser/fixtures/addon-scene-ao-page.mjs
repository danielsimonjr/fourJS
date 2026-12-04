import * as THREE from "three";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { GTAOShader } from "three/addons/shaders/GTAOShader.js";
import { SAOShader } from "three/addons/shaders/SAOShader.js";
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
import {
  ASPECT,
  CLEAR,
  FAR,
  FIELD_OF_VIEW,
  NEAR,
  SIZE,
} from "./addon-scene-inputs-expected.mjs";
import {
  AO_ROWS,
  AO_TEXELS,
  aoExpected,
  noiseBytes,
} from "./addon-scene-ao-expected.mjs";
/**
 * The #1409e-3 comparison page: r187 `GTAOShader` and `SAOShader` drawn per
 * uniform on the shared #1409e scene-input harness, against fourJS's native
 * passes (`createGroundTruthAmbientOcclusionPasses` in its raw horizon output
 * and `createScalableObscurancePasses` in its visibility output) and against
 * the renderer-free CPU oracle in `addon-scene-ao-expected.mjs`.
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

/** Reads a harness half-float reference target as decoded floats, bottom-up. */
async function readHalfTarget(session, target, gpu) {
  const raw = await session.reference.renderer.readRenderTargetPixelsAsync(
    target,
    0,
    0,
    SIZE,
    SIZE,
  );
  const aligned = bottomUp(raw, gpu);
  return Array.from(aligned, (word) => THREE.DataUtils.fromHalfFloat(word));
}

/**
 * Flips a top-down r187 WebGPU readback into the bottom-up order the oracle
 * indexes. Under the session's WebGL path the readback is already bottom-up.
 */
function bottomUp(raw, gpu) {
  if (!gpu) return raw;
  const flipped = new raw.constructor(raw.length);
  const rowWords = SIZE * 4;
  for (let by = 0; by < SIZE; by++)
    flipped.set(
      raw.subarray((SIZE - 1 - by) * rowWords, (SIZE - by) * rowWords),
      by * rowWords,
    );
  return flipped;
}

/** A half-float RGBA `DataTexture` holding one decoded harness image. */
function halfTexture(image, filter) {
  const texture = new THREE.DataTexture(
    Uint16Array.from(image, (value) => THREE.DataUtils.toHalfFloat(value)),
    SIZE,
    SIZE,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  texture.minFilter = filter;
  texture.magFilter = filter;
  texture.needsUpdate = true;
  return texture;
}

/** The magic-square `tNoise` the oracle file transcribes. */
function noiseTexture() {
  const { data, size } = noiseBytes();
  const texture = new THREE.DataTexture(
    data,
    size,
    size,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

const halfFloatTarget = () =>
  new THREE.WebGLRenderTarget(SIZE, SIZE, {
    type: THREE.HalfFloatType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: false,
  });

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
  const session = await createAddonSceneInputs(gpu);
  const reference = new THREE.WebGLRenderer({
    canvas: document.createElement("canvas"),
    antialias: false,
    premultipliedAlpha: false,
  });
  reference.setSize(SIZE, SIZE, false);
  reference.setClearColor(
    new THREE.Color(CLEAR[0], CLEAR[1], CLEAR[2]),
    CLEAR[3],
  );
  const refCamera = session.reference.camera;
  refCamera.updateMatrixWorld();
  // three's WebGPURenderer rewrites the camera's projectionMatrix in place to
  // the [0, 1] depth convention while rendering, so the session camera's
  // matrices are only the harness's own under the WebGL-backed session. The
  // GLSL add-on shaders expect the WebGL convention, so the passes get the
  // matrices of a fresh camera with the harness's fov/aspect/near/far —
  // bit-identical to what the harness camera was built with.
  const projectionCamera = new THREE.PerspectiveCamera(
    (FIELD_OF_VIEW * 180) / Math.PI,
    ASPECT,
    NEAR,
    FAR,
  );

  const depthImage = await readHalfTarget(
    session,
    session.reference.depth,
    gpu,
  );
  const normalImage = await readHalfTarget(
    session,
    session.reference.normal,
    gpu,
  );
  const referenceImages = {
    depth: depthImage.filter((_, i) => i % 4 === 0),
    normal: packed3(normalImage),
  };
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
  const refDepth = halfTexture(depthImage, THREE.NearestFilter);
  const refNormal = halfTexture(normalImage, THREE.LinearFilter);
  const refNoise = noiseTexture();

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

  const gtaoPass = new ShaderPass(GTAOShader);
  const saoPass = new ShaderPass(SAOShader);
  for (const pass of [gtaoPass, saoPass]) {
    pass.uniforms.tDepth.value = refDepth;
    pass.uniforms.tNormal.value = refNormal;
    pass.uniforms.cameraNear.value = NEAR;
    pass.uniforms.cameraFar.value = FAR;
  }
  gtaoPass.uniforms.tNoise.value = refNoise;
  gtaoPass.uniforms.resolution.value.set(SIZE, SIZE);
  gtaoPass.uniforms.cameraProjectionMatrix.value =
    projectionCamera.projectionMatrix;
  gtaoPass.uniforms.cameraProjectionMatrixInverse.value =
    projectionCamera.projectionMatrixInverse;
  gtaoPass.uniforms.cameraWorldMatrix.value = refCamera.matrixWorld;
  saoPass.uniforms.size.value.set(SIZE, SIZE);
  saoPass.uniforms.cameraProjectionMatrix.value =
    projectionCamera.projectionMatrix;
  saoPass.uniforms.cameraInverseProjectionMatrix.value =
    projectionCamera.projectionMatrixInverse;
  saoPass.uniforms.intensity.value = 0.1;
  saoPass.uniforms.bias.value = 0.5;
  saoPass.uniforms.minResolution.value = 0;

  const writeTarget = halfFloatTarget();
  const readTarget = halfFloatTarget();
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

      // The r187 side: the module's own uniforms over the same harness inputs.
      const pass = row.module === "GTAOShader" ? gtaoPass : saoPass;
      if (row.module === "GTAOShader") {
        pass.uniforms.radius.value = settings.radius;
        pass.uniforms.scale.value = settings.scale;
      } else {
        pass.uniforms.kernelRadius.value = settings.kernelRadius;
        pass.uniforms.scale.value = settings.scale;
        pass.uniforms.randomSeed.value = settings.randomSeed;
      }
      pass.render(reference, writeTarget, readTarget, 0, false);

      const actual = Array.from(
        new Float32Array(
          await session.native.renderer.readPixels(
            row.module === "GTAOShader" ? gtaoTarget : saoTarget,
          ),
        ),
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
      const expected = Array.from(words, (word) =>
        THREE.DataUtils.fromHalfFloat(word),
      );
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
          reference: depthImage.filter((_, index) => index % 4 === 0),
        },
        texels: AO_TEXELS.map(({ name, bx, by }) => {
          const offset = 4 * (by * SIZE + bx);
          const prediction = aoExpected(row, bx, by);
          return {
            name,
            bx,
            by,
            actual: actual.slice(offset, offset + 4),
            reference: expected.slice(offset, offset + 4),
            prediction: prediction ?? [],
            predictionNative: aoExpected(row, bx, by, nativeImages) ?? [],
            predictionReference: aoExpected(row, bx, by, referenceImages) ?? [],
          };
        }),
      });
    }
  } finally {
    gtaoPass.dispose();
    saoPass.dispose();
    writeTarget.dispose();
    readTarget.dispose();
    refDepth.dispose();
    refNormal.dispose();
    refNoise.dispose();
    scratchA.dispose();
    scratchB.dispose();
    gtaoTarget.dispose();
    saoTarget.dispose();
    reference.dispose();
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
