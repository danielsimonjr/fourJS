/**
 * The page `tests/browser/node-wide-line.spec.ts` and
 * `tests/browser/webgpu/node-wide-line.spec.ts` drive — the #1403b comparison
 * of wide-line node-material overrides against r187's `Line2NodeMaterial`, on
 * WebGL 2 and WebGPU. The page expands the same world segment to a 4-pixel
 * ribbon behind the same orthographic camera into a half-float target as the
 * recorded r187 frames; the spec compares every texel of the two frames against the renderer-free CPU
 * oracle in `node-wide-line-expected.mjs` and against each other exactly.
 *
 * The rows drove r187's node fields through the materials package's packaged
 * node surface: `colorNode` replaces the fragment colour, `opacityNode`
 * multiplies the diffuse alpha, and the `material-color` row is the
 * challenger — r187's plain `material.color` without a `colorNode` does not
 * produce the `colorNode` row's value, and fourJS's un-overridden graph
 * colour matches it. r187's line material defaults to `NoBlending`, so the
 * fragment output replaces the target value and the opacity row differs from
 * the colour row in alpha alone; fourJS's default opaque state writes the
 * same raw alpha.
 *
 * Both frames show r187's stadium shape, round endcaps included. The
 * band sits 0.125 world units above the frame's vertical
 * middle, so a row-flipped readback cannot reproduce it.
 */

import { worldWideLineGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  BACKGROUND,
  CAMERA_Z,
  HALF_HEIGHT,
  HALF_WIDTH,
  HEIGHT,
  LINE_PIXEL_WIDTH,
  UNIT,
  OVERRIDE_COLOR,
  OVERRIDE_OPACITY,
  ROWS,
  SEGMENT_END_X,
  SEGMENT_START_X,
  SEGMENT_Y,
  WIDTH,
  rowColor,
} from "./node-wide-line-expected.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/node-wide-line-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Builds the fourJS node material for one row. */
function nativeMaterial(row) {
  const builder = new NodeMaterialBuilder();
  const rgb = row.color
    ? OVERRIDE_COLOR
    : row.materialColor
      ? [1, 0, 0]
      : [1, 1, 1];
  const graphAlpha = row.graphAlpha ?? 1;
  builder.output.color = builder.vec4(rgb[0], rgb[1], rgb[2], graphAlpha);
  const material = builder.build();
  if (row.materialOpacity) material.opacity = OVERRIDE_OPACITY;
  return material;
}

/** Builds the fourJS wide-line ribbon for the shared segment. */
function nativeGeometry(camera) {
  return worldWideLineGeometry(
    [
      { x: SEGMENT_START_X, y: SEGMENT_Y, z: 0 },
      { x: SEGMENT_END_X, y: SEGMENT_Y, z: 0 },
    ],
    {
      viewFromLocal: camera.viewMatrix.clone(),
      width: LINE_PIXEL_WIDTH / UNIT,
      near: camera.near,
      perspective: false,
      cap: "round",
    },
  );
}

window.wideLineNodeProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  native.resize(WIDTH, HEIGHT);
  const target = new RenderTarget({
    width: WIDTH,
    height: HEIGHT,
    format: "rgba16float",
  });
  const camera = new OrthographicCamera({
    left: -HALF_WIDTH,
    right: HALF_WIDTH,
    bottom: -HALF_HEIGHT,
    top: HALF_HEIGHT,
    near: 0.1,
    far: 10,
  });
  camera.position.z = CAMERA_Z;
  camera.updateProjectionMatrix();
  camera.updateViewMatrix();
  const scene = new Scene();
  const rows = [];
  try {
    for (const row of ROWS) {
      const geometry = nativeGeometry(camera);
      const material = nativeMaterial(row);
      const mesh = new Mesh(geometry, material);
      mesh.frustumCulled = false;
      scene.add(mesh);
      try {
        resolveWorldTransforms(scene);
        native.render(
          scene,
          [
            {
              ...createFullscreenViewport(camera),
              clearColor: [...BACKGROUND],
            },
          ],
          undefined,
          target,
        );
        const actual = new Float32Array(await native.readPixels(target));
        const decoded = r187("raw");
        // r187's WebGPU readback ran top-first, while fourJS's readPixels and
        // r187's WebGL readback are both bottom-first; normalize r187's rows
        // to the bottom-first order the CPU oracle speaks.
        const referenceFrame = new Float32Array(WIDTH * HEIGHT * 4);
        for (let y = 0; y < HEIGHT; y++) {
          const source = (gpu ? HEIGHT - 1 - y : y) * WIDTH * 4;
          referenceFrame.set(
            decoded.subarray(source, source + WIDTH * 4),
            y * WIDTH * 4,
          );
        }
        rows.push({
          kind: row.kind,
          actual: Array.from(actual),
          reference: Array.from(referenceFrame),
        });
      } finally {
        scene.remove(mesh);
        geometry.dispose();
        material.dispose();
      }
    }
    return rows;
  } finally {
    target.dispose();
    native.dispose();
  }
};
document.body.dataset.wideLineNode = "ready";
