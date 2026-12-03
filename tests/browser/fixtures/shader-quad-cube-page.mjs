import { Vector3 } from "@fourjs/math";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  CubeCamera,
  CubeRenderTarget,
  QuadMesh,
  Renderable,
  RenderTarget,
  Texture,
  setCubeBackground,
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
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import * as THREE from "three";
import {
  CubeRenderTarget as RefCubeRenderTarget,
  QuadMesh as RefQuadMesh,
  positionWorld,
  uv,
  vec4,
} from "three/tsl";
import { CLEAR, CUBE_FACE_COLORS } from "./shader-quad-cube-expected.mjs";

/**
 * The r187 `three/tsl` `QuadMesh` and `CubeRenderTarget` comparisons (#1398a).
 *
 * Both probes draw the same authored scene through fourJS's native classes
 * (`packages/render/src/shader-quad-cube.ts`) and through the named `three/tsl`
 * imports, into half-float targets, and return full small dumps the check file
 * samples at its declared texels.
 *
 * Readback row order differs by engine and backend (the #1394b finding): fourJS
 * `readPixels` is bottom-up on both backends, r187's `readRenderTargetPixelsAsync`
 * is bottom-up on its WebGL backend and top-down on its WebGPU backend. The
 * dumps are stored as each engine returned them; the check indexes each side
 * with its own order so both sides of a row are the same image texel.
 */

/** Face colors in GL cube face order: +X, −X, +Y, −Y, +Z, −Z. */
const FACE_COLORS = CUBE_FACE_COLORS;

/** The quad material both engines compare: color = (uv.x, uv.y, 0.25, 1). */
function nativeQuadMaterial() {
  const b = new NodeMaterialBuilder();
  const uvAttr = b.uv();
  b.output.color = b.vec4(uvAttr.swizzle("x"), uvAttr.swizzle("y"), 0.25, 1);
  const material = b.build();
  material.side = "double";
  return material;
}

/**
 * Six planes forming a box interior around the origin; plane `i` is the GL
 * cube face `i` hemisphere and carries `FACE_COLORS[i]`. The planes are
 * double-sided because the capture cameras sit inside the box.
 */
function nativeCubeScene() {
  const scene = new Scene();
  const size = 10,
    distance = 2;
  const placements = [
    {
      axis: new Vector3(0, 1, 0),
      angle: Math.PI / 2,
      position: [distance, 0, 0],
    },
    {
      axis: new Vector3(0, 1, 0),
      angle: -Math.PI / 2,
      position: [-distance, 0, 0],
    },
    {
      axis: new Vector3(1, 0, 0),
      angle: -Math.PI / 2,
      position: [0, distance, 0],
    },
    {
      axis: new Vector3(1, 0, 0),
      angle: Math.PI / 2,
      position: [0, -distance, 0],
    },
    { axis: new Vector3(0, 1, 0), angle: Math.PI, position: [0, 0, distance] },
    { axis: new Vector3(0, 1, 0), angle: 0, position: [0, 0, -distance] },
  ];
  const geometry = planeGeometry({ width: size, height: size });
  for (const [i, placement] of placements.entries()) {
    const b = new NodeMaterialBuilder();
    b.output.color = b.vec4(...FACE_COLORS[i]);
    const material = b.build();
    material.side = "double";
    const plane = new Renderable(geometry, material);
    plane.transform.position.set(...placement.position);
    plane.rotation.setFromAxisAngle(placement.axis, placement.angle);
    scene.add(plane);
  }
  return scene;
}

function refQuadMaterial() {
  const material = new T.MeshBasicNodeMaterial({ side: T.DoubleSide });
  material.fragmentNode = vec4(uv().x, uv().y, 0.25, 1);
  return material;
}

/** The r187 twin of `nativeCubeScene`: same planes, same colors, same order. */
function refCubeScene() {
  const scene = new T.Scene();
  const geometry = new T.PlaneGeometry(10, 10);
  const placements = [
    { rot: [0, Math.PI / 2, 0], position: [2, 0, 0] },
    { rot: [0, -Math.PI / 2, 0], position: [-2, 0, 0] },
    { rot: [-Math.PI / 2, 0, 0], position: [0, 2, 0] },
    { rot: [Math.PI / 2, 0, 0], position: [0, -2, 0] },
    { rot: [0, Math.PI, 0], position: [0, 0, 2] },
    { rot: [0, 0, 0], position: [0, 0, -2] },
  ];
  for (const [i, placement] of placements.entries()) {
    const material = new T.MeshBasicNodeMaterial({ side: T.DoubleSide });
    material.color = new T.Color(...FACE_COLORS[i]);
    const plane = new T.Mesh(geometry, material);
    plane.rotation.set(...placement.rot);
    plane.position.set(...placement.position);
    scene.add(plane);
  }
  return scene;
}

const QUAD_SIZE = 4;

async function quadRows(native, ref, gpu) {
  const target = new RenderTarget({
    width: QUAD_SIZE,
    height: QUAD_SIZE,
    format: "rgba16float",
  });
  const rt = new T.RenderTarget(QUAD_SIZE, QUAD_SIZE, {
    type: T.HalfFloatType,
  });
  try {
    const quad = new QuadMesh(nativeQuadMaterial());
    quad.render(native, target);
    const nativeTexels = Array.from(
      new Float32Array(await native.readPixels(target)),
    );
    const refQuad = new RefQuadMesh(refQuadMaterial());
    ref.setRenderTarget(rt);
    refQuad.render(ref);
    const bytes = await ref.readRenderTargetPixelsAsync(
      rt,
      0,
      0,
      QUAD_SIZE,
      QUAD_SIZE,
    );
    const refTexels = [];
    for (let i = 0; i < QUAD_SIZE * QUAD_SIZE; i++)
      refTexels.push([
        T.DataUtils.fromHalfFloat(bytes[i * 4]),
        T.DataUtils.fromHalfFloat(bytes[i * 4 + 1]),
        T.DataUtils.fromHalfFloat(bytes[i * 4 + 2]),
        T.DataUtils.fromHalfFloat(bytes[i * 4 + 3]),
      ]);
    return { gpu, nativeTexels, refTexels };
  } finally {
    target.dispose();
    rt.dispose();
  }
}

const CUBE_SIZE = 4;

async function cubeRows(native, ref, gpu) {
  const scene = nativeCubeScene();
  const cube = new CubeRenderTarget(CUBE_SIZE, { format: "rgba16float" });
  const refScene = refCubeScene();
  const refCube = new RefCubeRenderTarget(CUBE_SIZE, {
    type: T.HalfFloatType,
  });
  const refCamera = new T.CubeCamera(0.1, 100, refCube);
  try {
    const atlas = new Float32Array(await cube.capture(native, scene));
    // fourJS face dumps: face i's cell of the atlas, rows bottom-to-top.
    const nativeFaces = [];
    for (let face = 0; face < 6; face++) {
      const column = face % 3,
        row = Math.floor(face / 3),
        faceTexels = [];
      for (let ty = 0; ty < CUBE_SIZE; ty++)
        for (let tx = 0; tx < CUBE_SIZE; tx++) {
          const index =
            ((row * CUBE_SIZE + ty) * (3 * CUBE_SIZE) +
              column * CUBE_SIZE +
              tx) *
            4;
          faceTexels.push(Array.from(atlas.slice(index, index + 4)));
        }
      nativeFaces.push(faceTexels);
    }
    refCamera.update(ref, refScene);
    const refFaces = [];
    for (let face = 0; face < 6; face++) {
      const bytes = await ref.readRenderTargetPixelsAsync(
        refCube,
        0,
        0,
        CUBE_SIZE,
        CUBE_SIZE,
        0,
        face,
      );
      const decoded = [];
      for (let i = 0; i < CUBE_SIZE * CUBE_SIZE; i++)
        decoded.push([
          T.DataUtils.fromHalfFloat(bytes[i * 4]),
          T.DataUtils.fromHalfFloat(bytes[i * 4 + 1]),
          T.DataUtils.fromHalfFloat(bytes[i * 4 + 2]),
          T.DataUtils.fromHalfFloat(bytes[i * 4 + 3]),
        ]);
      const faceTexels = [];
      for (let py = 0; py < CUBE_SIZE; py++)
        for (let px = 0; px < CUBE_SIZE; px++)
          faceTexels.push(
            decoded[(gpu ? CUBE_SIZE - 1 - py : py) * CUBE_SIZE + px],
          );
      refFaces.push(faceTexels);
    }
    return { gpu, nativeFaces, refFaces };
  } finally {
    cube.dispose();
  }
}

/**
 * The `QuadMesh` comparison at an arbitrary target size, returned as a plain
 * `(px, py from the bottom)` image-space texel grid for both engines.
 *
 * The PR's own row is `4 × 4`; a fullscreen triangle is not square, so a
 * non-square target is the case where a `u`/`v` swap or a `size`-for-`width`
 * substitution still passes 4×4 and fails 8×3. `readPixels` rows are
 * bottom-up on both fourJS backends and r187's are bottom-up on WebGL and
 * top-down on WebGPU, so the r187 dump is normalised here into the same
 * bottom-up order the check file samples.
 */
async function quadRowsAt(native, ref, gpu, width, height) {
  const target = new RenderTarget({ width, height, format: "rgba16float" });
  const rt = new T.RenderTarget(width, height, { type: T.HalfFloatType });
  try {
    new QuadMesh(nativeQuadMaterial()).render(native, target);
    const nativeTexels = Array.from(
      new Float32Array(await native.readPixels(target)),
    ).map((value) => Number(value.toFixed(4)));
    ref.setRenderTarget(rt);
    new RefQuadMesh(refQuadMaterial()).render(ref);
    const bytes = await ref.readRenderTargetPixelsAsync(
      rt,
      0,
      0,
      width,
      height,
    );
    const decoded = [];
    for (let i = 0; i < width * height; i++)
      decoded.push(
        [0, 1, 2, 3].map((channel) =>
          Number(T.DataUtils.fromHalfFloat(bytes[i * 4 + channel]).toFixed(4)),
        ),
      );
    const refTexels = [];
    for (let py = 0; py < height; py++)
      for (let px = 0; px < width; px++)
        refTexels.push(...decoded[(gpu ? height - 1 - py : py) * width + px]);
    return { width, height, nativeTexels, refTexels };
  } finally {
    target.dispose();
    rt.dispose();
  }
}

/**
 * A box interior whose faces are *not* solid: every face carries the same
 * world-space ramp `((x + 2) / 4, (y + 2) / 4, (z + 2) / 4, 1)`, so a face
 * rolled, mirrored or transposed within itself changes the sampled texel
 * while a solid face would not. The six planes are the same box the PR
 * captures; only the material differs.
 */
function nativePatternCubeScene() {
  const scene = new Scene();
  const size = 10,
    distance = 2;
  const placements = [
    {
      axis: new Vector3(0, 1, 0),
      angle: Math.PI / 2,
      position: [distance, 0, 0],
    },
    {
      axis: new Vector3(0, 1, 0),
      angle: -Math.PI / 2,
      position: [-distance, 0, 0],
    },
    {
      axis: new Vector3(1, 0, 0),
      angle: -Math.PI / 2,
      position: [0, distance, 0],
    },
    {
      axis: new Vector3(1, 0, 0),
      angle: Math.PI / 2,
      position: [0, -distance, 0],
    },
    { axis: new Vector3(0, 1, 0), angle: Math.PI, position: [0, 0, distance] },
    { axis: new Vector3(0, 1, 0), angle: 0, position: [0, 0, -distance] },
  ];
  const geometry = planeGeometry({ width: size, height: size });
  for (const placement of placements) {
    const b = new NodeMaterialBuilder();
    const world = b
      .modelMatrix()
      .multiply(b.vec4(b.attribute("position"), 1))
      .swizzle("xyz");
    b.output.color = b.vec4(
      world.swizzle("x").add(2).multiply(0.25),
      world.swizzle("y").add(2).multiply(0.25),
      world.swizzle("z").add(2).multiply(0.25),
      1,
    );
    const material = b.build();
    material.side = "double";
    const plane = new Renderable(geometry, material);
    plane.transform.position.set(...placement.position);
    plane.rotation.setFromAxisAngle(placement.axis, placement.angle);
    scene.add(plane);
  }
  return scene;
}

/** The r187 twin of {@link nativePatternCubeScene}: same planes, same ramp. */
function refPatternCubeScene() {
  const scene = new T.Scene();
  const geometry = new T.PlaneGeometry(10, 10);
  const placements = [
    { rot: [0, Math.PI / 2, 0], position: [2, 0, 0] },
    { rot: [0, -Math.PI / 2, 0], position: [-2, 0, 0] },
    { rot: [-Math.PI / 2, 0, 0], position: [0, 2, 0] },
    { rot: [Math.PI / 2, 0, 0], position: [0, -2, 0] },
    { rot: [0, Math.PI, 0], position: [0, 0, 2] },
    { rot: [0, 0, 0], position: [0, 0, -2] },
  ];
  for (const placement of placements) {
    const material = new T.MeshBasicNodeMaterial({ side: T.DoubleSide });
    material.fragmentNode = vec4(
      positionWorld.x.add(2).mul(0.25),
      positionWorld.y.add(2).mul(0.25),
      positionWorld.z.add(2).mul(0.25),
      1,
    );
    const plane = new T.Mesh(geometry, material);
    plane.rotation.set(...placement.rot);
    plane.position.set(...placement.position);
    scene.add(plane);
  }
  return scene;
}

/**
 * Both engines' face dumps for the patterned box, in image space: face `f`,
 * `(px, py from the bottom)`, so the check file can evaluate its CPU oracle
 * the same way for fourJS and r187.
 */
async function patternCubeRows(native, ref, gpu, size) {
  const cube = new CubeRenderTarget(size, { format: "rgba16float" });
  const refCube = new RefCubeRenderTarget(size, { type: T.HalfFloatType });
  const refCamera = new T.CubeCamera(0.1, 100, refCube);
  try {
    const atlas = new Float32Array(
      await cube.capture(native, nativePatternCubeScene()),
    );
    const nativeFaces = [];
    for (let face = 0; face < 6; face++) {
      const column = face % 3,
        row = Math.floor(face / 3),
        faceTexels = [];
      for (let py = 0; py < size; py++)
        for (let px = 0; px < size; px++) {
          const index =
            ((row * size + py) * (3 * size) + column * size + px) * 4;
          faceTexels.push(
            Array.from(atlas.slice(index, index + 4), (value) =>
              Number(value.toFixed(4)),
            ),
          );
        }
      nativeFaces.push(faceTexels);
    }
    refCamera.update(ref, refPatternCubeScene());
    const refFaces = [];
    for (let face = 0; face < 6; face++) {
      const bytes = await ref.readRenderTargetPixelsAsync(
        refCube,
        0,
        0,
        size,
        size,
        0,
        face,
      );
      const decoded = [];
      for (let i = 0; i < size * size; i++)
        decoded.push(
          [0, 1, 2, 3].map((channel) =>
            Number(
              T.DataUtils.fromHalfFloat(bytes[i * 4 + channel]).toFixed(4),
            ),
          ),
        );
      const faceTexels = [];
      for (let py = 0; py < size; py++)
        for (let px = 0; px < size; px++)
          faceTexels.push(decoded[(gpu ? size - 1 - py : py) * size + px]);
      refFaces.push(faceTexels);
    }
    return { size, nativeFaces, refFaces };
  } finally {
    cube.dispose();
  }
}

/**
 * The same authored cube sampled twice, through fourJS's `CubeCamera` — the
 * established class whose layout the engine's samplers and the cube-background
 * tests already rely on — and through the new `CubeRenderTarget`. Capturing a
 * cube that is *already* the environment is the tightest orientation invariant
 * available: if both classes publish the same layout, re-capturing an authored
 * cube must return that cube, and anything else is a layout difference the
 * solid-face comparison in the PR cannot see.
 */
async function roundTripRows(native, size) {
  const bytes = new Uint8Array(6 * size * size * 4);
  for (let face = 0; face < 6; face++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const index = ((face * size + y) * size + x) * 4;
        bytes.set(
          [
            Math.round((x / (size - 1)) * 255),
            Math.round((y / (size - 1)) * 255),
            face * 40 + 10,
            255,
          ],
          index,
        );
      }
  const sky = new Texture({
    width: size,
    height: size,
    dimension: "cube",
    filter: "nearest",
    colorSpace: "linear",
    data: bytes,
  });
  const rig = new CubeCamera({ size, far: 100 });
  const target = new CubeRenderTarget(size);
  try {
    const source = new Scene();
    setCubeBackground(source, sky);
    await rig.update(native, source);
    await target.capture(native, source);
    return {
      size,
      authored: Array.from(bytes),
      rig: Array.from(rig.texture.data ?? []),
      target: Array.from(target.texture.data ?? []),
    };
  } finally {
    rig.dispose();
    target.dispose();
    sky.dispose();
  }
}

/**
 * What r187's own `WebGLRenderer` does with a `three/tsl` `QuadMesh`.
 *
 * The plan requires this to be *asserted*, not skipped or silently replaced:
 * `QuadMesh` is documented for `WebGPURenderer`, and the PR's chromium spec
 * runs the r187 side through `WebGPURenderer({ forceWebGL: true })` — a
 * WebGPU-class renderer on a WebGL context — which is not the classic
 * `WebGLRenderer`. If `QuadMesh.render` throws or leaves the target at the
 * clear colour on the classic renderer, that is what the ledger must say.
 */
async function classicWebglRows() {
  const size = QUAD_SIZE;
  const renderer = new THREE.WebGLRenderer({
    canvas: document.createElement("canvas"),
  });
  const target = new THREE.WebGLRenderTarget(size, size, {
    type: THREE.HalfFloatType,
  });
  try {
    const result = {
      isWebGLRenderer: renderer.isWebGLRenderer === true,
      threw: false,
      message: "",
      texels: null,
    };
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x0d1a26, 1);
    renderer.clear(true, true, true);
    try {
      new RefQuadMesh(refQuadMaterial()).render(renderer);
    } catch (error) {
      result.threw = true;
      result.message = String(error && error.message ? error.message : error);
    }
    const buffer = new Uint16Array(size * size * 4);
    renderer.readRenderTargetPixels(target, 0, 0, size, size, buffer);
    result.texels = [];
    for (let i = 0; i < size * size; i++)
      result.texels.push(
        Array.from(buffer.slice(i * 4, i * 4 + 4), (value) =>
          Number(THREE.DataUtils.fromHalfFloat(value).toFixed(4)),
        ),
      );
    return result;
  } finally {
    target.dispose();
    renderer.dispose();
  }
}

window.quadCubeProbe = async (gpu) => {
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
  try {
    const shapes = {};
    for (const [name, [width, height]] of Object.entries({
      square4: [4, 4],
      unit1: [1, 1],
      square2: [2, 2],
      square3: [3, 3],
      square6: [6, 6],
      wide: [8, 3],
      tall: [3, 8],
      odd: [5, 2],
    }))
      shapes[name] = await quadRowsAt(native, ref, gpu, width, height);
    return {
      quad: await quadRows(native, ref, gpu),
      cube: await cubeRows(native, ref, gpu),
      shapes,
      patterns: {
        cube: await patternCubeRows(native, ref, gpu, CUBE_SIZE),
        cube3: await patternCubeRows(native, ref, gpu, 3),
      },
      roundTrip: await roundTripRows(native, CUBE_SIZE),
      classic: await classicWebglRows(),
    };
  } finally {
    native.dispose();
    ref.dispose();
  }
};
document.body.dataset.quadCube = "ready";
