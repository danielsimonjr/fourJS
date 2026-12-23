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
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  expectedFacing,
  expectedScreenRow,
} from "./shader-screen-bindings-expected.mjs";

import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-screen-bindings-page.json" with { type: "json" };

const r187 = recordedPage(recording);

const screenRows = [
  {
    op: "screenCoordinate",
    native: (b) => {
      const coord = shaderScreenCoordinate(b);
      const fromViewport = coord
        .swizzle("y")
        .subtract(shaderViewport(b).swizzle("y"));
      return b.vec4(coord.swizzle("x"), coord.swizzle("y"), fromViewport, 1);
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
      const uvScreen = shaderScreenUv(b);
      return b.vec4(
        uvScreen.swizzle("x"),
        uvScreen.swizzle("y"),
        b.viewportUV().swizzle("y"),
        1,
      );
    },
  },
  {
    op: "viewport",
    native: (b) => shaderViewport(b),
  },
];

// Every rectangle satisfies 2*y + height == target height, so y' = h - y - height
// equals the authored y for these passes. fourJS converts bottom-origin effect
// rects to top-origin viewport uniforms before binding; asymmetric rects are in
// shader-screen-bindings-asymmetric-page.mjs.
const passes = [
  { dpr: 1, w: 6, h: 4, rect: { x: 1, y: 1, width: 3, height: 2 } },
  { dpr: 1, w: 6, h: 6, rect: { x: 2, y: 2, width: 2, height: 2 } },
  { dpr: 2, w: 6, h: 4, rect: { x: 1, y: 1, width: 3, height: 2 } },
  { dpr: 2, w: 7, h: 5, rect: { x: 1, y: 1, width: 3, height: 3 } },
];

function quadGeometry(back) {
  const positions = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]);
  const normals = new Float32Array(12);
  for (let i = 0; i < 4; i++) normals.set([0, 0, 1], 3 * i);
  const uvs = new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]);
  const indices = back
    ? new Uint16Array([0, 2, 1, 1, 2, 3])
    : new Uint16Array([0, 1, 2, 1, 3, 2]);
  return new BufferGeometry({ positions, normals, uvs, indices });
}

async function runScreenRows(native, reference) {
  const source = new RenderTarget({ width: 2, height: 2 });
  const blank = new Scene();
  const view = createFullscreenViewport(new OrthographicCamera());
  native.render(blank, [view], undefined, source);
  const rows = [];
  try {
    for (const pass of passes) {
      native.resize(8, 8, pass.dpr);
      for (const row of screenRows) {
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

async function runFacingRows(native, reference) {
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
  const scene = new Scene();
  const target = new RenderTarget({
    width,
    height,
    format: "rgba16float",
  });
  const rows = [];
  try {
    for (const back of [false, true]) {
      const nativeMat = (() => {
        const b = new NodeMaterialBuilder();
        b.output.color = b.vec4(shaderFrontFacing(b), b.constant(0.5), 0, 1);
        return b.build({ side: "double" });
      })();
      const mesh = new Mesh(quadGeometry(back), nativeMat);
      scene.add(mesh);
      native.render(
        scene,
        [{ ...view, clearColor: [0, 0, 0, 0] }],
        undefined,
        target,
      );
      const actual = new Float32Array(await native.readPixels(target));
      rows.push({
        op: "frontFacing",
        back,
        actual: [...actual],
        reference: reference[rows.length],
        width,
        height,
      });
      scene.remove(mesh);
      nativeMat.dispose();
    }
  } finally {
    target.dispose();
  }
  return rows;
}

window.shaderScreenBindingsProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const reference = r187(gpu ? "webgpu" : "webgl");
  await native.initialize({
    canvas: document.createElement("canvas"),
  });
  const screen = await runScreenRows(native, reference.screen);
  const facing = await runFacingRows(native, reference.facing);
  native.dispose();
  return { screen, facing };
};
document.body.dataset.shaderScreenBindings = "ready";
