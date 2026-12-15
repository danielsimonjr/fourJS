import { planeGeometry } from "@fourjs/geometry";
import { Vector3 } from "@fourjs/math";
import { NodeMaterialBuilder } from "@fourjs/materials";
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
import { PMREMGenerator as ThreePMREMGenerator, WebGLRenderer } from "three";
import * as T from "three/webgpu";
import {
  PMREMGenerator as RefPMREMGenerator,
  cubeTexture,
  vec3,
  vec4,
} from "three/tsl";
import {
  CAPTURE_SIZE,
  FACE_COLORS,
  MAX_LOD,
  SAMPLE_TEXELS,
  sampledDirection,
} from "./shader-pmrem-tsl-expected.mjs";

const WALL = 2,
  EDGE = 10;

/**
 * The box interior both engines capture: six planes two units from the origin,
 * each carrying its GL face colour, so the camera sits inside a closed box and
 * no clear colour can leak into any direction. A 90-degree camera two units
 * from a ten-unit plane fills the frame exactly, which is what makes the
 * capture independent of the clear colour on both engines.
 */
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

/** The r187 twin of {@link nativeBox}: same planes, same colours, same order. */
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
 * Draws one cube lookup with fourJS: a fullscreen quad whose colour is the
 * PMREM sampled along `direction` at `lod`, read back through fourJS's own
 * `readPixels`. The row therefore exercises fourJS's cube sampler as well as
 * the bytes the filter published.
 */
async function drawNativeSample(renderer, texture, direction, lod) {
  const b = new NodeMaterialBuilder();
  b.output.color = b.vec4(
    b
      .sampler("pmrem", b.uniform("direction", "vec3"), "cube")
      .level(b.uniform("lod", "float")),
  );
  const material = b.build();
  material.setTexture("pmrem", texture);
  material.setUniform("direction", direction);
  material.setUniform("lod", lod);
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
      [createFullscreenViewport(camera, "pmrem-sample")],
      undefined,
      target,
    );
    return Array.from(new Float32Array(await renderer.readPixels(target)));
  } finally {
    target.dispose();
    material.dispose();
  }
}

/** The r187 half of the same lookup, through the same `three/tsl` cube node. */
async function drawReferenceSample(renderer, texture, direction, lod) {
  const target = new T.RenderTarget(1, 1, { type: T.HalfFloatType });
  const material = new T.MeshBasicNodeMaterial({
    depthTest: false,
    depthWrite: false,
  });
  material.fragmentNode = vec4(
    cubeTexture(texture)
      .sample(vec3(...direction))
      .level(lod),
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

/** The nearest texel level `lod` publishes at `(column, row)`, straight from fourJS's bytes. */
function publishedTexel(texture, lod, column, row) {
  const size = Math.max(1, texture.width >> lod);
  const level = lod === 0 ? texture.data : texture.radianceMips?.[lod - 1];
  if (!level) throw new Error("Missing PMREM level " + String(lod));
  const words = new Uint16Array(
    level.buffer,
    level.byteOffset,
    level.byteLength / 2,
  );
  const index =
    (Math.min(row, size - 1) * size + Math.min(column, size - 1)) * 4;
  return [0, 1, 2, 3].map((channel) =>
    T.DataUtils.fromHalfFloat(words[index + channel]),
  );
}

/**
 * What r187's own classic `WebGLRenderer` does with `three/tsl`'s
 * `PMREMGenerator`. The class is documented for `WebGPURenderer` and guards on
 * `renderer.hasInitialized()`, which the classic renderer has no method for, so
 * the plan requires the outcome to be recorded instead of the WebGPU-class
 * renderer silently standing in for it.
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

window.pmremTslProbe = async (gpu) => {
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
  if (T.PMREMGenerator !== RefPMREMGenerator)
    throw Error("r187 entry points disagree on the PMREM implementation");
  const referenceGenerator = new T.PMREMGenerator(ref);
  try {
    const result = await generator.fromScene(nativeBox(), 0);
    const target = referenceGenerator.fromScene(referenceBox(), 0);
    const rows = [];
    for (const [texelIndex, texel] of SAMPLE_TEXELS.entries())
      for (let lod = 0; lod <= MAX_LOD; lod++) {
        const sample = sampledDirection(lod, texel);
        rows.push({
          texel: texelIndex,
          lod,
          direction: Array.from(sample.direction, (component) =>
            Number(component.toFixed(6)),
          ),
          column: sample.column,
          row: sample.row,
          published: publishedTexel(
            result.texture,
            lod,
            sample.column,
            sample.row,
          ),
          actual: await drawNativeSample(
            native,
            result.texture,
            sample.direction,
            lod,
          ),
          reference: await drawReferenceSample(
            ref,
            target.texture,
            sample.direction,
            lod,
          ),
        });
      }

    // r187's own guard for an uninitialized renderer — the same state the
    // native generator's package test pins: fromScene before init throws, on
    // both backends, before drawing anything.
    let uninitialized;
    try {
      const uninitializedRenderer = new T.WebGPURenderer({
        canvas: document.createElement("canvas"),
        forceWebGL: !gpu,
      });
      new RefPMREMGenerator(uninitializedRenderer).fromScene(referenceBox(), 0);
      uninitialized = { threw: false, message: "" };
    } catch (error) {
      uninitialized = {
        threw: true,
        message: String(error && error.message ? error.message : error),
      };
    }

    // The two fromScene arguments the sharp capture never exercises: a sigma
    // above zero must blur on both engines, and a far plane below the box
    // walls (two units away) must clip them to the background on both engines.
    const blurredNative = await generator.fromScene(nativeBox(), 0.35);
    const blurredReference = await referenceGenerator.fromSceneAsync(
      referenceBox(),
      0.35,
    );
    const clippedNative = await generator.fromScene(nativeBox(), 0, 0.1, 1.5);
    const clippedReference = referenceGenerator.fromScene(
      referenceBox(),
      0,
      0.1,
      1.5,
    );
    const firstTexel = SAMPLE_TEXELS[0];
    const extraRow = async (lod, nativeTexture, referenceTexture) => {
      const sample = sampledDirection(lod, firstTexel);
      return {
        column: sample.column,
        row: sample.row,
        native: await drawNativeSample(
          native,
          nativeTexture,
          sample.direction,
          lod,
        ),
        reference: await drawReferenceSample(
          ref,
          referenceTexture,
          sample.direction,
          lod,
        ),
      };
    };
    const extra = {
      blurred: {
        mip0: await extraRow(
          0,
          blurredNative.texture,
          blurredReference.texture,
        ),
        last: await extraRow(
          MAX_LOD,
          blurredNative.texture,
          blurredReference.texture,
        ),
      },
      clipped: {
        mip0: await extraRow(
          0,
          clippedNative.texture,
          clippedReference.texture,
        ),
        last: await extraRow(
          MAX_LOD,
          clippedNative.texture,
          clippedReference.texture,
        ),
      },
    };

    return {
      gpu,
      size: result.texture.width,
      maxLod: result.maxLod,
      levels: (result.texture.radianceMips?.length ?? 0) + 1,
      /** What a 64-texel request resolves to — r187's `MIN_SIZE` floor. */
      clampedSize: pmremCaptureSize(64),
      captureSize: CAPTURE_SIZE,
      rows,
      extra,
      uninitialized,
      /** `three/tsl` and `three` export different PMREMGenerator classes. */
      sameClassAsThree: RefPMREMGenerator === ThreePMREMGenerator,
      classic: gpu ? null : classicWebgl(),
    };
  } finally {
    generator.dispose();
    referenceGenerator.dispose();
    native.dispose();
    ref.dispose();
  }
};
document.body.dataset.pmremTsl = "ready";
