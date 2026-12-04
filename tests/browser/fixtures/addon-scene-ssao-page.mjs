import * as THREE from "three";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { PoissonDenoiseShader } from "three/addons/shaders/PoissonDenoiseShader.js";
import { SSAOShader } from "three/addons/shaders/SSAOShader.js";
import {
  RenderTarget,
  Texture,
  createHemisphereAmbientOcclusionPass,
  createPoissonDenoisePass,
} from "@fourjs/render";
import { createFullscreenViewport, Scene } from "@fourjs/scene";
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
  POISSON_NOISE_BYTES,
  POISSON_SAMPLE_VECTORS,
  ROWS,
  SSAO_KERNEL,
  SSAO_NOISE_BYTES,
  TEXELS,
} from "./addon-scene-ssao-expected.mjs";

/**
 * The #1409e-4 comparison page: r187 `SSAOShader` and `PoissonDenoiseShader`
 * drawn per uniform on the shared #1409e scene-input harness, against fourJS's
 * native passes (the new `createHemisphereAmbientOcclusionPass` and the
 * existing `createPoissonDenoisePass`) and against the renderer-free CPU oracle
 * in `addon-scene-ssao-expected.mjs`.
 *
 * ## Inputs
 *
 * `createAddonSceneInputs` renders the shared 32×32 box-and-sphere scene and
 * leaves the live `tColor` (RGBA8), `tDepth` (window depth in the red channel
 * of a half-float target — **not** RGBA-packed depth) and `tNormal` (packed
 * view-space normals) targets in place. Both engines' rows consume the same
 * three textures: fourJS samples the harness targets in-engine, and r187
 * samples `DataTexture` copies built from that engine's own readback, whose
 * gate texels the #1409e-0 check proved equal to the CPU oracle.
 *
 * Neither module needs a `DEPTH_PACKING` define: `SSAOShader.getDepth` is
 * `texture2D( tDepth, screenPosition ).x` and `PoissonDenoiseShader.getDepth`
 * is `textureLod( tDepth, uv.xy, 0.0 ).r`. `SSAOShader` runs on its default
 * `PERSPECTIVE_CAMERA: 1`, the branch that decodes window depth with
 * `perspectiveDepthToViewZ`. `PoissonDenoiseShader` keeps its default
 * `SAMPLES: 16`, `NORMAL_VECTOR_TYPE: 1`, `normalPhi: 5` and `radius: 4`;
 * `index` is pinned to 0 so the tile's red channel is the rotation source.
 *
 * ## Matrices
 *
 * The GLSL add-ons are WebGL programs, so they want the `[-1, 1]` clip range
 * the pinned `PerspectiveCamera` builds. A `WebGPURenderer` rewrites a
 * camera's `projectionMatrix` in place to the `[0, 1]` convention while it
 * renders, so the r187 rows get the matrices of a fresh camera built from the
 * harness's fov/aspect/near/far instead of reading the session camera's after
 * a WebGPU pass.
 *
 * ## Fixed inputs, not random ones
 *
 * `SSAOShader`'s `kernel` is the length-8 constant table the oracle file
 * exports, uploaded as a `Vector3` array; `tNoise` is the fixed 4×4 byte tile
 * that file also exports. `PoissonDenoiseShader`'s `SAMPLE_VECTORS` is the
 * oracle's generated-once disk, injected as the module's define so neither
 * side re-derives a transcendental, and its `tNoise` is a fixed 4×4 RGBA tile.
 * Nothing here draws a random number or reads a clock, so two runs of the page
 * compare identical numbers.
 *
 * ## Readback conventions
 *
 * The dedicated r187 renderer is a WebGL renderer, so its
 * `readRenderTargetPixelsAsync` is bottom-up on both projects, like fourJS
 * `readPixels` (§7a). Only the *harness* r187 readback needs the WebGPU flip,
 * and only under project `webgpu`.
 */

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

/** The r187 side's RGBA8 harness colour as a `DataTexture`. */
function colourTexture(bytes) {
  const texture = new THREE.DataTexture(
    Uint8Array.from(bytes),
    SIZE,
    SIZE,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** A repeating byte tile as an r187 `DataTexture` of `size`² RGBA texels. */
function byteTile(bytes, size) {
  const texture = new THREE.DataTexture(
    Uint8Array.from(bytes),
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

/** The byte view of decoded float values re-encoded as packed binary16. */
function halfBytes(values) {
  const words = Uint16Array.from(values, (value) =>
    THREE.DataUtils.toHalfFloat(value),
  );
  return new Uint8Array(words.buffer, words.byteOffset, words.byteLength);
}

/** Expands a red-channel byte tile into the RGBA layout `Texture` requires. */
function redTileBytes(bytes) {
  const out = new Uint8Array(bytes.length * 4);
  for (let i = 0; i < bytes.length; i++) {
    out[i * 4] = bytes[i];
    out[i * 4 + 1] = bytes[i];
    out[i * 4 + 2] = bytes[i];
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** The r187 side of a red-channel byte tile, matching `redTileBytes`. */
function redTileTexture(bytes) {
  return byteTile(redTileBytes(bytes), 4);
}

/** Drops a decoded RGBA image to its RGB triples for the oracle. */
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
 * The module's `SAMPLE_VECTORS` define source, generated by the oracle's own
 * table so the shader compiles the disk the oracle evaluates. Formatting
 * matches the r187 generator: a `vec3[SAMPLES](…)` initializer.
 */
function sampleVectorDefine() {
  const entries = POISSON_SAMPLE_VECTORS.map(
    ([x, y, z]) => `vec3(${String(x)}, ${String(y)}, ${String(z)})`,
  );
  return `vec3[SAMPLES](${entries.join(",")})`;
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
  // three's WebGPURenderer rewrites the camera's projectionMatrix in place to
  // the [0, 1] depth convention while rendering, so the session camera's
  // matrices are only the harness's own under the WebGL-backed session. The
  // GLSL add-ons expect the WebGL convention, so the passes get the matrices
  // of a fresh camera with the harness's fov/aspect/near/far.
  const projectionCamera = new THREE.PerspectiveCamera(
    (FIELD_OF_VIEW * 180) / Math.PI,
    ASPECT,
    NEAR,
    FAR,
  );
  projectionCamera.updateProjectionMatrix();

  const referenceColourBytes = new Uint8Array(
    await session.reference.renderer.readRenderTargetPixelsAsync(
      session.reference.color,
      0,
      0,
      SIZE,
      SIZE,
    ),
  );
  // Both colour images are RGBA8 and bottom-up (the r187 flip is applied
  // below for the WebGPU session only).
  const referenceColourAligned = bottomUpBytes(referenceColourBytes, gpu);

  // Both engines consume the *same* three images, as #1409e-1 does: fourJS's
  // own readbacks are uploaded to fourJS and handed to r187 as `DataTexture`
  // copies. Sampling each engine's own depth attachment would measure the
  // harness rather than the shader (fourJS's 24-bit staircase versus r187's
  // half-float copy), so both sides upload one shared depth image.
  const nativeDepth = new Float32Array(
    await session.native.renderer.readPixels(session.native.depth),
  );
  const nativeNormal = new Float32Array(
    await session.native.renderer.readPixels(session.native.normal),
  );
  const nativeColour = new Uint8Array(
    await session.native.renderer.readPixels(session.native.color),
  );
  const sharedDepth = Array.from(nativeDepth);
  const sharedNormal = Array.from(nativeNormal);
  const images = {
    depth: sharedDepth.filter((_, index) => index % 4 === 0),
    normal: packed3(sharedNormal),
    colour: Array.from(packed3(nativeColour), (byte) => byte / 255),
  };

  const refDepth = halfTexture(sharedDepth, THREE.NearestFilter);
  const refNormal = halfTexture(sharedNormal, THREE.LinearFilter);
  const refColour = colourTexture(referenceColourAligned);
  const refSsaoNoise = redTileTexture(SSAO_NOISE_BYTES);
  const refPoissonNoise = byteTile(POISSON_NOISE_BYTES, 4);

  // fourJS's own copies of the same three images: an `rgba16float` depth and
  // normal pair and an RGBA8 colour, all linear data maps.
  // Half-float copies, not `rgba32float`: a 32-bit float texture is
  // unfilterable in WebGL 2, so a linear sample of one silently falls back to
  // nearest and the normals stop matching r187's filterable half-float upload.
  // The readbacks above are decoded half-float values already, so re-encoding
  // them is exact and both engines hold the same bits.
  const nativeDepthTexture = new Texture({
    width: SIZE,
    height: SIZE,
    data: halfBytes(sharedDepth),
    format: "rgba16float",
    filter: "nearest",
    colorSpace: "linear",
  });
  const nativeNormalTexture = new Texture({
    width: SIZE,
    height: SIZE,
    data: halfBytes(sharedNormal),
    format: "rgba16float",
    filter: "linear",
    colorSpace: "linear",
  });
  const nativeColourTexture = new Texture({
    width: SIZE,
    height: SIZE,
    data: Uint8Array.from(nativeColour),
    colorSpace: "linear",
  });
  const nativeSsaoNoise = new Texture({
    width: 4,
    height: 4,
    data: redTileBytes(SSAO_NOISE_BYTES),
    colorSpace: "linear",
    filter: "nearest",
    wrap: "repeat",
  });
  const nativePoissonNoise = new Texture({
    width: 4,
    height: 4,
    data: Uint8Array.from(POISSON_NOISE_BYTES),
    colorSpace: "linear",
    filter: "nearest",
    wrap: "repeat",
  });

  const options = {
    width: SIZE,
    height: SIZE,
    format: "rgba16float",
    depth: false,
  };
  const ssaoTarget = new RenderTarget(options);
  const poissonTarget = new RenderTarget(options);
  // An empty scene whose only job is clearing a fourJS target to the clear
  // colour before each row, the way addon-rest-b-page.mjs does.
  const clearScene = new Scene();
  const clearView = createFullscreenViewport(session.native.camera);

  const ssaoPass = new ShaderPass(SSAOShader, "tColor");
  ssaoPass.material.defines.KERNEL_SIZE = SSAO_KERNEL.length;
  ssaoPass.uniforms.tDepth.value = refDepth;
  ssaoPass.uniforms.tNormal.value = refNormal;
  ssaoPass.uniforms.tNoise.value = refSsaoNoise;
  ssaoPass.uniforms.kernel.value = SSAO_KERNEL.map(
    ([x, y, z]) => new THREE.Vector3(x, y, z),
  );
  ssaoPass.uniforms.cameraNear.value = NEAR;
  ssaoPass.uniforms.cameraFar.value = FAR;
  ssaoPass.uniforms.resolution.value.set(SIZE, SIZE);
  ssaoPass.uniforms.cameraProjectionMatrix.value =
    projectionCamera.projectionMatrix;
  ssaoPass.uniforms.cameraInverseProjectionMatrix.value =
    projectionCamera.projectionMatrixInverse;

  const poissonPass = new ShaderPass(
    {
      ...PoissonDenoiseShader,
      defines: {
        ...PoissonDenoiseShader.defines,
        SAMPLE_VECTORS: sampleVectorDefine(),
      },
    },
    "tColor",
  );
  poissonPass.uniforms.tDiffuse.value = refColour;
  poissonPass.uniforms.tDepth.value = refDepth;
  poissonPass.uniforms.tNormal.value = refNormal;
  poissonPass.uniforms.tNoise.value = refPoissonNoise;
  poissonPass.uniforms.resolution.value.set(SIZE, SIZE);
  poissonPass.uniforms.cameraProjectionMatrixInverse.value =
    projectionCamera.projectionMatrixInverse;
  poissonPass.uniforms.index.value = 0;
  poissonPass.uniforms.normalPhi.value = 5;
  poissonPass.uniforms.radius.value = 4;

  // `ShaderPass` swaps the bound colour for `readBuffer.texture` on each
  // `render`, so each pass reads the harness colour through its own target.
  const ssaoRead = new THREE.WebGLRenderTarget(SIZE, SIZE);
  ssaoRead.texture.dispose();
  ssaoRead.texture = refColour;
  const poissonRead = new THREE.WebGLRenderTarget(SIZE, SIZE);
  poissonRead.texture.dispose();
  poissonRead.texture = refColour;

  const writeTarget = halfFloatTarget();
  const rows = [];

  try {
    for (const row of ROWS) {
      // Clear the fourJS destination to the scene clear colour so "off the
      // clear colour" is an assertion about a drawn frame.
      session.native.renderer.render(
        clearScene,
        [{ ...clearView, clearColor: CLEAR }],
        undefined,
        row.module === "SSAOShader" ? ssaoTarget : poissonTarget,
      );
      const destination =
        row.module === "SSAOShader" ? ssaoTarget : poissonTarget;
      if (row.module === "SSAOShader") {
        session.native.renderer.renderEffect(
          createHemisphereAmbientOcclusionPass({
            source: session.native.color,
            camera: session.native.camera,
            target: destination,
            kernel: SSAO_KERNEL,
            normals: nativeNormalTexture,
            noise: nativeSsaoNoise,
            depthTexture: nativeDepthTexture,
            kernelRadius: row.settings.kernelRadius,
            minDistance: row.settings.minDistance,
            maxDistance: row.settings.maxDistance,
          }),
        );
        ssaoPass.uniforms.kernelRadius.value = row.settings.kernelRadius;
        ssaoPass.uniforms.minDistance.value = row.settings.minDistance;
        ssaoPass.uniforms.maxDistance.value = row.settings.maxDistance;
        ssaoPass.render(reference, writeTarget, ssaoRead, 0, false);
      } else {
        session.native.renderer.renderEffect(
          createPoissonDenoisePass({
            source: session.native.color,
            camera: session.native.camera,
            target: destination,
            normals: nativeNormalTexture,
            signal: nativeColourTexture,
            noise: nativePoissonNoise,
            noiseChannel: 0,
            depthTexture: nativeDepthTexture,
            lumaPhi: row.settings.lumaPhi,
            depthPhi: row.settings.depthPhi,
          }),
        );
        poissonPass.uniforms.lumaPhi.value = row.settings.lumaPhi;
        poissonPass.uniforms.depthPhi.value = row.settings.depthPhi;
        poissonPass.render(reference, writeTarget, poissonRead, 0, false);
      }

      const actual = Array.from(
        new Float32Array(await session.native.renderer.readPixels(destination)),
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
        settings: row.settings,
        ...(row.module === "SSAOShader"
          ? { frame: { actual, reference: expected } }
          : {}),
        texels: TEXELS.map(({ name, bx, by }) => {
          const offset = 4 * (by * SIZE + bx);
          return {
            name,
            bx,
            by,
            actual: actual.slice(offset, offset + 4),
            reference: expected.slice(offset, offset + 4),
          };
        }),
        // The clear-depth corner texel (0, 0), which the gate list excludes:
        // `SSAOShader` takes its `vec4(1.0)` arm there and
        // `PoissonDenoiseShader` discards on both engines (fourJS coverage),
        // so the pair pins destination-preserve rather than the gather.
        clearTexel: {
          actual: actual.slice(0, 4),
          reference: expected.slice(0, 4),
        },
      });
    }
  } finally {
    ssaoPass.dispose();
    poissonPass.dispose();
    writeTarget.dispose();
    ssaoRead.texture = null;
    poissonRead.texture = null;
    ssaoRead.dispose();
    poissonRead.dispose();
    refDepth.dispose();
    refNormal.dispose();
    refColour.dispose();
    refSsaoNoise.dispose();
    refPoissonNoise.dispose();
    nativeDepthTexture.dispose();
    nativeNormalTexture.dispose();
    nativeColourTexture.dispose();
    nativeSsaoNoise.dispose();
    nativePoissonNoise.dispose();
    ssaoTarget.dispose();
    poissonTarget.dispose();
    reference.dispose();
    // The harness textures outlive every pass above; dispose the session last.
    await session.dispose();
  }
  return {
    rows,
    images,
    // Both engines' harness colour images, for the byte-for-byte agreement the
    // engine-against-engine rows implicitly rely on (the dof2 page's pattern).
    nativeColour: Array.from(nativeColour),
    referenceColour: Array.from(referenceColourAligned),
  };
}

/** Flips a top-down r187 WebGPU byte readback into the oracle's order. */
function bottomUpBytes(raw, gpu) {
  if (!gpu) return raw;
  const flipped = new raw.constructor(raw.length);
  const rowBytes = SIZE * 4;
  for (let by = 0; by < SIZE; by++)
    flipped.set(
      raw.subarray((SIZE - 1 - by) * rowBytes, (SIZE - by) * rowBytes),
      by * rowBytes,
    );
  return flipped;
}

window.addonSceneSsaoProbe = probe;
document.body.dataset.addonSceneSsao = "ready";
