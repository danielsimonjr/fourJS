import * as THREE from "three";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { HalftoneShader } from "three/addons/shaders/HalftoneShader.js";
import { VelocityShader } from "three/addons/shaders/VelocityShader.js";
import { Matrix4 } from "@fourjs/math";
import { UnlitMaterial } from "@fourjs/materials";
import {
  MotionVectorPass,
  RenderTarget,
  createRgbHalftonePasses,
} from "@fourjs/render";
import {
  EYE,
  HALFTONE_ROWS,
  SIZE,
  TEXELS,
  VELOCITY_ROWS,
  halftoneFootprint,
  velocityDelta,
  velocityMatrices,
} from "./addon-scene-motion-expected.mjs";
import { createAddonSceneInputs } from "./addon-scene-inputs-page.mjs";

/**
 * The #1409e-6 comparison page: r187 `HalftoneShader` and `VelocityShader`
 * drawn per uniform on the shared #1409e scene-input harness, against fourJS's
 * native passes and against the renderer-free CPU ports in
 * `addon-scene-motion-expected.mjs`.
 *
 * ## `HalftoneShader` — a screen effect over the harness colour
 *
 * Both engines sample the same harness image: fourJS reads its own `tColor`
 * target, r187 has the harness's colour read back once and uploaded as an RGBA8
 * `DataTexture` in the oracle's bottom-up row order. Both destinations are
 * half-float, so the screened coverage is compared without an eight-bit round
 * trip.
 *
 * Every row sets `blending` to 1, which reduces the module's `blendColour()` to
 * the screened value itself (`blend(a, b, 1.0 - 1.0) = a`), `shape` to the
 * module default `DOT`, `blendingMode` to `LINEAR`, and `greyscale`/`disable`
 * off. A zero-scatter row therefore takes the module's `rand()` disc-angle term
 * off the pixel, which is what lets it be held to the exact half-float write
 * unit; the one `scatter = 0.5` row keeps the term and carries the measured
 * delta the oracle file documents.
 *
 * ## `VelocityShader` — a vertex-stage material, not a screen filter
 *
 * r187's row draws the harness box with `VelocityShader` as a `ShaderMaterial`
 * and its three published uniforms. fourJS's row is `MotionVectorPass`, which
 * derives the same pair from two renders of that box: a previous render at the
 * previous pose, then the current one. The pass's own encoding is
 * `(ndc(current) − ndc(previous)) * 0.5` in signed UV; the module's is the same
 * delta doubled, biased and bit-packed with `packDepthToRG`, and the oracle
 * exports both.
 *
 * ## Readback conventions
 *
 * fourJS `readPixels` is bottom-up on both backends. The r187 passes run in a
 * dedicated `THREE.WebGLRenderer`, whose `readRenderTargetPixelsAsync` is
 * bottom-up too; only the *harness* readback needs the WebGPU flip, and only
 * under project `webgpu`.
 */

/** Flips a top-down r187 WebGPU readback into the bottom-up order the oracle indexes. */
function bottomUp(raw, gpu, elementsPerTexel = 4) {
  if (!gpu) return raw;
  const flipped = new raw.constructor(raw.length);
  const row = SIZE * elementsPerTexel;
  for (let by = 0; by < SIZE; by++)
    flipped.set(
      raw.subarray((SIZE - 1 - by) * row, (SIZE - by) * row),
      by * row,
    );
  return flipped;
}

/** A half-float RGBA readback as decoded floats. */
function decodeHalf(words) {
  const out = new Array(words.length);
  for (let index = 0; index < words.length; index++)
    out[index] = THREE.DataUtils.fromHalfFloat(words[index]);
  return out;
}

/** The r187 harness colour, uploaded in the oracle's bottom-up row order. */
function referenceColourTexture(bytes) {
  const texture = new THREE.DataTexture(
    Uint8Array.from(bytes),
    SIZE,
    SIZE,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/** Half-float RGBA destination for the r187 GLSL passes. */
function halfFloatTarget(depthBuffer) {
  const target = new THREE.WebGLRenderTarget(SIZE, SIZE, {
    type: THREE.HalfFloatType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer,
  });
  target.texture.colorSpace = THREE.NoColorSpace;
  return target;
}

/**
 * The harness camera's projection for the dedicated `WebGLRenderer`.
 *
 * The session's r187 camera belongs to a `WebGPURenderer`, which rewrites its
 * projection matrix in place to the [0, 1] depth convention while rendering, so
 * the matrices a GLSL add-on expects come from a fresh camera built with the
 * harness's fov/aspect/near/far — the same choice `addon-scene-ao-page.mjs`
 * makes, for the same reason.
 */
function referenceCamera(session) {
  const source = session.reference.camera;
  return new THREE.PerspectiveCamera(
    source.fov,
    source.aspect,
    source.near,
    source.far,
  );
}

/** The harness rotation, written onto an r187 camera at `eye`. */
function poseReferenceCamera(camera, session, eye) {
  camera.position.set(eye[0], eye[1], eye[2]);
  camera.quaternion.set(...session.reference.camera.quaternion.toArray());
  camera.updateMatrixWorld();
}

async function probeHalftone(session, reference) {
  const native = session.native.renderer;
  const harnessReference = session.reference.renderer;

  const nativeBytes = new Uint8Array(
    await native.readPixels(session.native.color),
  );
  const referenceBytes = new Uint8Array(
    bottomUp(
      await harnessReference.readRenderTargetPixelsAsync(
        session.reference.color,
        0,
        0,
        SIZE,
        SIZE,
      ),
      session.gpu,
    ),
  );

  const options = {
    width: SIZE,
    height: SIZE,
    format: "rgba16float",
    depth: false,
  };
  const scratchA = new RenderTarget(options);
  const scratchB = new RenderTarget(options);
  const target = new RenderTarget(options);
  const refTarget = halfFloatTarget(false);

  const refColour = referenceColourTexture(referenceBytes);
  const pass = new ShaderPass(HalftoneShader, "tDiffuse");
  pass.uniforms.tDiffuse.value = refColour;
  pass.uniforms.width.value = SIZE;
  pass.uniforms.height.value = SIZE;
  pass.uniforms.shape.value = 1;
  pass.uniforms.blendingMode.value = 1;
  pass.uniforms.blending.value = 1;
  pass.uniforms.greyscale.value = false;
  pass.uniforms.disable.value = false;
  // `ShaderPass` replaces the bound read texture with `readBuffer.texture` on
  // every render, so the read buffer carries the harness colour itself.
  const readTarget = new THREE.WebGLRenderTarget(SIZE, SIZE);
  readTarget.texture.dispose();
  readTarget.texture = refColour;

  /** r187 `HalftoneShader`'s `shape` ints, by the page's shape names. */
  const SHAPE_IDS = { dot: 1, ellipse: 2, line: 3, square: 4, diamond: 5 };
  /** r187 `HalftoneShader`'s `blendingMode` ints, by the page's mode names. */
  const BLEND_MODE_IDS = {
    linear: 1,
    multiply: 2,
    add: 3,
    lighter: 4,
    darker: 5,
  };

  const rows = [];
  try {
    for (const row of HALFTONE_ROWS) {
      const settings = row.settings;
      for (const renderPass of createRgbHalftonePasses({
        source: session.native.color,
        scratch: [scratchA, scratchB],
        target,
        shape: settings.shape ?? "dot",
        radius: settings.radius,
        rotations: settings.rotations,
        scatter: settings.scatter,
        blendMode: settings.blendingMode ?? "linear",
        blending: settings.blending ?? 1,
        greyscale: settings.greyscale ?? false,
      }))
        native.renderEffect(renderPass);

      pass.uniforms.radius.value = settings.radius;
      pass.uniforms.rotateR.value = settings.rotations[0];
      pass.uniforms.rotateG.value = settings.rotations[1];
      pass.uniforms.rotateB.value = settings.rotations[2];
      pass.uniforms.scatter.value = settings.scatter;
      pass.uniforms.shape.value = SHAPE_IDS[settings.shape ?? "dot"];
      pass.uniforms.blendingMode.value =
        BLEND_MODE_IDS[settings.blendingMode ?? "linear"];
      pass.uniforms.blending.value = settings.blending ?? 1;
      pass.uniforms.greyscale.value = settings.greyscale ?? false;
      pass.uniforms.disable.value = false;
      pass.render(reference, refTarget, readTarget, 0, false);

      const actual = Array.from(
        new Float32Array(await native.readPixels(target)),
      );
      const words = new Uint16Array(SIZE * SIZE * 4);
      await reference.readRenderTargetPixelsAsync(
        refTarget,
        0,
        0,
        SIZE,
        SIZE,
        words,
      );
      const expected = decodeHalf(words);

      const footprintActual = [];
      const footprintReference = [];
      const seen = new Set();
      for (const { bx, by } of row.texels)
        for (const [tx, ty] of halftoneFootprint(bx, by, settings)) {
          const key = `${tx},${ty}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const offset = 4 * (ty * SIZE + tx);
          footprintActual.push([
            tx,
            ty,
            ...nativeBytes.slice(offset, offset + 4),
          ]);
          footprintReference.push([
            tx,
            ty,
            ...referenceBytes.slice(offset, offset + 4),
          ]);
        }

      rows.push({
        id: row.id,
        module: row.module,
        uniform: row.uniform,
        values: row.values,
        settings: {
          radius: settings.radius,
          rotations: [...settings.rotations],
          scatter: settings.scatter,
          shape: settings.shape ?? "dot",
          blendingMode: settings.blendingMode ?? "linear",
          blending: settings.blending ?? 1,
          greyscale: settings.greyscale ?? false,
        },
        texels: row.texels.map(({ name, bx, by }) => {
          const offset = 4 * (by * SIZE + bx);
          return {
            name,
            bx,
            by,
            actual: actual.slice(offset, offset + 4),
            reference: expected.slice(offset, offset + 4),
          };
        }),
        footprint: { actual: footprintActual, reference: footprintReference },
        image: { actual, reference: expected },
      });
    }
  } finally {
    pass.dispose();
    scratchA.dispose();
    scratchB.dispose();
    target.dispose();
    refTarget.dispose();
    readTarget.dispose();
    refColour.dispose();
  }
  return {
    rows,
    harness: {
      actual: Array.from(nativeBytes),
      reference: Array.from(referenceBytes),
    },
  };
}

async function probeVelocity(session, reference) {
  const native = session.native.renderer;
  const camera = session.native.camera;
  const referenceScene = session.reference.scene;
  const referenceBox = session.reference.box;
  const referenceSphere = session.reference.sphere;
  referenceSphere.visible = false;
  referenceBox.position.set(0, 0, 0);
  referenceBox.rotation.set(0, 0, 0);
  referenceBox.scale.set(1, 1, 1);
  referenceBox.updateMatrixWorld(true);
  const originalReferenceMaterial = referenceBox.material;

  const nativeScene = session.native.scene;
  const nativeBox = session.native.box;
  const nativeSphere = session.native.sphere;
  nativeSphere.visible = false;
  const restPosition = nativeBox.position.clone();
  const restRotation = nativeBox.transform.rotation.clone();
  // The harness leaves the *normal* pass's material on the box, and
  // `MotionVectorPass` skips a `NodeMaterial` (it writes its own velocity
  // graph). A plain unlit material is what the pass expects.
  const restMaterial = nativeBox.material;
  const velocityMaterial = new UnlitMaterial({ color: [1, 0, 0, 1] });
  nativeBox.material = velocityMaterial;

  const target = new RenderTarget({
    width: SIZE,
    height: SIZE,
    format: "rgba16float",
  });
  const refTarget = halfFloatTarget(true);
  const refCamera = referenceCamera(session);
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.clone(VelocityShader.uniforms),
    vertexShader: VelocityShader.vertexShader,
    fragmentShader: VelocityShader.fragmentShader,
  });
  material.uniforms.opacity.value = 1;
  const motion = new MotionVectorPass();

  /** Puts both scenes into the pose `row` publishes as the *previous* state. */
  const posePrevious = (row, matrices) => {
    poseReferenceCamera(refCamera, session, matrices.previousEye);
    camera.transform.position.set(
      matrices.previousEye[0],
      matrices.previousEye[1],
      matrices.previousEye[2],
    );
    // The previous model matrix is `translate(row.translate)`, the value the
    // r187 uniform carries, so the box is drawn at rest + translate and the
    // current (rest) pose is the second sample. Both engines then subtract the
    // same pair.
    const shift = row.translate ?? [0, 0, 0];
    nativeBox.position.set(
      restPosition.x + shift[0],
      restPosition.y + shift[1],
      restPosition.z + shift[2],
    );
  };
  /** The harness pose: current eye, box at rest. */
  const poseCurrent = () => {
    poseReferenceCamera(refCamera, session, ROW_CURRENT_EYE);
    camera.transform.position.set(
      ROW_CURRENT_EYE[0],
      ROW_CURRENT_EYE[1],
      ROW_CURRENT_EYE[2],
    );
    nativeBox.position.copy(restPosition);
  };

  const rows = [];
  try {
    for (const row of VELOCITY_ROWS) {
      const matrices = velocityMatrices(row);
      material.uniforms.modelMatrixPrev.value = new THREE.Matrix4().fromArray(
        matrices.modelMatrixPrev,
      );
      material.uniforms.currentProjectionViewMatrix.value =
        new THREE.Matrix4().fromArray(matrices.currentProjectionViewMatrix);
      material.uniforms.previousProjectionViewMatrix.value =
        new THREE.Matrix4().fromArray(matrices.previousProjectionViewMatrix);
      referenceBox.material = material;
      posePrevious(row, matrices);
      // The module's fragment writes the velocity of each covered fragment, but
      // its *vertex* stage positions the box with the scene's own matrices, so
      // the current pose is what is rasterised.
      poseReferenceCamera(refCamera, session, matrices.currentEye);
      reference.setRenderTarget(refTarget);
      reference.setClearColor(0x000000, 0);
      reference.render(referenceScene, refCamera);

      posePrevious(row, matrices);
      motion.reset(camera);
      motion.render(native, nativeScene, camera, target);
      poseCurrent();
      motion.render(native, nativeScene, camera, target);

      const actual = Array.from(
        new Float32Array(await native.readPixels(target)),
      );
      const words = new Uint16Array(SIZE * SIZE * 4);
      await reference.readRenderTargetPixelsAsync(
        refTarget,
        0,
        0,
        SIZE,
        SIZE,
        words,
      );
      const expected = decodeHalf(words);

      rows.push({
        id: row.id,
        module: row.module,
        uniform: row.uniform,
        values: row.values,
        texels: TEXELS.map(({ name, bx, by }) => {
          const offset = 4 * (by * SIZE + bx);
          return {
            name,
            bx,
            by,
            actual: actual.slice(offset, offset + 4),
            reference: expected.slice(offset, offset + 4),
            delta: velocityDelta(bx, by, { ...row }),
          };
        }),
      });

      poseCurrent();
      nativeBox.transform.rotation.copy(restRotation);
    }
  } finally {
    motion.dispose();
    material.dispose();
    referenceBox.material = originalReferenceMaterial;
    if (referenceSphere) referenceSphere.visible = true;
    if (nativeSphere) nativeSphere.visible = true;
    nativeBox.position.copy(restPosition);
    nativeBox.transform.rotation.copy(restRotation);
    nativeBox.material = restMaterial;
    velocityMaterial.dispose();
    target.dispose();
    refTarget.dispose();
  }
  return { rows };
}

/** The harness eye, used to restore the camera between velocity rows. */
const ROW_CURRENT_EYE = Object.freeze(EYE);

async function probe(gpu) {
  const session = await createAddonSceneInputs(gpu);
  /**
   * The harness's box and sphere, found independently of the new exports: the
   * mesh whose origin sits at the world origin (the box) and the one at the
   * sphere centre. The check asserts the exported `box`/`sphere` are these
   * same objects, so the harness change that exposes them moved nothing.
   */
  const findByIdentity = (scene, centre) => {
    let found = null;
    const visit = (node) => {
      if (found) return;
      const at = node.position;
      if (at && at.x === centre[0] && at.y === centre[1] && at.z === centre[2])
        found = node;
      for (const child of node.children ?? []) visit(child);
    };
    for (const child of scene.children) visit(child);
    return found;
  };
  const harnessIdentity = {
    native: {
      box:
        findByIdentity(session.native.scene, [0, 0, 0]) === session.native.box,
      sphere:
        findByIdentity(session.native.scene, [0.8, 0.4, 0.2]) ===
        session.native.sphere,
    },
    reference: {
      box:
        findByIdentity(session.reference.scene, [0, 0, 0]) ===
        session.reference.box,
      sphere:
        findByIdentity(session.reference.scene, [0.8, 0.4, 0.2]) ===
        session.reference.sphere,
    },
  };
  const reference = new THREE.WebGLRenderer({
    canvas: document.createElement("canvas"),
    antialias: false,
    premultipliedAlpha: false,
  });
  reference.setPixelRatio(1);
  reference.setSize(SIZE, SIZE, false);
  try {
    const halftone = await probeHalftone(session, reference);
    const velocity = await probeVelocity(session, reference);
    return { gpu, halftone, velocity, harnessIdentity };
  } finally {
    reference.dispose();
    await session.dispose();
  }
}

window.addonSceneMotionProbe = probe;
document.body.dataset.addonSceneMotion = "ready";
