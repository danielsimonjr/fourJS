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
import * as T from "three/webgpu";
import {
  float,
  frontFacing,
  screenCoordinate,
  screenSize,
  screenUV,
  viewport,
  viewportUV,
  vec4,
} from "three/tsl";
import {
  expectedFacing,
  expectedScreenRow,
} from "./shader-screen-bindings-expected.mjs";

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
    ref: () =>
      vec4(
        screenCoordinate.x,
        screenCoordinate.y,
        screenCoordinate.y.sub(viewport.y),
        1,
      ),
  },
  {
    op: "screenSize",
    native: (b) => {
      const size = shaderScreenSize(b);
      return b.vec4(size.swizzle("x"), size.swizzle("y"), 0, 1);
    },
    ref: () => vec4(screenSize.x, screenSize.y, 0, 1),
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
    ref: () => vec4(screenUV.x, screenUV.y, viewportUV.y, 1),
  },
  {
    op: "viewport",
    native: (b) => shaderViewport(b),
    ref: () => viewport,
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

async function runScreenRows(native, ref, gpu) {
  const source = new RenderTarget({ width: 2, height: 2 });
  const blank = new Scene();
  const view = createFullscreenViewport(new OrthographicCamera());
  native.render(blank, [view], undefined, source);
  const scene = new T.Scene();
  const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  cam.position.z = 2;
  const quad = new T.PlaneGeometry(2, 2);
  const mesh = new T.Mesh(quad, new T.MeshBasicNodeMaterial());
  scene.add(mesh);
  const rows = [];
  try {
    for (const pass of passes) {
      native.resize(8, 8, pass.dpr);
      ref.setPixelRatio(pass.dpr);
      for (const row of screenRows) {
        const b = new ShaderGraphBuilder("screen");
        b.output.color = row.native(b);
        const graph = b.graph();
        const mat = new T.MeshBasicNodeMaterial();
        mat.fragmentNode = row.ref();
        mesh.material = mat;
        const target = new RenderTarget({
          width: pass.w,
          height: pass.h,
          format: "rgba16float",
        });
        const rt = new T.RenderTarget(pass.w, pass.h, {
          type: T.HalfFloatType,
        });
        rt.texture.colorSpace = T.NoColorSpace;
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
          rt.viewport.set(
            pass.rect.x,
            pass.h - pass.rect.y - pass.rect.height,
            pass.rect.width,
            pass.rect.height,
          );
          ref.setRenderTarget(rt);
          ref.render(scene, cam);
          ref.setRenderTarget(null);
          const actual = [...new Float32Array(await native.readPixels(target))];
          const words = await ref.readRenderTargetPixelsAsync(
            rt,
            0,
            0,
            pass.w,
            pass.h,
          );
          const reference = [];
          for (let by = 0; by < pass.h; by++) {
            const rawRow = gpu ? pass.h - 1 - by : by;
            for (let bx = 0; bx < pass.w; bx++)
              for (let c = 0; c < 4; c++)
                reference.push(
                  T.DataUtils.fromHalfFloat(
                    words[4 * (rawRow * pass.w + bx) + c],
                  ),
                );
          }
          rows.push({
            op: row.op,
            dpr: pass.dpr,
            w: pass.w,
            h: pass.h,
            rect: pass.rect,
            actual,
            reference,
          });
        } finally {
          target.dispose();
          rt.dispose();
          mat.dispose();
        }
      }
    }
  } finally {
    source.dispose();
    quad.dispose();
    mesh.material.dispose();
  }
  return rows;
}

async function runFacingRows(native, ref) {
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
  const cam = new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 10);
  cam.position.z = 2;
  const quad = new T.PlaneGeometry(2, 2);
  const refMat = new T.MeshBasicNodeMaterial({ side: T.DoubleSide });
  refMat.fragmentNode = vec4(float(frontFacing), 0.5, 0, 1);
  const refMesh = new T.Mesh(quad, refMat);
  const rs = new T.Scene();
  rs.add(refMesh);
  const target = new RenderTarget({
    width,
    height,
    format: "rgba16float",
  });
  const rt = new T.RenderTarget(width, height, { type: T.HalfFloatType });
  rt.texture.colorSpace = T.NoColorSpace;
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
      refMesh.rotation.y = back ? Math.PI : 0;
      native.render(
        scene,
        [{ ...view, clearColor: [0, 0, 0, 0] }],
        undefined,
        target,
      );
      ref.setRenderTarget(rt);
      ref.render(rs, cam);
      ref.setRenderTarget(null);
      const actual = new Float32Array(await native.readPixels(target));
      const words = await ref.readRenderTargetPixelsAsync(
        rt,
        0,
        0,
        width,
        height,
      );
      const reference = [];
      for (let i = 0; i < width * height * 4; i++)
        reference.push(T.DataUtils.fromHalfFloat(words[i]));
      rows.push({
        op: "frontFacing",
        back,
        actual: [...actual],
        reference,
        width,
        height,
      });
      scene.remove(mesh);
      nativeMat.dispose();
    }
  } finally {
    target.dispose();
    rt.dispose();
    quad.dispose();
    refMat.dispose();
  }
  return rows;
}

window.shaderScreenBindingsProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await native.initialize({
    canvas: document.createElement("canvas"),
  });
  await ref.init();
  ref.outputColorSpace = T.LinearSRGBColorSpace;
  ref.toneMapping = T.NoToneMapping;
  ref.setClearColor(new T.Color(0, 0, 0), 0);
  const screen = await runScreenRows(native, ref, gpu);
  const facing = await runFacingRows(native, ref);
  native.dispose();
  await ref.dispose();
  return { screen, facing };
};
document.body.dataset.shaderScreenBindings = "ready";
