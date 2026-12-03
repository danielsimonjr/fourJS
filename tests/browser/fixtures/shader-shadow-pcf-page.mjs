/**
 * r187 `PCFShadowFilter` and `PointShadowFilter` against native fourJS helpers.
 *
 * Both filters are five-tap Vogel disks rotated per fragment by interleaved
 * gradient noise, and both are `Fn`s whose inputs r187 reads from the shadow:
 * `radius`, `mapSize`, and — for the point filter — the shadow camera's `near`
 * and `far` plus `bias`. The r187 side binds a real `LightShadow` so those
 * references resolve to the values this fixture expects, and the fourJS side
 * passes the same numbers as shader operands.
 *
 * The main rows are one-pixel-tall readbacks. On r187's WebGL build,
 * `screenCoordinate` counts y downward from the top while fourJS's surface
 * `fragmentPixel` counts y upward from the bottom, and on a one-row target
 * both report `y = 0.5`. A two-row WebGL-only block passes an explicit
 * y-flipped rotation; r187 WebGPU's own multi-row rotation was flaky, so
 * that block stays off the WebGPU project.
 */
import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  interleavedGradientNoise,
  shaderPcfShadowFilter,
  shaderPointShadowFilter,
} from "@fourjs/materials";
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
  Scene,
  createFullscreenViewport,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import { PCFShadowFilter, PointShadowFilter, vec3, vec4 } from "three/tsl";
import {
  CUBE_FACE_DEPTH,
  PCF_MAP_SIZE,
  PCF_SHADOW_UV,
  POINT_DIRECTION,
  expectedPcf,
  expectedPcfRows,
  expectedPointShadow,
} from "./shader-shadow-pcf-expected.mjs";

const CLEAR = [0.05, 0.1, 0.15, 1];
const WIDTH = 4;
const HEIGHT = 1;
const TALL_HEIGHT = 2;
const TALL_MAP_SIZE = [4, 8];
const X_DIRECTION = [0.8, 0.6, 0];
const PLANAR_RADIUS = 1.25;
const POINT_RADIUS = 3;
const POINT_DISTANCE = 1.5;
const POINT_NEAR = 1;
const POINT_FAR = 5;

/** The 4×4 planar map: texel depth 0.25 on even columns, 0.75 on odd. */
const planarData = () => {
  const data = new Float32Array(PCF_MAP_SIZE * PCF_MAP_SIZE * 4);
  for (let texel = 0; texel < data.length; texel += 4) {
    const column = (texel / 4) % PCF_MAP_SIZE;
    data[texel] = column % 2 === 0 ? 0.25 : 0.75;
    data[texel + 3] = 1;
  }
  return data;
};

/** The 4×4 cube map: the same stored depth on all six faces. */
const cubeData = () => {
  const data = new Float32Array(6 * PCF_MAP_SIZE * PCF_MAP_SIZE * 4);
  for (let texel = 0; texel < data.length; texel += 4) {
    data[texel] = CUBE_FACE_DEPTH;
    data[texel + 3] = 1;
  }
  return data;
};

/** Packs float texels as the binary16 bytes an rgba16float source takes. */
const halfBytes = (floats) => {
  const halves = new Uint16Array(floats.length);
  for (let i = 0; i < floats.length; i++)
    halves[i] = T.DataUtils.toHalfFloat(floats[i]);
  return new Uint8Array(halves.buffer);
};

const nativeDepthTexture = (data, extra = {}) =>
  new Texture({
    width: PCF_MAP_SIZE,
    height: PCF_MAP_SIZE,
    format: "rgba16float",
    filter: "nearest",
    colorSpace: "linear",
    role: "data",
    data: halfBytes(data),
    ...extra,
  });

/** The planar row's native graph, drawn through a surface material. */
function nativePlanar(reference, row) {
  const b = new NodeMaterialBuilder();
  const mapSize =
    typeof row.mapSize === "number" || row.mapSize === undefined
      ? (row.mapSize ?? PCF_MAP_SIZE)
      : b.vec2(row.mapSize[0], row.mapSize[1]);
  const filter = shaderPcfShadowFilter(b, {
    depthTexture: "shadowMap",
    shadowCoord: b.vec3(
      PCF_SHADOW_UV[0],
      PCF_SHADOW_UV[1],
      b.uniform("z", "float"),
    ),
    radius: row.radius,
    // A `vec2` map size scales the disk per axis, as r187's `vec2(1) / mapSize`
    // texel size does; the default is the square map's scalar width.
    mapSize,
    ...(row.rotation === undefined ? {} : { rotation: row.rotation }),
  });
  b.output.color = b.vec4(filter, 0.5, 0.25, 1);
  const material = b.build({ textures: { shadowMap: row.texture } });
  material.setUniform("z", reference);
  return material;
}

/**
 * The point row's native graph, drawn through a surface material.
 *
 * The target is four fragments wide, so each column evaluates its own rotation
 * from `fragmentPixel` — the same per-fragment noise r187 reads from
 * `screenCoordinate`, whose `y` matches on this one-row-tall target.
 */
function nativePoint(row) {
  const b = new NodeMaterialBuilder();
  const filter = shaderPointShadowFilter(b, {
    depthTexture: "shadowCube",
    bd3D: b.vec3(...(row.direction ?? POINT_DIRECTION)),
    distance: row.distance,
    radius: row.radius,
    mapSize: PCF_MAP_SIZE,
    near: POINT_NEAR,
    far: POINT_FAR,
  });
  b.output.color = b.vec4(filter, 0.5, 0.25, 1);
  return b.build({ textures: { shadowCube: row.texture } });
}

/** Draws one native material into a float target and reads it back row-major. */
async function drawNative(native, material, width = WIDTH, height = HEIGHT) {
  const target = new RenderTarget({
    width,
    height,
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
    native.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: CLEAR }],
      undefined,
      target,
    );
    const pixels = new Float32Array(await native.readPixels(target));
    const rows = [];
    for (let cell = 0; cell < width * height; cell += 1) {
      const at = cell * 4;
      rows.push([pixels[at], pixels[at + 1], pixels[at + 2], pixels[at + 3]]);
    }
    return rows;
  } finally {
    target.dispose();
    geometry.dispose();
    material.dispose();
  }
}

/** Draws one r187 node chain into a half-float target and reads it row-major. */
async function drawReference(ref, buildNode, width = WIDTH, height = HEIGHT) {
  const rt = new T.RenderTarget(width, height, { type: T.HalfFloatType });
  rt.texture.colorSpace = T.NoColorSpace;
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 5);
  camera.position.z = 2;
  const geometry = new T.PlaneGeometry(2, 2);
  const material = new T.MeshBasicNodeMaterial({
    depthTest: false,
    depthWrite: false,
  });
  material.fragmentNode = vec4(buildNode(), 0.5, 0.25, 1);
  const mesh = new T.Mesh(geometry, material);
  scene.add(mesh);
  try {
    ref.setRenderTarget(rt);
    ref.render(scene, camera);
    const bytes = await ref.readRenderTargetPixelsAsync(
      rt,
      0,
      0,
      width,
      height,
    );
    const rows = [];
    for (let cell = 0; cell < width * height; cell += 1) {
      const at = cell * 4;
      rows.push([
        T.DataUtils.fromHalfFloat(bytes[at]),
        T.DataUtils.fromHalfFloat(bytes[at + 1]),
        T.DataUtils.fromHalfFloat(bytes[at + 2]),
        T.DataUtils.fromHalfFloat(bytes[at + 3]),
      ]);
    }
    return rows;
  } finally {
    geometry.dispose();
    material.dispose();
    rt.dispose();
  }
}

/**
 * The r187 planar row: a `LightShadow` whose `mapSize` and `radius` are the
 * values the fourJS call passes, so `getShadowUniforms` resolves them.
 */
function referenceShadow(radius, mapSize = [PCF_MAP_SIZE, PCF_MAP_SIZE]) {
  const shadow = new T.LightShadow(
    new T.OrthographicCamera(-1, 1, 1, -1, POINT_NEAR, POINT_FAR),
  );
  shadow.mapSize.set(mapSize[0], mapSize[1]);
  shadow.radius = radius;
  return shadow;
}

/** The r187 point row's shadow: a perspective camera supplying near and far. */
function referencePointShadow(radius) {
  const shadow = new T.LightShadow(
    new T.PerspectiveCamera(90, 1, POINT_NEAR, POINT_FAR),
  );
  shadow.mapSize.set(PCF_MAP_SIZE, PCF_MAP_SIZE);
  shadow.radius = radius;
  shadow.bias = 0;
  return shadow;
}

window.shadowPcfProbe = async (gpu) => {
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

  const planarSource = nativeDepthTexture(planarData(), {
    format: "rgba16float",
  });
  const cubeSource = nativeDepthTexture(cubeData(), {
    width: PCF_MAP_SIZE,
    height: PCF_MAP_SIZE,
    dimension: "cube",
  });

  // r187's maps are real depth attachments with the same compare function the
  // fourJS helper models, rasterised face by face for the cube.
  const planarRT = new T.RenderTarget(PCF_MAP_SIZE, PCF_MAP_SIZE);
  const planarDepth = new T.DepthTexture(PCF_MAP_SIZE, PCF_MAP_SIZE);
  planarDepth.compareFunction = T.LessEqualCompare;
  planarDepth.magFilter = planarDepth.minFilter = T.NearestFilter;
  planarRT.depthTexture = planarDepth;

  const cubeSize = PCF_MAP_SIZE;
  const cubeRT = new T.CubeRenderTarget(cubeSize);
  const cubeDepth = new T.CubeDepthTexture(cubeSize);
  cubeDepth.compareFunction = T.LessEqualCompare;
  cubeDepth.magFilter = cubeDepth.minFilter = T.NearestFilter;
  cubeRT.depthTexture = cubeDepth;

  const rows = [];
  const trash = [];
  try {
    // Rasterise the planar map: each of the four columns stores its own depth,
    // so two caster planes per column are not needed — one plane per column,
    // each covering a 1/4-wide strip in clip space, writes the whole map.
    const planarScene = new T.Scene();
    for (let column = 0; column < PCF_MAP_SIZE; column += 1) {
      const stored = column % 2 === 0 ? 0.25 : 0.75;
      const viewZ = stored * (POINT_NEAR - POINT_FAR) - POINT_NEAR;
      const caster = new T.Mesh(
        new T.PlaneGeometry(0.5, 8),
        new T.MeshBasicNodeMaterial({
          colorWrite: false,
          depthWrite: true,
          side: T.DoubleSide,
        }),
      );
      caster.position.set(-1 + (column + 0.5) * 0.5, 0, 2 + viewZ);
      planarScene.add(caster);
      trash.push(caster.geometry, caster.material);
    }
    const planarCamera = new T.OrthographicCamera(
      -1,
      1,
      1,
      -1,
      POINT_NEAR,
      POINT_FAR,
    );
    planarCamera.position.z = 2;
    ref.setRenderTarget(planarRT);
    ref.render(planarScene, planarCamera);

    // Rasterise the cube map, one stored depth per face.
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
    for (let face = 0; face < 6; face += 1) {
      const [x, y, z] = faceDirections[face];
      const stored = CUBE_FACE_DEPTH;
      const faceDistance =
        (POINT_NEAR * POINT_FAR) /
        (POINT_FAR - stored * (POINT_FAR - POINT_NEAR));
      faceCaster.position.set(
        x * faceDistance,
        y * faceDistance,
        z * faceDistance,
      );
      faceCaster.lookAt(0, 0, 0);
      const faceCamera = new T.PerspectiveCamera(90, 1, POINT_NEAR, POINT_FAR);
      faceCamera.position.set(0, 0, 0);
      faceCamera.up.set(0, y === 0 ? 1 : 0, y === 0 ? 0 : 1);
      faceCamera.lookAt(x, y, z);
      faceCamera.updateMatrixWorld();
      ref.setRenderTarget(cubeRT, face);
      ref.render(faceScene, faceCamera);
    }

    const planarShadow = referenceShadow(PLANAR_RADIUS);
    const pointShadow = referencePointShadow(POINT_RADIUS);

    for (const reference of [0.2, 0.5, 0.75, 0.8]) {
      const nativeRows = await drawNative(
        native,
        nativePlanar(reference, {
          radius: PLANAR_RADIUS,
          texture: planarSource,
        }),
      );
      const referenceRows = await drawReference(ref, () =>
        PCFShadowFilter({
          depthTexture: planarRT.depthTexture,
          shadowCoord: vec3(PCF_SHADOW_UV[0], PCF_SHADOW_UV[1], reference),
          shadow: planarShadow,
        }),
      );
      for (let column = 0; column < WIDTH; column += 1) {
        rows.push({
          kind: "planar",
          op: "PCFShadowFilter",
          column,
          radius: PLANAR_RADIUS,
          reference,
          actual: nativeRows[column],
          referencePixels: referenceRows[column],
          expected: expectedPcf(column, reference).result,
        });
      }
    }

    // Radius zero is the plain center compare: the five taps collapse onto one
    // texel, so this row isolates the compare from the disk.
    for (const reference of [0.5, 0.9]) {
      const nativeRows = await drawNative(
        native,
        nativePlanar(reference, { radius: 0, texture: planarSource }),
      );
      const referenceRows = await drawReference(ref, () =>
        PCFShadowFilter({
          depthTexture: planarRT.depthTexture,
          shadowCoord: vec3(PCF_SHADOW_UV[0], PCF_SHADOW_UV[1], reference),
          shadow: referenceShadow(0),
        }),
      );
      for (let column = 0; column < WIDTH; column += 1) {
        rows.push({
          kind: "planar-center",
          op: "PCFShadowFilter",
          column,
          radius: 0,
          reference,
          actual: nativeRows[column],
          referencePixels: referenceRows[column],
          expected: expectedPcf(column, reference, { radius: 0 }).result,
        });
      }
    }

    for (const distance of [1.5, 3, 4]) {
      const material = nativePoint({
        distance,
        radius: 0,
        texture: cubeSource,
      });
      const nativeRows = await drawNative(native, material);
      const referenceRows = await drawReference(ref, () =>
        PointShadowFilter({
          depthTexture: cubeRT.depthTexture,
          bd3D: vec3(...POINT_DIRECTION),
          distance,
          shadow: referencePointShadow(0),
        }),
      );
      for (let column = 0; column < WIDTH; column += 1) {
        rows.push({
          kind: "point-center",
          op: "PointShadowFilter",
          column,
          radius: 0,
          distance,
          actual: nativeRows[column],
          referencePixels: referenceRows[column],
          expected: expectedPointShadow(column, distance, { radius: 0 }).result,
          droppedMaxAbs: expectedPointShadow(column, distance, {
            radius: 0,
            dropMaxAbs: true,
          }).result,
        });
      }
    }

    {
      const material = nativePoint({
        distance: POINT_DISTANCE,
        radius: POINT_RADIUS,
        texture: cubeSource,
      });
      const nativeRows = await drawNative(native, material);
      const referenceRows = await drawReference(ref, () =>
        PointShadowFilter({
          depthTexture: cubeRT.depthTexture,
          bd3D: vec3(...POINT_DIRECTION),
          distance: POINT_DISTANCE,
          shadow: pointShadow,
        }),
      );
      for (let column = 0; column < WIDTH; column += 1) {
        rows.push({
          kind: "point",
          op: "PointShadowFilter",
          column,
          radius: POINT_RADIUS,
          distance: POINT_DISTANCE,
          actual: nativeRows[column],
          referencePixels: referenceRows[column],
          expected: expectedPointShadow(column, POINT_DISTANCE, {
            radius: POINT_RADIUS,
          }).result,
          droppedMaxAbs: expectedPointShadow(column, POINT_DISTANCE, {
            radius: POINT_RADIUS,
            dropMaxAbs: true,
          }).result,
        });
      }
    }

    // A direction whose x dominates crosses with +Y, not +X: the other branch
    // of the tangent-frame axis selection. The existing point rows only ever
    // take the +X branch, because `POINT_DIRECTION`'s z dominates.
    {
      const material = nativePoint({
        direction: X_DIRECTION,
        distance: POINT_DISTANCE,
        radius: POINT_RADIUS,
        texture: cubeSource,
      });
      const nativeRows = await drawNative(native, material);
      const referenceRows = await drawReference(ref, () =>
        PointShadowFilter({
          depthTexture: cubeRT.depthTexture,
          bd3D: vec3(...X_DIRECTION),
          distance: POINT_DISTANCE,
          shadow: pointShadow,
        }),
      );
      for (let column = 0; column < WIDTH; column += 1) {
        rows.push({
          kind: "point-x",
          op: "PointShadowFilter",
          column,
          radius: POINT_RADIUS,
          distance: POINT_DISTANCE,
          actual: nativeRows[column],
          referencePixels: referenceRows[column],
          expected: expectedPointShadow(column, POINT_DISTANCE, {
            radius: POINT_RADIUS,
            direction: X_DIRECTION,
          }).result,
          droppedMaxAbs: expectedPointShadow(column, POINT_DISTANCE, {
            radius: POINT_RADIUS,
            direction: X_DIRECTION,
            dropMaxAbs: true,
          }).result,
        });
      }
    }

    // Two rows tall: on r187's WebGL build `screenCoordinate` measures y
    // downward from the top of the target, while fourJS's surface
    // `fragmentPixel` measures it upward — so the default rotations only
    // agree on a one-row target. The fourJS side therefore passes the flipped
    // rotation the helper's docs prescribe, and every row must still land on
    // r187's texel.
    //
    // This block runs on the WebGL project only. On the WebGPU backend
    // r187's own multi-row rotation was observed flipping between page loads
    // — one load agreed with the fourJS flip, the next read the rows
    // swapped — so a taller-target gate there would be flaky through no
    // fault of the fourJS helper. The one-row rows above stay on both
    // backends, where every side is stable.
    if (!gpu) {
      const b = new NodeMaterialBuilder();
      const pixel = b.fragmentPixel();
      const flipped = b.vec2(
        pixel.swizzle("x"),
        b.constant(TALL_HEIGHT).subtract(pixel.swizzle("y")),
      );
      const filter = shaderPcfShadowFilter(b, {
        depthTexture: "shadowMap",
        shadowCoord: b.vec3(
          PCF_SHADOW_UV[0],
          PCF_SHADOW_UV[1],
          b.uniform("z", "float"),
        ),
        radius: PLANAR_RADIUS,
        mapSize: PCF_MAP_SIZE,
        rotation: interleavedGradientNoise(flipped).multiply(2 * Math.PI),
      });
      b.output.color = b.vec4(filter, 0.5, 0.25, 1);
      const material = b.build({ textures: { shadowMap: planarSource } });
      material.setUniform("z", 0.5);
      const nativeRows = await drawNative(native, material, WIDTH, TALL_HEIGHT);
      const referenceRows = await drawReference(
        ref,
        () =>
          PCFShadowFilter({
            depthTexture: planarRT.depthTexture,
            shadowCoord: vec3(PCF_SHADOW_UV[0], PCF_SHADOW_UV[1], 0.5),
            shadow: referenceShadow(PLANAR_RADIUS),
          }),
        WIDTH,
        TALL_HEIGHT,
      );
      for (let row = 0; row < TALL_HEIGHT; row += 1) {
        for (let column = 0; column < WIDTH; column += 1) {
          // Readbacks are bottom-row first; r187's rotation y counts down
          // from the top, so the bottom readback row rotates with y = 1.5.
          const cell = row * WIDTH + column;
          rows.push({
            kind: "planar-tall",
            op: "PCFShadowFilter",
            column,
            row,
            radius: PLANAR_RADIUS,
            reference: 0.5,
            actual: nativeRows[cell],
            referencePixels: referenceRows[cell],
            expected: expectedPcf(column, 0.5, {
              y: TALL_HEIGHT - 0.5 - row,
            }).result,
          });
        }
      }
    }

    // A non-square shadow map (4 wide, 8 tall) whose depth depends on the row:
    // r187 scales the disk per axis, `radius · vec2(1) / mapSize`, so the y
    // offsets step by `radius / 8` texels. The fourJS side passes the map size
    // as a `vec2` for the same per-axis scaling; a scalar map size would step
    // the y offsets by `radius / 4` texels and land on different rows.
    {
      const tallData = new Float32Array(
        TALL_MAP_SIZE[0] * TALL_MAP_SIZE[1] * 4,
      );
      for (let texel = 0; texel < tallData.length; texel += 4) {
        const ty = Math.floor(texel / 4 / TALL_MAP_SIZE[0]);
        tallData[texel] = ty % 2 === 0 ? 0.25 : 0.75;
        tallData[texel + 3] = 1;
      }
      const tallSource = nativeDepthTexture(tallData, {
        height: TALL_MAP_SIZE[1],
      });
      const tallRT = new T.RenderTarget(TALL_MAP_SIZE[0], TALL_MAP_SIZE[1]);
      const tallDepth = new T.DepthTexture(TALL_MAP_SIZE[0], TALL_MAP_SIZE[1]);
      tallDepth.compareFunction = T.LessEqualCompare;
      tallDepth.magFilter = tallDepth.minFilter = T.NearestFilter;
      tallRT.depthTexture = tallDepth;
      try {
        const tallScene = new T.Scene();
        for (let ty = 0; ty < TALL_MAP_SIZE[1]; ty += 1) {
          const stored = ty % 2 === 0 ? 0.25 : 0.75;
          const viewZ = stored * (POINT_NEAR - POINT_FAR) - POINT_NEAR;
          const caster = new T.Mesh(
            new T.PlaneGeometry(8, 2 / TALL_MAP_SIZE[1]),
            new T.MeshBasicNodeMaterial({
              colorWrite: false,
              depthWrite: true,
              side: T.DoubleSide,
            }),
          );
          // r187 rasterizes its depth attachments top-down: texture v = 0 is
          // the clip-space top, while the CPU-authored data texture the fourJS
          // side samples stores row 0 at v = 0. Placing each logical row's
          // caster in inverted clip order makes the two maps hold the same
          // logical depths, which the square map's column-only depths never
          // had to distinguish.
          const renderRow = TALL_MAP_SIZE[1] - 1 - ty;
          caster.position.set(
            0,
            -1 + (renderRow + 0.5) * (2 / TALL_MAP_SIZE[1]),
            2 + viewZ,
          );
          tallScene.add(caster);
          trash.push(caster.geometry, caster.material);
        }
        const tallCamera = new T.OrthographicCamera(
          -1,
          1,
          1,
          -1,
          POINT_NEAR,
          POINT_FAR,
        );
        tallCamera.position.z = 2;
        ref.setRenderTarget(tallRT);
        ref.render(tallScene, tallCamera);

        const tallShadow = referenceShadow(PLANAR_RADIUS, TALL_MAP_SIZE);
        for (const reference of [0.3, 0.6]) {
          const material = nativePlanar(reference, {
            radius: PLANAR_RADIUS,
            mapSize: TALL_MAP_SIZE,
            texture: tallSource,
          });
          const nativeRows = await drawNative(native, material);
          const referenceRows = await drawReference(ref, () =>
            PCFShadowFilter({
              depthTexture: tallRT.depthTexture,
              shadowCoord: vec3(PCF_SHADOW_UV[0], PCF_SHADOW_UV[1], reference),
              shadow: tallShadow,
            }),
          );
          for (let column = 0; column < WIDTH; column += 1) {
            const expected = expectedPcfRows(column, reference, {
              radius: PLANAR_RADIUS,
              mapSize: TALL_MAP_SIZE,
              rowDepth: (tx, ty) => (ty % 2 === 0 ? 0.25 : 0.75),
            }).result;
            // The scalar texel a one-number map size would produce: a
            // different row kernel, so the per-axis row is load-bearing.
            const scalarExpected = expectedPcfRows(column, reference, {
              radius: PLANAR_RADIUS,
              mapSize: [TALL_MAP_SIZE[0], TALL_MAP_SIZE[0]],
              rowDepth: (tx, ty) => (ty % 2 === 0 ? 0.25 : 0.75),
            }).result;
            rows.push({
              kind: "planar-nonsquare",
              op: "PCFShadowFilter",
              column,
              radius: PLANAR_RADIUS,
              reference,
              actual: nativeRows[column],
              referencePixels: referenceRows[column],
              expected,
              scalarExpected,
            });
          }
        }
      } finally {
        tallSource.dispose();
        tallRT.dispose();
      }
    }
  } finally {
    for (const item of trash) item.dispose();
    planarSource.dispose();
    cubeSource.dispose();
    planarRT.dispose();
    cubeRT.dispose();
    native.dispose();
    ref.dispose();
  }
  return rows;
};
document.body.dataset.shadowPcf = "ready";
