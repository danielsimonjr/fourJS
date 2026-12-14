import * as T from "three/webgpu";
import { Fn, clamp, float, vec3 } from "three/tsl";
import { Matrix4, Vector3 } from "@fourjs/math";
import { RenderTarget, Texture } from "@fourjs/render";
import { WebglScalarVolumePass, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuScalarVolumePass, WebgpuRenderer } from "@fourjs/render-webgpu";
import { PerspectiveCamera } from "@fourjs/scene";
import {
  CENTER_TEXEL,
  DENSITY,
  FIELD_OF_VIEW,
  OFF_AXIS_TEXELS,
  RAMP_A,
  RAMP_B,
  SIZE,
  TARGET,
  VOLUME_ROWS,
} from "./volume-sampling-graph-expected.mjs";

/**
 * Compares a fourJS native emission-absorption volume march with an r187
 * `VolumeNodeMaterial` whose scattering comes from a custom graph, against the
 * renderer-free oracle in `volume-sampling-graph-expected.mjs`.
 *
 * Geometry (copied from the scalar-volume template's 16³ field): the unit box
 * holds a constant density, and both cameras sit on the box's entry-face plane
 * looking down -Z, so the center ray spends exactly one world unit inside the
 * medium and every marched sample lands inside the voxel-center bounds. The
 * r187 point light uses decay 0, so its attenuation is exactly 1 and the
 * volumetric step light is `0.01 * intensity * scattering`, matching the
 * native pass's tinted density exactly.
 */
async function probe(gpu) {
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const pass = gpu ? new WebgpuScalarVolumePass() : new WebglScalarVolumePass();
  await native.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({
    width: TARGET,
    height: TARGET,
    format: "rgba16float",
  });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await ref.init();
  ref.outputColorSpace = T.LinearSRGBColorSpace;
  ref.setClearColor(0x000000, 0);
  ref.setSize(TARGET, TARGET);
  const rt = new T.RenderTarget(TARGET, TARGET, { type: T.HalfFloatType });

  const half = T.DataUtils.toHalfFloat(DENSITY);
  const filledData = new Uint8Array(SIZE ** 3 * 8);
  for (let i = 0; i < SIZE ** 3; i++) {
    filledData[i * 8] = half & 0xff;
    filledData[i * 8 + 1] = (half >> 8) & 0xff;
  }
  const filled = new Texture({
    dimension: "3d",
    width: SIZE,
    height: SIZE,
    depth: SIZE,
    format: "rgba16float",
    filter: "linear",
    data: filledData,
  });
  const empty = new Texture({
    dimension: "3d",
    width: SIZE,
    height: SIZE,
    depth: SIZE,
    format: "rgba16float",
    filter: "linear",
    data: new Uint8Array(SIZE ** 3 * 8),
  });
  // A ramp along z: texel k holds RAMP_A + RAMP_B*k, constant in x and y.
  const rampData = new Uint8Array(SIZE ** 3 * 8);
  for (let k = 0; k < SIZE; k++) {
    const value = T.DataUtils.toHalfFloat(RAMP_A + RAMP_B * k);
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const i = x + SIZE * (y + SIZE * k);
        rampData[i * 8] = value & 0xff;
        rampData[i * 8 + 1] = (value >> 8) & 0xff;
      }
  }
  const ramped = new Texture({
    dimension: "3d",
    width: SIZE,
    height: SIZE,
    depth: SIZE,
    format: "rgba16float",
    filter: "linear",
    data: rampData,
  });
  const colorMap = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(255, 255, 255, 255),
    filter: "linear",
  });
  // The unit box: the 16³ voxel-center bounds scaled by 1/16 and centered at
  // (0.46875, 0.46875, 0.46875), spanning [0.4375, 1.4375] per axis.
  const matrixWorld = new Matrix4()
    .makeTranslation(0.46875, 0.46875, 0.46875)
    .scale(new Vector3(1 / SIZE, 1 / SIZE, 1 / SIZE));
  const camera = new PerspectiveCamera({
    fieldOfView: (FIELD_OF_VIEW * Math.PI) / 180,
    aspect: 1,
    near: 0.1,
    far: 100,
  });
  camera.position.set(0.9375, 0.9375, 1.4375);
  camera.lookAt(new Vector3(0.9375, 0.9375, -10));
  const volume = {
    data: filled,
    colorMap,
    mode: "emission",
    steps: 8,
    scattering: [1, 1, 1],
    matrixWorld,
  };

  const probeMaterial = new T.VolumeNodeMaterial();
  const model = probeMaterial.setupLightingModel();
  const defaults = {
    steps: probeMaterial.steps,
    offsetNode: probeMaterial.offsetNode,
    scatteringNode: probeMaterial.scatteringNode,
    lights: probeMaterial.lights,
    transparent: probeMaterial.transparent,
    sideBackSide: probeMaterial.side === T.BackSide,
    depthTest: probeMaterial.depthTest,
    depthWrite: probeMaterial.depthWrite,
    // The class name does not survive the fixture bundle; `scatteringLight`
    // exists only on the volumetric lighting model.
    lightingModel:
      model && typeof model.scatteringLight === "function"
        ? "volumetric"
        : null,
  };
  probeMaterial.dispose();

  const readTexel = (pixels, x, y) =>
    Array.from(pixels.slice((y * TARGET + x) * 4, (y * TARGET + x) * 4 + 3));
  const rows = [];
  const scene = new T.Scene();
  const refCamera = new T.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 100);
  refCamera.position.set(0, 0, 0.5);
  refCamera.lookAt(0, 0, -10);
  try {
    for (const row of VOLUME_ROWS) {
      volume.steps = row.steps;
      volume.scattering = [...row.tint];
      volume.data = row.ramp ? ramped : row.density > 0 ? filled : empty;
      // Anchor the entry-face centre at the camera in each coordinate system.
      // The reference maps a centred unit cube, fourJS maps voxel centres.
      const shear = row.id === "shear-xz" ? 0.25 : 0;
      const depth = row.id === "nonuniform-scale" ? 1.5 : 1;
      const affine = new Matrix4();
      affine.elements[8] = shear;
      affine.elements[10] = depth;
      volume.matrixWorld = new Matrix4()
        .makeTranslation(0.9375, 0.9375, 1.4375)
        .multiply(affine)
        .multiply(new Matrix4().makeTranslation(-0.9375, -0.9375, -1.4375))
        .multiply(matrixWorld);
      pass.render(native, target, volume, camera);
      const pixels = new Float32Array(await native.readPixels(target));

      const material = new T.VolumeNodeMaterial();
      material.steps = row.steps;
      if (row.ramp)
        // The identical clamped field the native sampler reads: texel index
        // clamp(16*worldZ + 7, 0, 15) at the r187 mesh's world z. See the ramp
        // note in `volume-sampling-graph-expected.mjs`.
        material.scatteringNode = Fn(({ positionRay }) => {
          const k = clamp(positionRay.z.mul(SIZE).add(7), 0, SIZE - 1);
          return vec3(float(RAMP_A).add(k.mul(RAMP_B)));
        });
      else if (row.scatteringNode)
        material.scatteringNode = Fn(() =>
          vec3(...row.scatteringNode).mul(DENSITY),
        );
      const light = new T.PointLight(0xffffff, row.lightIntensity);
      light.decay = 0;
      const geometry = new T.BoxGeometry(1, 1, 1);
      const mesh = new T.Mesh(geometry, material);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.makeTranslation(-0.5 * shear, 0, (1 - depth) / 2);
      mesh.matrix.elements[8] = shear;
      mesh.matrix.elements[10] = depth;
      scene.add(light, mesh);
      ref.setRenderTarget(rt);
      ref.render(scene, refCamera);
      const bytes = await ref.readRenderTargetPixelsAsync(
        rt,
        0,
        0,
        TARGET,
        TARGET,
      );
      const reference = (x, y) =>
        [0, 1, 2].map((channel) =>
          T.DataUtils.fromHalfFloat(bytes[(y * TARGET + x) * 4 + channel]),
        );
      const [cx, cy] = CENTER_TEXEL;
      const [[ax, ay], [bx, by]] = OFF_AXIS_TEXELS;
      rows.push({
        id: row.id,
        steps: row.steps,
        density: row.density,
        tint: [...row.tint],
        lightIntensity: row.lightIntensity,
        scatteringNode: row.scatteringNode ? [...row.scatteringNode] : null,
        ramp: Boolean(row.ramp),
        center: {
          actual: readTexel(pixels, cx, cy),
          reference: reference(cx, cy),
        },
        offA: {
          actual: readTexel(pixels, ax, ay),
          reference: reference(ax, ay),
        },
        offB: {
          actual: readTexel(pixels, bx, by),
          reference: reference(bx, by),
        },
      });
      scene.remove(light, mesh);
      geometry.dispose();
      material.dispose();
    }
    return { defaults, rows };
  } finally {
    colorMap.dispose();
    empty.dispose();
    ramped.dispose();
    filled.dispose();
    target.dispose();
    rt.dispose();
    pass.dispose();
    native.dispose();
    ref.dispose();
  }
}

window.volumeSamplingGraphProbe = probe;
document.body.dataset["volumeSamplingGraph"] = "ready";
