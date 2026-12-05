import * as THREE from "three";
import { SubsurfaceScatteringShader } from "three/addons/shaders/SubsurfaceScatteringShader.js";
import { ToonShader2 } from "three/addons/shaders/ToonShader.js";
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
import { cameraPose } from "./addon-scene-inputs-expected.mjs";
import { createAddonSceneInputs } from "./addon-scene-inputs-page.mjs";

/**
 * The #1409e-7 comparison page: r187 `SubsurfaceScatteringShader` and
 * `ToonShader` drawn per uniform on the shared #1409e scene-input harness's
 * sphere, against fourJS's native `createSubsurfaceMaterial` and
 * `createToonShaderMaterial` and against the renderer-free CPU ports in
 * `addon-scene-lit-expected.mjs`.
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

/** A half-float RGBA destination for the r187 GLSL materials. */
function halfFloatTarget() {
  const target = new THREE.WebGLRenderTarget(SIZE, SIZE, {
    type: THREE.HalfFloatType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: true,
  });
  target.texture.colorSpace = THREE.NoColorSpace;
  return target;
}

/** A half-float RGBA destination for the fourJS lit rows. */
function nativeTarget() {
  return new RenderTarget({
    width: SIZE,
    height: SIZE,
    format: "rgba16float",
  });
}

/** A half-float readback as decoded floats. */
function decodeHalf(words) {
  const out = new Array(words.length);
  for (let index = 0; index < words.length; index++)
    out[index] = THREE.DataUtils.fromHalfFloat(words[index]);
  return out;
}

/**
 * The harness camera's projection for the dedicated `WebGLRenderer`, posed
 * from the oracle's published pose — the same fresh-camera choice the motion
 * page makes for its GLSL materials.
 */
function referenceCamera(session) {
  const source = session.reference.camera;
  const camera = new THREE.PerspectiveCamera(
    source.fov,
    source.aspect,
    source.near,
    source.far,
  );
  const pose = cameraPose();
  camera.position.set(pose.position[0], pose.position[1], pose.position[2]);
  camera.quaternion.set(
    pose.quaternion[0],
    pose.quaternion[1],
    pose.quaternion[2],
    pose.quaternion[3],
  );
  camera.updateMatrixWorld();
  return camera;
}

/**
 * The 1×1 thickness map of 1 the packet's contract fixes: red channel 1 on a
 * transparent-rest RGBA texel, nearest-filtered on both engines, so the
 * module's `texture2D(thicknessMap, uv).r` and fourJS's red-channel sample are
 * the constant 1 whatever `vUv` the sphere interpolates.
 */
function thicknessMapTextures() {
  const native = new Texture({
    width: 1,
    height: 1,
    data: new Uint8Array([255, 0, 0, 255]),
    role: "data",
    filter: "nearest",
  });
  const reference = new THREE.DataTexture(
    new Uint8Array([255, 0, 0, 255]),
    1,
    1,
  );
  reference.needsUpdate = true;
  return { native, reference };
}

/** The row's texel slices from one engine's RGBA image. */
function texelSlices(image, texels) {
  return texels.map(({ name, bx, by }) => {
    const offset = 4 * (by * SIZE + bx);
    return {
      name,
      bx,
      by,
      actual: image.actual.slice(offset, offset + 4),
      reference: image.reference.slice(offset, offset + 4),
    };
  });
}

/**
 * The lit stage both probes share: the harness session with the box hidden on
 * both engines, the harness sphere carrying the probe's materials, and the
 * dedicated `WebGLRenderer` posed for the r187 rows. `restore()` puts every
 * mutated harness state back and the caller disposes the created resources.
 */
async function litStage(session, reference) {
  const nativeScene = session.native.scene;
  const referenceScene = session.reference.scene;
  const nativeSphere = session.native.sphere;
  const referenceSphere = session.reference.sphere;
  const saved = {
    nativeBoxVisible: session.native.box.visible,
    referenceBoxVisible: session.reference.box.visible,
    nativeMaterial: nativeSphere.material,
    referenceMaterial: referenceSphere.material,
  };
  session.native.box.visible = false;
  session.reference.box.visible = false;
  const target = nativeTarget();
  const refTarget = halfFloatTarget();
  const view = createFullscreenViewport(session.native.camera);
  const refCamera = referenceCamera(session);
  reference.setPixelRatio(1);
  reference.setSize(SIZE, SIZE, false);
  return {
    session,
    reference,
    nativeScene,
    referenceScene,
    nativeSphere,
    referenceSphere,
    target,
    refTarget,
    view,
    refCamera,
    async restore() {
      session.native.box.visible = saved.nativeBoxVisible;
      session.reference.box.visible = saved.referenceBoxVisible;
      nativeSphere.material = saved.nativeMaterial;
      referenceSphere.material = saved.referenceMaterial;
      target.dispose();
      refTarget.dispose();
    },
  };
}

/** Draws one row on both engines and reads the two half-float images back. */
async function drawLitRow(stage) {
  const {
    session,
    reference,
    nativeScene,
    referenceScene,
    target,
    refTarget,
    view,
    refCamera,
  } = stage;
  resolveWorldTransforms(nativeScene);
  session.native.renderer.render(
    nativeScene,
    [{ ...view, clearColor: [...ROW_CLEAR] }],
    undefined,
    target,
  );
  reference.setRenderTarget(refTarget);
  reference.setClearColor(
    new THREE.Color(ROW_CLEAR[0], ROW_CLEAR[1], ROW_CLEAR[2]),
    1,
  );
  reference.render(referenceScene, refCamera);
  const actual = Array.from(
    new Float32Array(await session.native.renderer.readPixels(target)),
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
  return { actual, reference: decodeHalf(words) };
}

async function probeSubsurface(session, reference) {
  const stage = await litStage(session, reference);
  const { nativeSphere, referenceSphere, nativeScene, referenceScene } = stage;
  const maps = thicknessMapTextures();
  const light = new DirectionalLight({
    intensity: SUBSURFACE_UNIFORMS.lightIntensity,
    color: [...SUBSURFACE_UNIFORMS.lightColor],
  });
  nativeScene.add(light);
  light.position.set(LIGHT_POSITION[0], LIGHT_POSITION[1], LIGHT_POSITION[2]);
  light.lookAt(new Vector3(0, 0, 0));
  const refLight = new THREE.DirectionalLight(
    0xffffff,
    SUBSURFACE_UNIFORMS.lightIntensity,
  );
  refLight.position.set(
    LIGHT_POSITION[0],
    LIGHT_POSITION[1],
    LIGHT_POSITION[2],
  );
  refLight.target.position.set(0, 0, 0);
  refLight.target.updateMatrixWorld();
  referenceScene.add(refLight);
  const material = createSubsurfaceMaterial({
    color: [...SUBSURFACE_UNIFORMS.diffuse],
    specular: [...SUBSURFACE_UNIFORMS.specular],
    shininess: SUBSURFACE_UNIFORMS.shininess,
    thicknessMap: maps.native,
    thicknessColor: [...SUBSURFACE_UNIFORMS.thicknessColor],
    thicknessDistortion: SUBSURFACE_UNIFORMS.thicknessDistortion,
    thicknessAmbient: SUBSURFACE_UNIFORMS.thicknessAmbient,
    thicknessAttenuation: SUBSURFACE_UNIFORMS.thicknessAttenuation,
    thicknessScale: SUBSURFACE_UNIFORMS.thicknessScale,
    thicknessPower: SUBSURFACE_ROWS[0].settings.thicknessPower,
  });
  const refMaterial = new THREE.ShaderMaterial({
    vertexShader: SubsurfaceScatteringShader.vertexShader,
    fragmentShader: SubsurfaceScatteringShader.fragmentShader,
    uniforms: THREE.UniformsUtils.clone(SubsurfaceScatteringShader.uniforms),
    lights: true,
  });
  refMaterial.uniforms.diffuse.value.setRGB(
    SUBSURFACE_UNIFORMS.diffuse[0],
    SUBSURFACE_UNIFORMS.diffuse[1],
    SUBSURFACE_UNIFORMS.diffuse[2],
  );
  refMaterial.uniforms.specular.value.setRGB(
    SUBSURFACE_UNIFORMS.specular[0],
    SUBSURFACE_UNIFORMS.specular[1],
    SUBSURFACE_UNIFORMS.specular[2],
  );
  refMaterial.uniforms.shininess.value = SUBSURFACE_UNIFORMS.shininess;
  refMaterial.uniforms.opacity.value = 1;
  refMaterial.uniforms.thicknessMap.value = maps.reference;
  refMaterial.uniforms.thicknessColor.value.setRGB(
    SUBSURFACE_UNIFORMS.thicknessColor[0],
    SUBSURFACE_UNIFORMS.thicknessColor[1],
    SUBSURFACE_UNIFORMS.thicknessColor[2],
  );
  refMaterial.uniforms.thicknessDistortion.value =
    SUBSURFACE_UNIFORMS.thicknessDistortion;
  refMaterial.uniforms.thicknessAmbient.value =
    SUBSURFACE_UNIFORMS.thicknessAmbient;
  refMaterial.uniforms.thicknessAttenuation.value =
    SUBSURFACE_UNIFORMS.thicknessAttenuation;
  refMaterial.uniforms.thicknessScale.value =
    SUBSURFACE_UNIFORMS.thicknessScale;
  refMaterial.uniforms.thicknessPower.value =
    SUBSURFACE_ROWS[0].settings.thicknessPower;

  const rows = [];
  try {
    for (const row of SUBSURFACE_ROWS) {
      nativeSphere.material = material;
      referenceSphere.material = refMaterial;
      material.setUniform("thicknessPower", row.settings.thicknessPower);
      refMaterial.uniforms.thicknessPower.value = row.settings.thicknessPower;
      const image = await drawLitRow(stage);
      rows.push({
        id: row.id,
        module: row.module,
        uniform: row.uniform,
        values: row.values,
        settings: { thicknessPower: row.settings.thicknessPower },
        texels: texelSlices(image, row.texels),
      });
    }
  } finally {
    referenceScene.remove(refLight);
    nativeScene.remove(light);
    refMaterial.dispose();
    material.dispose();
    maps.native.dispose();
    maps.reference.dispose();
    await stage.restore();
  }
  return { rows };
}

async function probeToon(session, reference) {
  const stage = await litStage(session, reference);
  const { nativeSphere, referenceSphere } = stage;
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
  const refMaterial = new THREE.ShaderMaterial({
    ...ToonShader2,
    uniforms: THREE.UniformsUtils.clone(ToonShader2.uniforms),
  });
  refMaterial.uniforms.uBaseColor.value.setRGB(
    TOON_UNIFORMS.baseColor[0],
    TOON_UNIFORMS.baseColor[1],
    TOON_UNIFORMS.baseColor[2],
  );
  refMaterial.uniforms.uDirLightColor.value.setRGB(
    TOON_UNIFORMS.lightColor,
    TOON_UNIFORMS.lightColor,
    TOON_UNIFORMS.lightColor,
  );
  refMaterial.uniforms.uAmbientLightColor.value.setRGB(
    TOON_UNIFORMS.ambientColor,
    TOON_UNIFORMS.ambientColor,
    TOON_UNIFORMS.ambientColor,
  );
  refMaterial.uniforms.uLineColor1.value.setRGB(
    TOON_UNIFORMS.lineColor1[0],
    TOON_UNIFORMS.lineColor1[1],
    TOON_UNIFORMS.lineColor1[2],
  );
  refMaterial.uniforms.uLineColor2.value.setRGB(
    TOON_UNIFORMS.lineColor2[0],
    TOON_UNIFORMS.lineColor2[1],
    TOON_UNIFORMS.lineColor2[2],
  );

  const rows = [];
  try {
    for (const row of TOON_ROWS) {
      const [x, y, z] = row.settings.dirLightPos;
      nativeSphere.material = material;
      referenceSphere.material = refMaterial;
      material.setUniform("lightDirection", [x, y, z]);
      refMaterial.uniforms.uDirLightPos.value.set(x, y, z);
      const image = await drawLitRow(stage);
      rows.push({
        id: row.id,
        module: row.module,
        uniform: row.uniform,
        values: row.values,
        settings: { dirLightPos: [...row.settings.dirLightPos] },
        texels: texelSlices(image, row.texels),
      });
    }
  } finally {
    refMaterial.dispose();
    material.dispose();
    await stage.restore();
  }
  return { rows };
}

async function probe(gpu) {
  const session = await createAddonSceneInputs(gpu);
  const reference = new THREE.WebGLRenderer({
    canvas: document.createElement("canvas"),
    antialias: false,
    premultipliedAlpha: false,
  });
  try {
    const subsurface = await probeSubsurface(session, reference);
    const toon = await probeToon(session, reference);
    return { gpu, subsurface, toon };
  } finally {
    reference.dispose();
    await session.dispose();
  }
}

window.addonSceneLitProbe = probe;
document.body.dataset.addonSceneLit = "ready";
