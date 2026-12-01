import { Vector3 } from "@fourjs/math";
import { createConeTracer } from "three/addons/lighting/vxgi/VXGIConeTracer.js";
import * as T from "three/webgpu";
import { float, vec3, vec4, Fn, texture3D } from "three/tsl";
import { vxgiIrradiance } from "three/addons/lighting/vxgi/VXGIIrradiance.js";
import { VoxelConeTracer } from "@fourjs/render";

/** Identical world fields for the CPU light mapper and r187's fragment-shader cone gather. */
export function voxelFixture() {
  const n = 8,
    min = [-2, -2, -1],
    voxelSize = 0.5;
  const textures = [];
  function field(make) {
    const bytes = new Uint8Array(4 * n * n * n);
    for (let z = 0; z < n; z++)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++)
          bytes.set(make(x, y, z), 4 * (x + n * (y + n * z)));
    const tex = new T.Data3DTexture(bytes, n, n, n);
    tex.format = T.RGBAFormat;
    tex.minFilter = tex.magFilter = T.LinearFilter;
    tex.needsUpdate = true;
    textures.push(tex);
    return {
      levels: [
        {
          width: n,
          height: n,
          depth: n,
          data: Float32Array.from(bytes, (v) => v / 255),
        },
      ],
      node: texture3D(tex),
    };
  }
  const opacity = field((x, y, z) => [
    105 + x * 4,
    100 + 3 * y,
    125 + 2 * z,
    255,
  ]);
  const radiance = field((x, y, z) => [
    50 + x * 12,
    35 + y * 15,
    50 + z * 8,
    205,
  ]);
  const tracer = new VoxelConeTracer({
    boundsMin: min,
    voxelSize,
    opacity: opacity.levels,
    radiance: radiance.levels,
  });
  const native = tracer.irradianceSampler(4, 5);
  const volume = {
    opacityNode: opacity.node,
    radianceNode: radiance.node,
    boundsMinNode: vec3(...min),
    volumeSizeNode: vec3(n * voxelSize),
    voxelSizeNode: float(voxelSize),
    maxLevelNode: float(0),
    traceDistanceNode: float(5),
    stepScale: float(0.5),
  };
  const reference = vxgiIrradiance(volume, { coneCount: 4 });
  return {
    tracer,
    volume,
    native,
    reference,
    dispose: () => textures.forEach((t) => t.dispose()),
  };
}

/** Renders the production TSL cone kernel in isolation to check its signed mip blocks and AO. */
export async function compareVoxelCones(renderer) {
  const textures = [];
  function field(width, height, depth, make) {
    const bytes = new Uint8Array(width * height * depth * 4);
    for (let i = 0; i < bytes.length / 4; i++)
      bytes.set(make(i % width), i * 4);
    const texture = new T.Data3DTexture(bytes, width, height, depth);
    texture.format = T.RGBAFormat;
    texture.magFilter = T.LinearFilter;
    // Opacity is spatially constant at both levels; the directional texture is already
    // the authored level-one six-block atlas. All three bindings need only one image.
    texture.minFilter = T.LinearFilter;
    texture.needsUpdate = true;
    textures.push(texture);
    return {
      width,
      height,
      depth,
      data: Float32Array.from(bytes, (b) => b / 255),
      node: texture3D(texture),
    };
  }
  const op = () => [80, 110, 170, 255],
    rad = () => [115, 30, 40, 240];
  const opacity = field(4, 4, 4, op),
    coarse = field(2, 2, 2, op),
    radiance = field(4, 4, 4, rad);
  const directional = field(12, 2, 2, (x) => [
    25 + Math.floor(x / 2) * 24,
    135 - Math.floor(x / 2) * 15,
    35 + Math.floor(x / 2) * 8,
    220,
  ]);
  const volume = {
    boundsMin: [0, 0, 0],
    voxelSize: 1,
    opacity: [opacity, coarse],
    radiance: [radiance],
    directionalRadiance: [directional],
  };
  const native = new VoxelConeTracer(volume);
  const trace = createConeTracer(
    {
      opacityNode: opacity.node,
      boundsMinNode: vec3(0),
      volumeSizeNode: vec3(4),
      voxelSizeNode: float(1),
      maxLevelNode: float(1),
      stepScale: float(0.5),
      directionalWidthNode: float(2),
    },
    { radianceNode: radiance.node, directionalNode: directional.node },
  );
  const c = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 2),
    g = new T.PlaneGeometry(2, 2),
    m = new T.MeshBasicNodeMaterial();
  const scene = new T.Scene().add(new T.Mesh(g, m));
  c.position.z = 1;
  const target = new T.RenderTarget(1, 1),
    previous = renderer.getRenderTarget();
  let error = 0;
  const outputs = [];
  try {
    renderer.setRenderTarget(target);
    for (const [point, dir, angle, distance] of [
      [[-1, 2, 2], [1, 0, 0], 0, 10],
      [[-1, 2, 2], [1, 0, 0], 0.7, 10],
      [[5, 2, 2], [-1, 0, 0], 1, 10],
      [[2, -1, 2], [0, 1, 0], 1, 10],
      [[2, 5, 2], [0, -1, 0], 1, 10],
      [[2, 2, -1], [0, 0, 1], 1, 10],
      [[2, 2, 5], [0, 0, -1], 1, 10],
      [[0, 0, 0], [1, 0.5, 0.25], 0.75, 2.8],
      [[-1, 6, 0], [1, 0, 0], 0.4, 10],
    ]) {
      const d = new Vector3(...dir).normalize(),
        o = new Vector3(...point);
      const actual = native.trace(o, d, {
        tanHalfAngle: angle,
        maxDistance: distance,
        aoDistance: 2,
      });
      for (const coverage of [false, true]) {
        m.fragmentNode = Fn(() => {
          const hit = trace(
            vec3(...point),
            vec3(d.x, d.y, d.z),
            float(angle),
            float(distance),
            float(2),
          );
          return coverage ? vec4(hit.alpha, hit.ao, 0, 1) : vec4(hit.color, 1);
        })();
        m.needsUpdate = true;
        renderer.render(scene, c);
        const pix = await renderer.readRenderTargetPixelsAsync(
          target,
          0,
          0,
          1,
          1,
        );
        const expected = coverage
          ? [actual.alpha, actual.ao, 0]
          : [actual.color.x, actual.color.y, actual.color.z];
        for (let k = 0; k < 3; k++)
          error = Math.max(
            error,
            Math.abs(pix[k] - Math.round(255 * expected[k])),
          );
      }
      outputs.push(actual.color.x);
    }
    return { error, outputs };
  } finally {
    renderer.setRenderTarget(previous);
    target.dispose();
    g.dispose();
    m.dispose();
    for (const t of textures) t.dispose();
  }
}
