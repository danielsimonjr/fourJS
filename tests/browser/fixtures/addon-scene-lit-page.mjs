import { Vector3 } from "@fourjs/math";
import {
  createSubsurfaceMaterial,
  createToonShaderMaterial,
} from "@fourjs/materials";
import { RenderTarget, Texture } from "@fourjs/render";
import {
  DirectionalLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  LIGHT_POSITION,
  ROW_CLEAR,
  SIZE,
  SUBSURFACE_ROWS,
  SUBSURFACE_UNIFORMS,
  TOON_LIGHT_POS_SOFT,
  TOON_ROWS,
  TOON_UNIFORMS,
} from "./addon-scene-lit-expected.mjs";
import { createAddonSceneInputs } from "./addon-scene-inputs-page.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/addon-scene-lit-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/**
 * The #1409e-7 comparison page: r187 `SubsurfaceScatteringShader` and
 * `ToonShader` drawn per uniform on the shared #1409e scene-input harness's
 * sphere, against fourJS's native `createSubsurfaceMaterial` and
 * `createToonShaderMaterial` and against the renderer-free CPU ports in
 * `addon-scene-lit-expected.mjs`.
 *
 * ## Recorded r187 values
 *
 * No r187 code runs here. `recorded/addon-scene-lit-page.json` holds what three 0.187.0
 * drew with the setup described below.
 *
 * ## What is drawn
 *
 * Each row draws **only the harness sphere** — the `radius 0.4` sphere at
 * `(0.8, 0.4, 0.2)` the #1409e-0 harness built — into a fresh half-float
 * target cleared to the harness clear colour. The harness box is hidden for
 * the lit rows and restored afterwards, so every sampled texel is a
 * sphere-interior texel of the harness ray oracle plus one background pin.
 * The camera is the harness's own on the fourJS side; the r187 side renders
 * in a dedicated `THREE.WebGLRenderer` with a fresh camera built from the
 * harness's fov/aspect/near/far and posed from the oracle's
 * `cameraPose()` numbers (the session's r187 camera belongs to a
 * `WebGPURenderer`, which rewrites its projection matrix in place — the same
 * choice `addon-scene-motion-page.mjs` makes).
 *
 * ## `SubsurfaceScatteringShader`
 *
 * The r187 row draws the sphere with the module as a `lights: true`
 * `ShaderMaterial`; the scene carries one white `THREE.DirectionalLight`
 * aimed from `LIGHT_POSITION` at the origin. fourJS's row draws the same
 * sphere with `createSubsurfaceMaterial` and the equivalent fourJS
 * `DirectionalLight` in the same scene. The Phong uniforms, the seven
 * thickness uniforms and the 1×1 thickness map of 1 are authored to the same
 * linear values on both sides; the rows move `thicknessPower` between 2 and 4.
 *
 * ## `ToonShader` — the two-band style
 *
 * The r187 row draws the sphere with `ToonShader2` as a plain
 * `ShaderMaterial` (no scene light — its uniforms are authored); fourJS's row
 * is `createToonShaderMaterial({ style: "bands" })`. The rows move
 * `uDirLightPos` between the two oracle values; the other uniforms are
 * authored to the same linear values. The module's other three styles are not
 * drawn — the packet scope test names them.
 *
 * ## Readback conventions
 *
 * Both destinations are half-float. fourJS `readPixels` returns float32.
 * r187 `readRenderTargetPixelsAsync` on a `HalfFloatType` target returns raw
 * half-float bits, decoded with `DataUtils.fromHalfFloat`. The dedicated r187
 * renderer is WebGL in **both** Playwright projects, so its readback is
 * bottom-up everywhere and no row-order flip applies.
 */

/** A half-float RGBA destination for the fourJS lit rows. */
function nativeTarget() {
  return new RenderTarget({
    width: SIZE,
    height: SIZE,
    format: "rgba16float",
  });
}

/**
 * The 1×1 thickness map of 1 the packet's contract fixes: red channel 1 on a
 * transparent-rest RGBA texel, nearest-filtered on both engines, so the
 * module's `texture2D(thicknessMap, uv).r` and fourJS's red-channel sample are
 * the constant 1 whatever `vUv` the sphere interpolates.
 */
function thicknessMapTexture() {
  return new Texture({
    width: 1,
    height: 1,
    data: new Uint8Array([255, 0, 0, 255]),
    role: "data",
    filter: "nearest",
  });
}

/** The row's texel slices from one engine's RGBA image. */
function texelSlices(actual, expected, texels) {
  return texels.map(({ name, bx, by }, index) => {
    const offset = 4 * (by * SIZE + bx);
    return {
      name,
      bx,
      by,
      actual: actual.slice(offset, offset + 4),
      reference: expected[index],
    };
  });
}

/**
 * The lit stage both probes share: the harness session with the box hidden and
 * the harness sphere carrying the probe's materials. `restore()` puts every
 * mutated harness state back and the caller disposes the created resources.
 */
async function litStage(session) {
  const nativeScene = session.native.scene;
  const nativeSphere = session.native.sphere;
  const saved = {
    nativeBoxVisible: session.native.box.visible,
    nativeMaterial: nativeSphere.material,
  };
  session.native.box.visible = false;
  const target = nativeTarget();
  const view = createFullscreenViewport(session.native.camera);
  return {
    session,
    nativeScene,
    nativeSphere,
    target,
    view,
    async restore() {
      session.native.box.visible = saved.nativeBoxVisible;
      nativeSphere.material = saved.nativeMaterial;
      target.dispose();
    },
  };
}

/** Draws one row and reads its half-float image back. */
async function drawLitRow(stage) {
  const { session, nativeScene, target, view } = stage;
  resolveWorldTransforms(nativeScene);
  session.native.renderer.render(
    nativeScene,
    [{ ...view, clearColor: [...ROW_CLEAR] }],
    undefined,
    target,
  );
  return Array.from(
    new Float32Array(await session.native.renderer.readPixels(target)),
  );
}

async function probeSubsurface(session) {
  const r187 = recorded.inOrder(
    `${session.gpu ? "webgpu" : "webgl"} subsurface`,
  );
  const stage = await litStage(session);
  const { nativeSphere, nativeScene } = stage;
  const thicknessMap = thicknessMapTexture();
  const light = new DirectionalLight({
    intensity: SUBSURFACE_UNIFORMS.lightIntensity,
    color: [...SUBSURFACE_UNIFORMS.lightColor],
  });
  nativeScene.add(light);
  light.position.set(LIGHT_POSITION[0], LIGHT_POSITION[1], LIGHT_POSITION[2]);
  light.lookAt(new Vector3(0, 0, 0));
  const material = createSubsurfaceMaterial({
    color: [...SUBSURFACE_UNIFORMS.diffuse],
    specular: [...SUBSURFACE_UNIFORMS.specular],
    shininess: SUBSURFACE_UNIFORMS.shininess,
    thicknessMap,
    thicknessColor: [...SUBSURFACE_UNIFORMS.thicknessColor],
    thicknessDistortion: SUBSURFACE_UNIFORMS.thicknessDistortion,
    thicknessAmbient: SUBSURFACE_UNIFORMS.thicknessAmbient,
    thicknessAttenuation: SUBSURFACE_UNIFORMS.thicknessAttenuation,
    thicknessScale: SUBSURFACE_UNIFORMS.thicknessScale,
    thicknessPower: SUBSURFACE_ROWS[0].settings.thicknessPower,
  });

  const rows = [];
  try {
    for (const row of SUBSURFACE_ROWS) {
      nativeSphere.material = material;
      material.setUniform("thicknessPower", row.settings.thicknessPower);
      const actual = await drawLitRow(stage);
      const expected = r187(row.id);
      rows.push({
        id: row.id,
        module: row.module,
        uniform: row.uniform,
        values: row.values,
        settings: { thicknessPower: row.settings.thicknessPower },
        texels: texelSlices(actual, expected, row.texels),
      });
    }
  } finally {
    nativeScene.remove(light);
    material.dispose();
    thicknessMap.dispose();
    await stage.restore();
  }
  return { rows };
}

async function probeToon(session) {
  const r187 = recorded.inOrder(`${session.gpu ? "webgpu" : "webgl"} toon`);
  const stage = await litStage(session);
  const { nativeSphere } = stage;
  const material = createToonShaderMaterial({
    style: "bands",
    baseColor: [...TOON_UNIFORMS.baseColor],
    lightDirection: [...TOON_LIGHT_POS_SOFT],
    lightColor: [
      TOON_UNIFORMS.lightColor,
      TOON_UNIFORMS.lightColor,
      TOON_UNIFORMS.lightColor,
    ],
    ambientColor: [
      TOON_UNIFORMS.ambientColor,
      TOON_UNIFORMS.ambientColor,
      TOON_UNIFORMS.ambientColor,
    ],
    lineColors: [[...TOON_UNIFORMS.lineColor1], [...TOON_UNIFORMS.lineColor2]],
  });

  const rows = [];
  try {
    for (const row of TOON_ROWS) {
      const [x, y, z] = row.settings.dirLightPos;
      nativeSphere.material = material;
      material.setUniform("lightDirection", [x, y, z]);
      const actual = await drawLitRow(stage);
      const expected = r187(row.id);
      rows.push({
        id: row.id,
        module: row.module,
        uniform: row.uniform,
        values: row.values,
        settings: { dirLightPos: [...row.settings.dirLightPos] },
        texels: texelSlices(actual, expected, row.texels),
      });
    }
  } finally {
    material.dispose();
    await stage.restore();
  }
  return { rows };
}

async function probe(gpu) {
  const session = await createAddonSceneInputs(gpu);
  try {
    const subsurface = await probeSubsurface(session);
    const toon = await probeToon(session);
    return { gpu, subsurface, toon };
  } finally {
    await session.dispose();
  }
}

window.addonSceneLitProbe = probe;
document.body.dataset.addonSceneLit = "ready";
