import { Matrix4, Vector3 } from "@fourjs/math";
import { RenderTarget, Texture } from "@fourjs/render";
import { WebglScalarVolumePass, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuScalarVolumePass, WebgpuRenderer } from "@fourjs/render-webgpu";
import { PerspectiveCamera } from "@fourjs/scene";
import {
  CENTER_TEXEL,
  FIELD_OF_VIEW,
  OFF_AXIS_TEXELS,
  SIZE,
  TARGET,
  VOLUME_ROWS,
} from "./volume-sampling-graph-expected.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/volume-sampling-graph-page.json" with { type: "json" };

const recorded = recordedPage(recording);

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

  const half = recorded("density half float");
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
  const rampHalves = recorded("ramp half floats");
  for (const [k, value] of rampHalves.entries()) {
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

  const readTexel = (pixels, x, y) =>
    Array.from(pixels.slice((y * TARGET + x) * 4, (y * TARGET + x) * 4 + 3));
  const rows = [];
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

      const [cx, cy] = CENTER_TEXEL;
      const [[ax, ay], [bx, by]] = OFF_AXIS_TEXELS;
      const reference = recorded(`${gpu ? "webgpu" : "webgl"} ${row.id}`);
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
          reference: reference.center,
        },
        offA: {
          actual: readTexel(pixels, ax, ay),
          reference: reference.offA,
        },
        offB: {
          actual: readTexel(pixels, bx, by),
          reference: reference.offB,
        },
      });
    }
    return { rows };
  } finally {
    colorMap.dispose();
    empty.dispose();
    ramped.dispose();
    filled.dispose();
    target.dispose();
    pass.dispose();
    native.dispose();
  }
}

window.volumeSamplingGraphProbe = probe;
document.body.dataset["volumeSamplingGraph"] = "ready";
