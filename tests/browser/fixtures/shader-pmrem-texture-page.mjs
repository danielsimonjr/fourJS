/**
 * #1399: `three/tsl` `pmremTexture` / `PMREMNode` on both fourJS backends.
 *
 * The page captures a closed box whose six GL cube faces carry distinct colours
 * with fourJS's native `PmremGenerator` (#1398d, already on `main`; this packet
 * owns no file of that one) and builds the **same** capture through r187's
 * `three/tsl` `PMREMGenerator`. It then samples two off-centre texels of the
 * +X face — one, and its reflection in `t` — each down its own direction, at a
 * ladder of roughnesses, with
 *
 * - fourJS's `shaderPmremTexture` graph helper, drawn through the node-material
 *   pipeline and read back as float32, and
 * - r187's `pmremTexture` node on a `MeshBasicNodeMaterial` `fragmentNode`,
 *   read back from a half-float target.
 *
 * The two engines therefore meet on one texel, one direction, one roughness —
 * which is what makes each row a comparison of r187's level mapping and cube
 * lookup rather than of two different captures.
 */

import { planeGeometry } from "@fourjs/geometry";
import { Vector3 } from "@fourjs/math";
import { NodeMaterialBuilder, shaderPmremTexture } from "@fourjs/materials";
import {
  PmremGenerator,
  RenderTarget,
  Renderable,
  pmremCaptureSize,
} from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { WebGLRenderer } from "three";
import * as T from "three/webgpu";
import {
  PMREMGenerator as RefPMREMGenerator,
  pmremTexture,
  uniform,
  vec3,
  vec4,
} from "three/tsl";
import {
  CAPTURE_SIZE,
  FACE_COLORS,
  MAX_LOD,
  ROUGHNESS_LADDER,
  SAMPLE_TEXELS,
  sampledDirection,
} from "./shader-pmrem-texture-expected.mjs";

const WALL = 2,
  EDGE = 10;

/** The box interior both engines capture: six planes, one colour each. */
function nativeBox() {
  const scene = new Scene(),
    geometry = planeGeometry({ width: EDGE, height: EDGE });
  const placements = [
    { axis: [0, 1, 0], angle: Math.PI / 2, position: [WALL, 0, 0] },
    { axis: [0, 1, 0], angle: -Math.PI / 2, position: [-WALL, 0, 0] },
    { axis: [1, 0, 0], angle: -Math.PI / 2, position: [0, WALL, 0] },
    { axis: [1, 0, 0], angle: Math.PI / 2, position: [0, -WALL, 0] },
    { axis: [0, 1, 0], angle: Math.PI, position: [0, 0, WALL] },
    { axis: [0, 1, 0], angle: 0, position: [0, 0, -WALL] },
  ];
  for (const [i, placement] of placements.entries()) {
    const b = new NodeMaterialBuilder();
    b.output.color = b.vec4(...FACE_COLORS[i]);
    const material = b.build();
    material.side = "double";
    const plane = new Renderable(geometry, material);
    plane.transform.position.set(...placement.position);
    plane.transform.rotation.setFromAxisAngle(
      new Vector3(...placement.axis),
      placement.angle,
    );
    scene.add(plane);
  }
  return scene;
}

/** The r187 twin of {@link nativeBox}: same planes, colours and order. */
function referenceBox() {
  const scene = new T.Scene(),
    geometry = new T.PlaneGeometry(EDGE, EDGE);
  const placements = [
    { rot: [0, Math.PI / 2, 0], position: [WALL, 0, 0] },
    { rot: [0, -Math.PI / 2, 0], position: [-WALL, 0, 0] },
    { rot: [-Math.PI / 2, 0, 0], position: [0, WALL, 0] },
    { rot: [Math.PI / 2, 0, 0], position: [0, -WALL, 0] },
    { rot: [0, Math.PI, 0], position: [0, 0, WALL] },
    { rot: [0, 0, 0], position: [0, 0, -WALL] },
  ];
  for (const [i, placement] of placements.entries()) {
    const material = new T.MeshBasicNodeMaterial({
      color: new T.Color(...FACE_COLORS[i].slice(0, 3)),
      side: T.DoubleSide,
    });
    const plane = new T.Mesh(geometry, material);
    plane.rotation.set(...placement.rot);
    plane.position.set(...placement.position);
    scene.add(plane);
  }
  return scene;
}

/**
 * Draws one `pmremTexture` lookup with fourJS: a fullscreen quad whose colour is
 * the filtered cube sampled in `direction` at the level `roughness` maps to.
 */
async function drawNativeLookup(renderer, texture, direction, roughness) {
  const b = new NodeMaterialBuilder();
  b.output.color = b.vec4(
    shaderPmremTexture(b, {
      sampler: "pmrem",
      direction: b.vec3(...direction),
      roughness: b.uniform("roughness", "float"),
      maxLod: MAX_LOD,
    }),
    1,
  );
  const material = b.build();
  material.setTexture("pmrem", texture);
  material.setUniform("roughness", roughness);
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 5,
  });
  camera.position.z = 2;
  const quad = new Renderable(planeGeometry({ width: 2, height: 2 }), material);
  quad.frustumCulled = false;
  scene.add(quad);
  const target = new RenderTarget({
    width: 1,
    height: 1,
    format: "rgba16float",
  });
  try {
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [createFullscreenViewport(camera, "pmrem-texture")],
      undefined,
      target,
    );
    return Array.from(new Float32Array(await renderer.readPixels(target)));
  } finally {
    target.dispose();
    material.dispose();
  }
}

/** The r187 half of the same lookup, through the named `pmremTexture` import. */
async function drawReferenceLookup(renderer, texture, direction, roughness) {
  const target = new T.RenderTarget(1, 1, { type: T.HalfFloatType });
  const material = new T.MeshBasicNodeMaterial({
    depthTest: false,
    depthWrite: false,
  });
  // `pmremTexture(value, uv, level)` — the level is the third argument, and the
  // roughness reaches it as a uniform so the row states the same number the
  // fourJS row does.
  material.fragmentNode = vec4(
    pmremTexture(texture, vec3(...direction), uniform(roughness, "float")),
    1,
  );
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 5);
  camera.position.z = 2;
  scene.add(new T.Mesh(new T.PlaneGeometry(2, 2), material));
  try {
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    const bytes = await renderer.readRenderTargetPixelsAsync(
      target,
      0,
      0,
      1,
      1,
    );
    return [0, 1, 2, 3].map((channel) =>
      T.DataUtils.fromHalfFloat(bytes[channel]),
    );
  } finally {
    target.dispose();
    material.dispose();
  }
}

/**
 * What r187's `three/tsl` `PMREMGenerator` does on the classic `WebGLRenderer`:
 * the class guards on `renderer.hasInitialized()`, which the classic renderer
 * has no method for, so the call throws before drawing. Recorded, not skipped —
 * the plan requires the rejection to be asserted rather than replaced with the
 * `three` class.
 */
function classicWebgl() {
  const renderer = new WebGLRenderer({
    canvas: document.createElement("canvas"),
  });
  const generator = new RefPMREMGenerator(renderer);
  try {
    generator.fromScene(referenceBox(), 0);
    return { threw: false, message: "" };
  } catch (error) {
    return {
      threw: true,
      message: String(error && error.message ? error.message : error),
    };
  } finally {
    generator.dispose();
    renderer.dispose();
  }
}

window.pmremTextureProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await native.initialize({ canvas: document.createElement("canvas") });
  await ref.init();
  ref.outputColorSpace = T.LinearSRGBColorSpace;
  const generator = new PmremGenerator(native);
  const referenceGenerator = new RefPMREMGenerator(ref);
  try {
    const result = await generator.fromScene(nativeBox(), 0);
    const target = referenceGenerator.fromScene(referenceBox(), 0);
    // Every declared texel is sampled at every rung, each through its own
    // unit direction, so no row can stand in for its `t`-reflection.
    const rows = [];
    for (const texel of SAMPLE_TEXELS) {
      const direction = Array.from(sampledDirection(texel), (component) =>
        Number(component.toFixed(6)),
      );
      for (const roughness of ROUGHNESS_LADDER)
        rows.push({
          roughness,
          texel,
          direction,
          actual: await drawNativeLookup(
            native,
            result.texture,
            direction,
            roughness,
          ),
          reference: await drawReferenceLookup(
            ref,
            target.texture,
            direction,
            roughness,
          ),
        });
    }
    return {
      gpu,
      size: result.texture.width,
      clampedSize: pmremCaptureSize(64),
      captureSize: CAPTURE_SIZE,
      rows,
      classic: gpu ? null : classicWebgl(),
    };
  } finally {
    generator.dispose();
    referenceGenerator.dispose();
    native.dispose();
    ref.dispose();
  }
};
document.body.dataset.pmremTexture = "ready";
