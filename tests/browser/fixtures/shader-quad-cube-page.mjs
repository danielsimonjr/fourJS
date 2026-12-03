import { Vector3 } from "@fourjs/math";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  CubeRenderTarget,
  QuadMesh,
  Renderable,
  RenderTarget,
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
import {
  CubeRenderTarget as RefCubeRenderTarget,
  QuadMesh as RefQuadMesh,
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
      const faceTexels = [];
      for (let i = 0; i < CUBE_SIZE * CUBE_SIZE; i++)
        faceTexels.push([
          T.DataUtils.fromHalfFloat(bytes[i * 4]),
          T.DataUtils.fromHalfFloat(bytes[i * 4 + 1]),
          T.DataUtils.fromHalfFloat(bytes[i * 4 + 2]),
          T.DataUtils.fromHalfFloat(bytes[i * 4 + 3]),
        ]);
      refFaces.push(faceTexels);
    }
    return { gpu, nativeFaces, refFaces };
  } finally {
    cube.dispose();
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
    return {
      quad: await quadRows(native, ref, gpu),
      cube: await cubeRows(native, ref, gpu),
    };
  } finally {
    native.dispose();
    ref.dispose();
  }
};
document.body.dataset.quadCube = "ready";
