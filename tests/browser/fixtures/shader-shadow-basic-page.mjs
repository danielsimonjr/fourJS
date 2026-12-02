import {
  NodeMaterialBuilder,
  shaderBasicPointShadowFilter,
  shaderBasicShadowFilter,
  shaderVSMShadowFilter,
} from "@fourjs/materials";
import { planeGeometry } from "@fourjs/geometry";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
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
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import {
  BasicPointShadowFilter,
  BasicShadowFilter,
  VSMShadowFilter,
  vec3,
  vec4,
} from "three/tsl";
import { expectedShadowBasic } from "./shader-shadow-basic-expected.mjs";

// The planar map stores 0.75 and uses r187's LessEqual compare, so 0.25 is lit
// (1) and 0.9 is shadowed (0); the 0.75 row sits on the inclusive bound. The
// VSM maps below are colour textures holding a mean and a second moment, and
// both renderers run with `reversedDepthBuffer` false.
const STORED_DEPTH = 0.75;
const ORTHO_NEAR = 0.5;
const ORTHO_FAR = 10;
// The mean/stored-depth row is inclusive in r187 (LessEqual), so it checks the
// bound the fixture's other rows straddle.
const PLANAR_ROWS = [0.25, 0.75, 0.9];
const VSM_ROWS = [0.25, 0.5, 0.9];
// A degenerate (0.5, 0.5) map makes `variance = max(1e-7, m2²)` and the
// textbook `m2 - mean²` the same number, and leaves the Chebyshev bound
// indistinguishable from a plain depth ramp. These moments keep variance
// nonzero and mean ≠ second moment, so the two formulas disagree.
const VSM_MEAN = 0.5;
const VSM_SECOND_MOMENT = 0.36;
// The fixture must also drive the branch where r187's variance (m2²) and the
// textbook `m2 − mean²` disagree, and where the Chebyshev term saturates both
// ends of its clamp. These moments do all three: m2² = 0.09 against
// m2 − mean² = 0.05, a reference just past the mean pushes the raw bound above
// 1 (only the clamp returns it to 1), and a reference of 1 pushes it below 0.3
// (only the lower clamp returns it to 0).
const SPREAD_MEAN = 0.5;
const SPREAD_SECOND_MOMENT = 0.3;
// 0.54 sits just past the mean: its raw Chebyshev bound is 1.05, so only the
// upper clamp (not the `max` with the hard shadow) brings it back to 1. 0.8 is
// an interior remap, and 1.0 pushes the raw bound to −0.05 so only the lower
// clamp returns 0.
const SPREAD_ROWS = [0.4, 0.5, 0.54, 0.8, 1.0];

const momentsData = (mean = VSM_MEAN, secondMoment = VSM_SECOND_MOMENT) => {
  const data = new Float32Array(4 * 4 * 4);
  for (let texel = 0; texel < data.length; texel += 4) {
    data[texel] = mean;
    data[texel + 1] = secondMoment;
    data[texel + 3] = 1;
  }
  return data;
};

const depthData = () => {
  const data = new Float32Array(4 * 4 * 4);
  for (let texel = 0; texel < data.length; texel += 4) {
    data[texel] = STORED_DEPTH;
    data[texel + 3] = 1;
  }
  return data;
};

const cubeData = (depths) => {
  const data = new Float32Array(6 * 2 * 2 * 4);
  for (let texel = 0; texel < data.length; texel += 4) {
    const face = Math.floor(texel / 16);
    data[texel] = depths[face] ?? STORED_DEPTH;
    data[texel + 3] = 1;
  }
  return data;
};

// One depth per cube face in r187's +X, −X, +Y, −Y, +Z, −Z order, so a filter
// that samples the wrong axis *or the opposite face of an axis* reads a
// different texel instead of the same constant. The ±X pair is deliberately
// equal: r187's own WebGL and WebGPU builds disagree about which of the two a
// +X direction reads (measured by bisecting each direction's compare flip),
// while +Y/−Y and +Z/−Z agree on both. Keeping the X pair equal makes the whole
// expectation portable between r187's backends. No reference row equals a face
// depth, because the rasterised cube depth does not land bit-exactly on the
// requested value.
const CUBE_FACE_DEPTHS = [0.9, 0.9, 0.4, 0.7, 0.6, 0.3];
const CUBE_ROWS = [
  // +X stores 0.9: lit at 0.5 and 0.55, shadowed above the face depth.
  { direction: [1, 0, 0], dp: 0.5 },
  { direction: [1, 0, 0], dp: 0.95 },
  // +Y (0.4) is shadowed at 0.5 and −Y (0.7) lit, +Z (0.6) lit and −Z (0.3)
  // shadowed — so a sign flip or a wrong axis changes the outcome.
  { direction: [0, 1, 0], dp: 0.5 },
  { direction: [0, -1, 0], dp: 0.5 },
  { direction: [0, 0, 1], dp: 0.5 },
  { direction: [0, 0, -1], dp: 0.5 },
  // Mixed directions where one component dominates, so the expected face is
  // unambiguous rather than sitting on a cube-map edge.
  { direction: [0.8, 0.2, 0.1], dp: 0.55 },
  { direction: [0.1, -0.8, 0.2], dp: 0.55 },
  { direction: [0.1, 0.2, -0.8], dp: 0.55 },
];

/** Packs the float texels as the binary16 byte view an rgba16float source takes. */
const halfBytes = (floats) => {
  const halves = new Uint16Array(floats.length);
  for (let i = 0; i < floats.length; i++)
    halves[i] = T.DataUtils.toHalfFloat(floats[i]);
  return new Uint8Array(halves.buffer);
};

const nativeDataTexture = (data, extra = {}) =>
  new Texture({
    width: 4,
    height: 4,
    format: "rgba32float",
    filter: "nearest",
    colorSpace: "linear",
    role: "data",
    data,
    ...extra,
  });

function nativeMaterial(op, value, textures, direction) {
  const b = new NodeMaterialBuilder();
  const z = b.uniform("z", "float");
  const result =
    op === "BasicShadowFilter"
      ? shaderBasicShadowFilter(b, "shadowMap", b.vec3(0.5, 0.5, z))
      : op === "BasicPointShadowFilter"
        ? shaderBasicPointShadowFilter(
            b,
            "shadowCube",
            b.vec3(...(direction ?? [0, 0, 1])),
            z,
          )
        : shaderVSMShadowFilter(b, "vsmMoments", b.vec3(0.5, 0.5, z));
  b.output.color = b.vec4(result, 0.5, 0.25, 1);
  return { material: b.build({ textures }), uniforms: { z: value } };
}

/** Draws one row's native graph through a surface material and reads the texel. */
async function runNative(native, row) {
  const { material, uniforms } = nativeMaterial(
    row.op,
    row.input,
    row.textures,
    row.direction,
  );
  for (const [name, value] of Object.entries(uniforms))
    material.setUniform(name, value);
  const target = new RenderTarget({
    width: 1,
    height: 1,
    format: "rgba16float",
  });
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
  const geometry = planeGeometry({ width: 2, height: 2 });
  scene.add(new Mesh(geometry, material));
  try {
    native.render(scene, [createFullscreenViewport(camera)], undefined, target);
    return Array.from(new Float32Array(await native.readPixels(target))).slice(
      0,
      4,
    );
  } finally {
    target.dispose();
    geometry.dispose();
    material.dispose();
  }
}

window.shadowBasicProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer: false,
  });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  ref.reversedDepthBuffer = false;
  await ref.init();
  ref.outputColorSpace = T.LinearSRGBColorSpace;
  const nativeMap = nativeDataTexture(depthData());
  const nativeMoments = nativeDataTexture(momentsData());
  const nativeSpreadMoments = nativeDataTexture(
    momentsData(SPREAD_MEAN, SPREAD_SECOND_MOMENT),
  );
  const nativeCube = nativeDataTexture(halfBytes(cubeData(CUBE_FACE_DEPTHS)), {
    width: 2,
    height: 2,
    dimension: "cube",
    format: "rgba16float",
  });
  let mapRT, cubeRT, rt;
  const rows = [];
  const trash = [];
  try {
    // Rasterize the constant stored depth into r187's planar shadow map.
    const depthTexture = new T.DepthTexture(4, 4);
    depthTexture.compareFunction = T.LessEqualCompare;
    depthTexture.magFilter = T.NearestFilter;
    depthTexture.minFilter = T.NearestFilter;
    mapRT = new T.RenderTarget(4, 4, { depthTexture });
    const storedViewZ = STORED_DEPTH * (ORTHO_NEAR - ORTHO_FAR) - ORTHO_NEAR;
    const depthCam = new T.OrthographicCamera(
      -1,
      1,
      1,
      -1,
      ORTHO_NEAR,
      ORTHO_FAR,
    );
    depthCam.position.z = 2;
    const depthScene = new T.Scene();
    const depthCaster = new T.Mesh(
      new T.PlaneGeometry(8, 8),
      new T.MeshBasicNodeMaterial({
        colorWrite: false,
        depthWrite: true,
        side: T.DoubleSide,
      }),
    );
    depthCaster.position.z = 2 + storedViewZ;
    depthScene.add(depthCaster);
    trash.push(depthCaster.geometry, depthCaster.material);
    ref.setRenderTarget(mapRT);
    ref.render(depthScene, depthCam);

    // Rasterize one stored depth per face into r187's shadow cube, so a filter
    // that reads the wrong face reads a different texel.
    const cubeSize = 2;
    const cubeDepth = new T.CubeDepthTexture(cubeSize);
    cubeDepth.compareFunction = T.LessEqualCompare;
    cubeDepth.magFilter = T.NearestFilter;
    cubeDepth.minFilter = T.NearestFilter;
    cubeRT = new T.CubeRenderTarget(cubeSize);
    cubeRT.depthTexture = cubeDepth;
    const faceDirections = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    const faceScene = new T.Scene();
    const faceCaster = new T.Mesh(
      new T.PlaneGeometry(8, 8),
      new T.MeshBasicNodeMaterial({
        colorWrite: false,
        depthWrite: true,
        side: T.DoubleSide,
      }),
    );
    faceScene.add(faceCaster);
    trash.push(faceCaster.geometry, faceCaster.material);
    for (let face = 0; face < 6; face++) {
      const [x, y, z] = faceDirections[face];
      const stored = CUBE_FACE_DEPTHS[face];
      const faceDistance =
        (ORTHO_NEAR * ORTHO_FAR) /
        (ORTHO_FAR - stored * (ORTHO_FAR - ORTHO_NEAR));
      faceCaster.position.set(
        x * faceDistance,
        y * faceDistance,
        z * faceDistance,
      );
      faceCaster.lookAt(0, 0, 0);
      const faceCam = new T.PerspectiveCamera(90, 1, ORTHO_NEAR, ORTHO_FAR);
      faceCam.position.set(0, 0, 0);
      faceCam.up.set(0, y === 0 ? 1 : 0, y === 0 ? 0 : 1);
      faceCam.lookAt(x, y, z);
      faceCam.updateMatrixWorld();
      ref.setRenderTarget(cubeRT, face);
      ref.render(faceScene, faceCam);
    }

    // The VSM moments map is a color texture on both engines.
    const refMoments = new T.DataTexture(
      momentsData(),
      4,
      4,
      T.RGBAFormat,
      T.FloatType,
    );
    refMoments.magFilter = T.NearestFilter;
    refMoments.minFilter = T.NearestFilter;
    refMoments.needsUpdate = true;
    trash.push(refMoments);

    const refSpreadMoments = new T.DataTexture(
      momentsData(SPREAD_MEAN, SPREAD_SECOND_MOMENT),
      4,
      4,
      T.RGBAFormat,
      T.FloatType,
    );
    refSpreadMoments.magFilter = T.NearestFilter;
    refSpreadMoments.minFilter = T.NearestFilter;
    refSpreadMoments.needsUpdate = true;
    trash.push(refSpreadMoments);

    rt = new T.RenderTarget(1, 1, { type: T.HalfFloatType });
    const quadScene = new T.Scene();
    const quadGeometry = new T.PlaneGeometry(2, 2);
    const quad = new T.Mesh(quadGeometry);
    quadScene.add(quad);
    trash.push(quadGeometry);
    const quadCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 5);
    quadCamera.position.z = 2;
    const runReference = async (build) => {
      const mat = new T.MeshBasicNodeMaterial({
        depthTest: false,
        depthWrite: false,
      });
      mat.fragmentNode = vec4(build(), 0.5, 0.25, 1);
      quad.material = mat;
      ref.setRenderTarget(rt);
      ref.render(quadScene, quadCamera);
      const bytes = await ref.readRenderTargetPixelsAsync(rt, 0, 0, 1, 1);
      mat.dispose();
      return [
        T.DataUtils.fromHalfFloat(bytes[0]),
        T.DataUtils.fromHalfFloat(bytes[1]),
        T.DataUtils.fromHalfFloat(bytes[2]),
        T.DataUtils.fromHalfFloat(bytes[3]),
      ];
    };

    const plan = [];
    for (const z of PLANAR_ROWS)
      plan.push({
        kind: "filter",
        op: "BasicShadowFilter",
        input: z,
        textures: { shadowMap: nativeMap },
        reference: () =>
          BasicShadowFilter({
            depthTexture: mapRT.depthTexture,
            shadowCoord: vec3(0.5, 0.5, z),
          }),
      });
    for (const { direction, dp } of CUBE_ROWS)
      plan.push({
        kind: "filter",
        op: "BasicPointShadowFilter",
        input: dp,
        direction,
        textures: { shadowCube: nativeCube },
        reference: () =>
          BasicPointShadowFilter({
            depthTexture: cubeRT.depthTexture,
            bd3D: vec3(...direction),
            dp,
          }),
      });
    for (const z of VSM_ROWS)
      plan.push({
        kind: "filter",
        op: "VSMShadowFilter",
        input: z,
        moments: [VSM_MEAN, VSM_SECOND_MOMENT],
        textures: { vsmMoments: nativeMoments },
        reference: () =>
          VSMShadowFilter({
            depthTexture: refMoments,
            shadowCoord: vec3(0.5, 0.5, z),
          }),
      });
    for (const z of SPREAD_ROWS)
      plan.push({
        kind: "filter",
        op: "VSMShadowFilter",
        input: z,
        moments: [SPREAD_MEAN, SPREAD_SECOND_MOMENT],
        textures: { vsmMoments: nativeSpreadMoments },
        reference: () =>
          VSMShadowFilter({
            depthTexture: refSpreadMoments,
            shadowCoord: vec3(0.5, 0.5, z),
          }),
      });
    for (const row of plan) {
      const actual = await runNative(native, row);
      const reference = await runReference(row.reference);
      rows.push({
        kind: row.kind,
        op: row.op,
        input: row.input,
        direction: row.direction,
        actual,
        reference,
        expected: expectedShadowBasic(row.op, row.input, {
          direction: row.direction,
          moments: row.moments,
        }),
      });
    }
  } finally {
    for (const item of trash) item.dispose();
    nativeMap.dispose();
    nativeMoments.dispose();
    nativeSpreadMoments.dispose();
    nativeCube.dispose();
    mapRT?.dispose();
    cubeRT?.dispose();
    rt?.dispose();
    native.dispose();
    ref.dispose();
  }
  return rows;
};
document.body.dataset.shadowBasic = "ready";
