/**
 * The page `tests/browser/node-wide-line.spec.ts` and
 * `tests/browser/webgpu/node-wide-line.spec.ts` drive — the #1403b comparison
 * of wide-line node-material overrides against r187's `Line2NodeMaterial`, on
 * WebGL 2 and WebGPU. Both engines expand the same world segment to a 4-pixel
 * ribbon behind the same orthographic camera into a half-float target; the
 * spec compares every texel of the two frames against the renderer-free CPU
 * oracle in `node-wide-line-expected.mjs` and against each other exactly.
 *
 * The rows drive r187's node fields through the materials package's packaged
 * node surface: `colorNode` replaces the fragment colour, `opacityNode`
 * multiplies the diffuse alpha, and the `material-color` row is the
 * challenger — r187's plain `material.color` without a `colorNode` does not
 * produce the `colorNode` row's value, and fourJS's un-overridden graph
 * colour matches it. r187's line material defaults to `NoBlending`, so the
 * fragment output replaces the target value and the opacity row differs from
 * the colour row in alpha alone; fourJS's default opaque state writes the
 * same raw alpha.
 *
 * Both engines tessellate r187's stadium shape, round endcaps included. The
 * band sits 0.125 world units above the frame's vertical
 * middle, so a row-flipped readback cannot reproduce it.
 */

import * as T from "three/webgpu";
import { float, vec3, vec4 } from "three/tsl";
import { Line2 } from "three/addons/lines/webgpu/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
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

/** Builds the r187 wide line and its node material for one row. */
function referenceRow(row) {
  const material = new T.Line2NodeMaterial({
    linewidth: LINE_PIXEL_WIDTH,
    color: 0xffffff,
    alphaToCoverage: false,
  });
  if (row.graphAlpha)
    material.colorNode = vec4(...OVERRIDE_COLOR, row.graphAlpha);
  else if (row.color) material.colorNode = vec3(...OVERRIDE_COLOR);
  if (row.shaderOpacity) material.opacityNode = float(OVERRIDE_OPACITY);
  if (row.materialColor) material.color.setRGB(1, 0, 0);
  const geometry = new LineGeometry();
  geometry.setPositions([
    SEGMENT_START_X,
    SEGMENT_Y,
    0,
    SEGMENT_END_X,
    SEGMENT_Y,
    0,
  ]);
  const line = new Line2(geometry, material);
  line.frustumCulled = false;
  return { material, line, geometry };
}

window.wideLineNodeProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  native.resize(WIDTH, HEIGHT);
  const reference = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await reference.init();
  reference.setSize(WIDTH, HEIGHT);
  reference.setClearColor(new T.Color(...BACKGROUND), 1);
  const target = new RenderTarget({
    width: WIDTH,
    height: HEIGHT,
    format: "rgba16float",
  });
  const rt = new T.RenderTarget(WIDTH, HEIGHT, { type: T.HalfFloatType });
  const camera = new OrthographicCamera({
    left: -HALF_WIDTH,
    right: HALF_WIDTH,
    bottom: -HALF_HEIGHT,
    top: HALF_HEIGHT,
    near: 0.1,
    far: 10,
  });
  const rc = new T.OrthographicCamera(
    -HALF_WIDTH,
    HALF_WIDTH,
    HALF_HEIGHT,
    -HALF_HEIGHT,
    0.1,
    10,
  );
  camera.position.z = rc.position.z = CAMERA_Z;
  camera.updateProjectionMatrix();
  camera.updateViewMatrix();
  const scene = new Scene();
  const refScene = new T.Scene();
  const rows = [];
  try {
    for (const row of ROWS) {
      const geometry = nativeGeometry(camera);
      const material = nativeMaterial(row);
      const mesh = new Mesh(geometry, material);
      mesh.frustumCulled = false;
      scene.add(mesh);
      const {
        material: refMaterial,
        line,
        geometry: refGeometry,
      } = referenceRow(row);
      refScene.add(line);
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
        reference.setRenderTarget(rt);
        reference.render(refScene, rc);
        const raw = await reference.readRenderTargetPixelsAsync(
          rt,
          0,
          0,
          WIDTH,
          HEIGHT,
        );
        const decoded = new Float32Array(WIDTH * HEIGHT * 4);
        for (let i = 0; i < WIDTH * HEIGHT * 4; i++)
          decoded[i] = T.DataUtils.fromHalfFloat(raw[i]);
        // r187's WebGPU readback runs top-first while fourJS's readPixels and
        // r187's WebGL readback both run bottom-first; normalize r187's rows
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
        refScene.remove(line);
        geometry.dispose();
        material.dispose();
        refGeometry.dispose();
        refMaterial.dispose();
      }
    }
    return rows;
  } finally {
    target.dispose();
    rt.dispose();
    native.dispose();
    await reference.dispose();
  }
};
document.body.dataset.wideLineNode = "ready";
