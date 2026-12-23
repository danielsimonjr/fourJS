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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/addon-scene-motion-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/**
 * The #1409e-6 comparison page: r187 `HalftoneShader` and `VelocityShader`
 * drawn per uniform on the shared #1409e scene-input harness, against fourJS's
 * native passes and against the renderer-free CPU ports in
 * `addon-scene-motion-expected.mjs`.
 *
 * ## Recorded r187 values
 *
 * No r187 code runs here. `recorded/addon-scene-motion-page.json` holds what three 0.187.0
 * drew with the setup described below.
 *
 * ## `HalftoneShader` — a screen effect over the harness colour
 *
 * Both engines sample the same harness image: fourJS reads its own `tColor`
 * target, r187 has the harness's colour read back once and uploaded as an RGBA8
 * `DataTexture` in the oracle's bottom-up row order. Both destinations are
 * half-float, so the screened coverage is compared without an eight-bit round
 * trip.
 *
 * Zero-scatter rows sample texels whose gather is one uniform colour, which
 * takes the module's `rand()` disc-angle off the pixel. Linear rows default
 * `blending` to 1 (so `blendColour()` is the screen). The schedule also draws
 * blending 0.5, greyscale, every `shape` int 1–5, and r187's `blendingMode`
 * ints (`LINEAR` 1, `MULTIPLY` 2, `ADD` 3, `LIGHTER` 4, `DARKER` 5). The one
 * `scatter = 0.5` row keeps the hash and carries the measured delta the
 * oracle file documents.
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

async function probeHalftone(session) {
  const r187 = recorded.inOrder(`${session.gpu ? "webgpu" : "webgl"} halftone`);
  const native = session.native.renderer;

  const nativeBytes = new Uint8Array(
    await native.readPixels(session.native.color),
  );
  const referenceBytes = r187("harness colour");

  const options = {
    width: SIZE,
    height: SIZE,
    format: "rgba16float",
    depth: false,
  };
  const scratchA = new RenderTarget(options);
  const scratchB = new RenderTarget(options);
  const target = new RenderTarget(options);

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

      const actual = Array.from(
        new Float32Array(await native.readPixels(target)),
      );
      const expected = r187(row.id);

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
        texels: row.texels.map(({ name, bx, by }, index) => {
          const offset = 4 * (by * SIZE + bx);
          return {
            name,
            bx,
            by,
            actual: actual.slice(offset, offset + 4),
            reference: expected[index],
          };
        }),
        footprint: { actual: footprintActual, reference: footprintReference },
      });
    }
  } finally {
    scratchA.dispose();
    scratchB.dispose();
    target.dispose();
  }
  return {
    rows,
    harness: {
      actual: Array.from(nativeBytes),
      reference: Array.from(referenceBytes),
    },
  };
}

async function probeVelocity(session) {
  const r187 = recorded.inOrder(`${session.gpu ? "webgpu" : "webgl"} velocity`);
  const native = session.native.renderer;
  const camera = session.native.camera;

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
  const motion = new MotionVectorPass();

  /** Puts both scenes into the pose `row` publishes as the *previous* state. */
  const posePrevious = (row, matrices) => {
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
      posePrevious(row, matrices);
      motion.reset(camera);
      motion.render(native, nativeScene, camera, target);
      poseCurrent();
      motion.render(native, nativeScene, camera, target);

      const actual = Array.from(
        new Float32Array(await native.readPixels(target)),
      );
      // The module's fragment writes the velocity of each covered fragment, but
      // its *vertex* stage positions the box with the scene's own matrices, so
      // the current pose is what r187 rasterised.
      const expected = r187(row.id);

      rows.push({
        id: row.id,
        module: row.module,
        uniform: row.uniform,
        values: row.values,
        texels: TEXELS.map(({ name, bx, by }, index) => {
          const offset = 4 * (by * SIZE + bx);
          return {
            name,
            bx,
            by,
            actual: actual.slice(offset, offset + 4),
            reference: expected[index],
            delta: velocityDelta(bx, by, { ...row }),
          };
        }),
      });

      poseCurrent();
      nativeBox.transform.rotation.copy(restRotation);
    }
  } finally {
    motion.dispose();
    nativeSphere.visible = true;
    nativeBox.position.copy(restPosition);
    nativeBox.transform.rotation.copy(restRotation);
    nativeBox.material = restMaterial;
    velocityMaterial.dispose();
    target.dispose();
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
  };
  try {
    const halftone = await probeHalftone(session);
    const velocity = await probeVelocity(session);
    return { gpu, halftone, velocity, harnessIdentity };
  } finally {
    await session.dispose();
  }
}

window.addonSceneMotionProbe = probe;
document.body.dataset.addonSceneMotion = "ready";
