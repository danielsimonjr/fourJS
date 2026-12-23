import { parseThreeObject } from "fourJS";
import { Box3, Matrix4, Vector3 } from "@fourjs/math";
import { Texture, RenderTarget, type ScalarVolume } from "@fourjs/render";
import {
  queryBoundsVisibility as glQuery,
  WebglRenderer,
  WebglScalarVolumePass,
} from "@fourjs/render-webgl";
import {
  queryBoundsVisibility as gpuQuery,
  WebgpuRenderer,
  WebgpuScalarVolumePass,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  PerspectiveCamera,
  resolveWorldTransforms,
  createFullscreenViewport,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/scalar-volume-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Compares every projected pixel of an asymmetric scalar field with the stock r187 volume shader. */
async function probe(gpu: boolean, reversedDepthBuffer = false) {
  const r187 = recorded.inOrder(
    `${gpu ? "webgpu" : "webgl"} ${reversedDepthBuffer}`,
  );
  const size = 16,
    w = 34,
    h = 32,
    voxels = new Uint8Array(size ** 3);
  for (let z = 0; z < size; z++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const r = Math.hypot((x - 7) / 6, (y - 8) / 5, (z - 6) / 4);
        voxels[x + size * (y + size * z)] = Math.round(
          255 * Math.max(0, 1 - r),
        );
      }
  const lut = Uint8Array.of(
    0,
    0,
    0,
    0,
    44,
    17,
    132,
    255,
    230,
    96,
    42,
    255,
    255,
    240,
    90,
    255,
  );
  const data = new Texture({
    dimension: "3d",
    width: size,
    height: size,
    depth: size,
    format: "r8unorm",
    filter: "linear",
    data: voxels,
  });
  const colorMap = new Texture({
    width: 4,
    height: 1,
    data: lut,
    filter: "linear",
  });
  const volume: ScalarVolume = {
    data,
    colorMap,
    mode: "mip",
    colorLimits: [0.1, 0.8],
    threshold: 0.37,
    matrixWorld: new Matrix4().makeTranslation(-7.5, -7.5, -7.5),
  };
  const target = new RenderTarget({ width: w, height: h });
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const pass = gpu ? new WebgpuScalarVolumePass() : new WebglScalarVolumePass();
  await renderer.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer,
  });
  const out = [];
  try {
    for (const perspective of [false, true]) {
      const cam = perspective
        ? new PerspectiveCamera({
            fieldOfView: (45 * Math.PI) / 180,
            aspect: w / h,
            near: 0.1,
            far: 100,
          })
        : new OrthographicCamera({
            left: -11,
            right: 11,
            top: 11,
            bottom: -11,
            near: 0.1,
            far: 100,
          });
      cam.position.set(12, 8, 26);
      cam.lookAt(new Vector3());
      for (const mode of ["mip", "isosurface"] as const) {
        volume.mode = mode;
        for (const placement of [
          "standalone",
          "front",
          "inside",
          "behind",
        ] as const) {
          volume.depthComposite = placement !== "standalone";
          if (volume.depthComposite) {
            const imported = parseThreeObject(r187("toJSON"));
            try {
              resolveWorldTransforms(imported.root);
              renderer.render(
                imported.root,
                [
                  {
                    ...createFullscreenViewport(cam),
                    clearColor: [0, 0, 0, 0],
                  },
                ],
                undefined,
                target,
              );
            } finally {
              imported.dispose();
            }
          }
          if (renderer instanceof WebgpuRenderer)
            (pass as WebgpuScalarVolumePass).render(
              renderer,
              target,
              volume,
              cam,
            );
          else
            (pass as WebglScalarVolumePass).render(
              renderer,
              target,
              volume,
              cam,
            );
          let depthVisibility: boolean[] | undefined;
          if (placement === "behind") {
            // The panel is 15 world units behind the origin. A query behind the volume exit, but in front of the panel, must fail after the volume writes its depth.
            const boxes = [-5, -12].map((distance) => {
              const center = cam.position
                .clone()
                .normalize()
                .multiplyScalar(distance);
              return new Box3(
                center.clone().addScalar(-0.04),
                center.clone().addScalar(0.04),
              );
            });
            const projection = new Matrix4()
              .copy(cam.projectionMatrix)
              .multiply(cam.viewMatrix);
            depthVisibility = Array.from(
              await (renderer instanceof WebglRenderer
                ? glQuery(renderer, target, projection, boxes)
                : gpuQuery(renderer, target, projection, boxes)),
            );
          }
          const actual = new Uint8Array(await renderer.readPixels(target)),
            reference = r187<Uint8Array>("pixels");
          let sum = 0,
            bad = 0,
            visible = 0,
            actualGreen = 0,
            green = 0,
            volumePixels = 0,
            diff = 0;
          for (let i = 0; i < actual.length; i += 4) {
            if (actual[i + 1] === 255 && actual[i] === 0) actualGreen++;
            if (reference[i + 3] > 12) {
              visible++;
              if (reference[i + 1] === 255 && reference[i] === 0) green++;
              else volumePixels++;
            }
            if (actual[i + 3] > 12 !== reference[i + 3] > 12) bad++;
            for (let c = 0; c < 4; c++) {
              sum += Math.abs(actual[i + c] - reference[i + c]);
              diff = Math.max(diff, Math.abs(actual[i + c] - reference[i + c]));
            }
          }
          out.push({
            mode,
            perspective,
            placement,
            green,
            volumePixels,
            actualGreen,
            depthVisibility,
            visible,
            bad,
            mean: sum / actual.length,
            diff,
          });
        }
      }
    }
    return out;
  } finally {
    pass.dispose();
    target.dispose();
    data.dispose();
    colorMap.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    scalarVolumeProbe: typeof probe;
  }
}
window.scalarVolumeProbe = probe;
document.body.dataset["scalarVolume"] = "ready";
