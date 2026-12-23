import { PlanarSurface } from "fourJS";
import { Matrix4 } from "@fourjs/math";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { RenderTarget, Texture } from "@fourjs/render";
import { WebglScalarVolumePass } from "@fourjs/render-webgl";
import { WebgpuScalarVolumePass } from "@fourjs/render-webgpu";
import { Scene, createFullscreenViewport } from "@fourjs/scene";
import { createAddonSceneInputs } from "./addon-scene-inputs-page.mjs";
import {
  FIELD_OF_VIEW,
  SIZE,
  GATES,
  BOX_COLOR,
  SPHERE_COLOR,
  CLEAR,
} from "./addon-scene-inputs-expected.mjs";
import {
  DUDV,
  TINT,
  LUT,
  rows,
  field,
} from "./addon-scene-volume-expected.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/addon-scene-volume-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/**
 * Compares fourJS with recorded values of r187 `VolumeShader` and
 * `WaterRefractionShader` on the shared scene inputs.
 */
async function probe(gpu) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  const session = await createAddonSceneInputs(gpu);
  const { native } = session;
  const { renderer, camera } = native;
  const view = createFullscreenViewport(camera);
  const target = new RenderTarget({ width: SIZE, height: SIZE });
  const pass = gpu ? new WebgpuScalarVolumePass() : new WebglScalarVolumePass();
  const bytes = new Uint8Array(DUDV);
  const dudv = new Texture({
    width: 2,
    height: 2,
    data: bytes,
    role: "data",
    wrap: "repeat",
    filter: "nearest",
  });
  const lut = new Uint8Array(LUT);
  const colorMap = new Texture({
    width: 2,
    height: 1,
    data: lut,
    filter: "linear",
  });
  const results = [];
  const saved = [];
  // The harness leaves its normal materials bound. Restore flat colour
  // for the foreground geometry while retaining both live cameras.
  for (const [object, color] of [
    [native.box, BOX_COLOR],
    [native.sphere, SPHERE_COLOR],
  ]) {
    saved.push([object, object.material]);
    object.material = new UnlitMaterial({ color });
  }
  try {
    for (const row of rows) {
      if (row.kind === "water") {
        const color = row.color ?? TINT;
        const extent = 2 * Math.tan(FIELD_OF_VIEW / 2);
        const geometry = planeGeometry({ width: extent, height: extent });
        const surface = new PlanarSurface(geometry, {
          width: SIZE,
          height: SIZE,
          color,
          mode: "refraction",
          dudvMap: dudv,
          projectedCapture: native.color.colorTexture,
        });
        const scene = new Scene();
        scene.add(surface);
        const center = r187("WaterRefractionShader position");
        surface.position.set(...center);
        surface.rotation.copy(camera.rotation);
        surface.time = row.time;
        if (!surface.capture(renderer, scene, camera))
          throw Error("missing refraction projection");
        renderer.render(scene, [view], undefined, target);
        surface.dispose();
        geometry.dispose();
      } else {
        const voxels = field(row);
        const data = new Texture({
          dimension: "3d",
          width: 4,
          height: 4,
          depth: 4,
          format: "r8unorm",
          filter: "linear",
          data: voxels,
        });
        const limits = [0.1, row.high ?? 0.8];
        const threshold = row.threshold ?? 0.5;
        const matrix = r187("VolumeShader matrix");
        renderer.render(
          native.scene,
          [{ ...view, clearColor: CLEAR }],
          undefined,
          target,
        );
        pass.render(
          renderer,
          target,
          {
            data,
            colorMap,
            mode: row.kind,
            threshold,
            colorLimits: limits,
            depthComposite: true,
            matrixWorld: new Matrix4().fromArray(matrix),
          },
          camera,
        );
        data.dispose();
      }
      const actual = new Uint8Array(await renderer.readPixels(target));
      const reference = r187(
        `${row.kind === "water" ? "WaterRefractionShader" : "VolumeShader"} ${row.kind}`,
      );
      results.push(
        GATES.map(({ bx, by }, index) => {
          const i = 4 * (by * SIZE + bx);
          return [Array.from(actual.slice(i, i + 4)), reference[index]];
        }),
      );
    }
    return results;
  } finally {
    for (const [object, material] of saved) {
      object.material.dispose();
      object.material = material;
    }
    for (const resource of [pass, dudv, colorMap, target]) resource.dispose();
    await session.dispose();
  }
}
window.volumeWater = probe;
document.body.dataset.volumeWater = "ready";
