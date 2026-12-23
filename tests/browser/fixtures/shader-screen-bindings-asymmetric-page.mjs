/**
 * Asymmetric-rect screen-metric fixture: the pass `shader-screen-bindings-page.mjs`
 * cannot make.
 *
 * The shipped fixture feeds only rectangles satisfying 2*y + height == target
 * height, which are exactly the rectangles a bottom-up and a top-down y origin
 * map onto the same rows. This page uses rectangles where that identity fails,
 * so the two conventions no longer coincide, and it also reads
 * `viewportUV`/`viewportCoordinate` off-center.
 *
 * fourJS authors the effect rect from the bottom (§48); r187 stores a
 * top-left render-target viewport. `writeEffectViewport` converts y before
 * binding, and r187 was recorded with the matching top-origin y in
 * `rt.viewport.set`, so both engines drew the same physical rows and reported the same
 * `viewport` vec4. The CPU oracle in
 * `shader-screen-bindings-asymmetric-expected.mjs` says which rows those are.
 */
import { BufferGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  ShaderGraphBuilder,
  shaderFrontFacing,
  shaderScreenCoordinate,
  shaderScreenSize,
  shaderScreenUv,
  shaderViewport,
} from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import { Vector3 } from "@fourjs/math";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-screen-bindings-asymmetric-page.json" with { type: "json" };

const r187 = recordedPage(recording);

const asymmetricRows = [
  {
    op: "screenCoordinate",
    native: (b) => {
      const coord = shaderScreenCoordinate(b);
      return b.vec4(
        coord.swizzle("x"),
        coord.swizzle("y"),
        coord.swizzle("y").multiply(2),
        1,
      );
    },
  },
  {
    op: "screenSize",
    native: (b) => {
      const size = shaderScreenSize(b);
      return b.vec4(size.swizzle("x"), size.swizzle("y"), 0, 1);
    },
  },
  {
    op: "screenUV",
    native: (b) => {
      const uv = shaderScreenUv(b);
      return b.vec4(uv.swizzle("x"), uv.swizzle("y"), 0, 1);
    },
  },
  {
    op: "viewport",
    native: (b) => shaderViewport(b),
  },
  {
    // r187's documented composition, (screenCoordinate - viewport.xy) /
    // viewport.zw, read off-center. Both engines compute it the same way; the
    // question is whether the `viewport` they subtract means the same thing.
    op: "viewportUV",
    native: (b) => {
      const uv = b.viewportUV();
      return b.vec4(uv.swizzle("x"), uv.swizzle("y"), 0, 1);
    },
  },
  {
    op: "viewportCoordinate",
    native: (b) => {
      const coord = b.viewportCoordinate();
      return b.vec4(coord.swizzle("x"), coord.swizzle("y"), 0, 1);
    },
  },
];

/** No rect here satisfies 2*y + height == target height. */
const asymmetricPasses = [
  { dpr: 1, w: 6, h: 6, rect: { x: 1, y: 1, width: 3, height: 2 } },
  { dpr: 1, w: 6, h: 6, rect: { x: 0, y: 2, width: 2, height: 3 } },
  { dpr: 1, w: 7, h: 5, rect: { x: 1, y: 0, width: 3, height: 2 } },
  { dpr: 2, w: 6, h: 7, rect: { x: 2, y: 1, width: 2, height: 4 } },
];

function quadGeometry() {
  const positions = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]);
  const normals = new Float32Array(12);
  for (let i = 0; i < 4; i++) normals.set([0, 0, 1], 3 * i);
  const uvs = new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]);
  return new BufferGeometry({
    positions,
    normals,
    uvs,
    indices: new Uint16Array([0, 1, 2, 1, 3, 2]),
  });
}

async function runAsymmetricRows(native, reference) {
  const source = new RenderTarget({ width: 2, height: 2 });
  const blank = new Scene();
  const view = createFullscreenViewport(new OrthographicCamera());
  native.render(blank, [view], undefined, source);

  const rows = [];
  try {
    for (const pass of asymmetricPasses) {
      native.resize(8, 8, pass.dpr);
      for (const row of asymmetricRows) {
        const b = new ShaderGraphBuilder("screen");
        b.output.color = row.native(b);
        const graph = b.graph();
        const target = new RenderTarget({
          width: pass.w,
          height: pass.h,
          format: "rgba16float",
        });
        try {
          native.render(
            blank,
            [{ ...view, clearColor: [0, 0, 0, 0] }],
            undefined,
            target,
          );
          native.renderEffect({
            kind: "effect",
            source: source.colorTexture,
            target,
            rect: pass.rect,
            effect: { kind: "graph", graph },
          });
          const actual = [...new Float32Array(await native.readPixels(target))];
          rows.push({
            op: row.op,
            dpr: pass.dpr,
            w: pass.w,
            h: pass.h,
            rect: pass.rect,
            actual,
            reference: reference[rows.length],
          });
        } finally {
          target.dispose();
        }
      }
    }
  } finally {
    source.dispose();
  }
  return rows;
}

/**
 * The facing matrix: material side × winding × negative scale. A negative
 * model-matrix determinant is what r187's `frontFaceCW` and fourJS's
 * `renderItemFace` exist for, and a single-sided material makes the flip
 * visible as *culling* rather than as a value.
 */
async function runFacingVariants(native, reference) {
  const width = 8;
  const height = 8;
  const camera = new OrthographicCamera({
    left: -2,
    right: 2,
    bottom: -2,
    top: 2,
    near: 0.1,
    far: 10,
  });
  camera.position.set(0, 0, 2);
  const view = createFullscreenViewport(camera);
  const rows = [];

  for (const side of ["front", "back", "double"]) {
    for (const flip of [false, true]) {
      for (const negX of [false, true]) {
        const scene = new Scene();
        const b = new NodeMaterialBuilder();
        b.output.color = b.vec4(shaderFrontFacing(b), b.constant(0.5), 0, 1);
        const nativeMat = b.build({ side });
        const mesh = new Mesh(quadGeometry(), nativeMat);
        if (flip)
          mesh.transform.rotation.setFromAxisAngle(
            new Vector3(0, 1, 0),
            Math.PI,
          );
        if (negX) mesh.transform.scale.set(-1, 1, 1);
        scene.add(mesh);
        resolveWorldTransforms(scene);

        const target = new RenderTarget({
          width,
          height,
          format: "rgba16float",
        });
        try {
          native.render(
            scene,
            [{ ...view, clearColor: [0, 0, 0, 0] }],
            undefined,
            target,
          );
          const actual = new Float32Array(await native.readPixels(target));
          rows.push({
            side,
            flip,
            negX,
            width,
            height,
            determinant: mesh.transform.worldMatrix.determinantAffine(),
            actual: [...actual],
            reference: reference[rows.length],
          });
        } finally {
          target.dispose();
          nativeMat.dispose();
        }
      }
    }
  }
  return rows;
}

window.shaderScreenBindingsAsymmetricProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const reference = r187(gpu ? "webgpu" : "webgl");
  await native.initialize({ canvas: document.createElement("canvas") });
  const screen = await runAsymmetricRows(native, reference.screen);
  const facing = await runFacingVariants(native, reference.facing);
  native.dispose();
  return { screen, facing };
};
document.body.dataset.shaderScreenBindingsAsymmetric = "ready";
