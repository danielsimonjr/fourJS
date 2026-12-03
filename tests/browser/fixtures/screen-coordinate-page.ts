import { ShaderGraphBuilder, shaderScreenNode } from "@fourjs/materials";
import { RenderTarget, shaderRenderOutput } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import {
  Fn,
  float,
  Switch,
  uniform,
  uv,
  vec3,
  screenCoordinate,
  screenSize,
  screenDPR,
  screenUV,
  viewport,
  viewportCoordinate,
  viewportSize,
  viewportUV,
  vec4,
} from "three/tsl";
import RenderOutputNode from "three/src/nodes/display/RenderOutputNode.js";
import ScreenNode from "three/src/nodes/display/ScreenNode.js";

async function probe(gpu: boolean, readViewport = false, switchCases = false) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await ref.init();
  const source = new RenderTarget({ width: 2, height: 2 });
  const blank = new Scene(),
    view = createFullscreenViewport(new OrthographicCamera());
  native.render(blank, [view], undefined, source);
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.vec4(
    b.screenCoordinate().divide(b.screenSize()),
    b.screenSize().swizzle("x").divide(8),
    1,
  );
  if (readViewport) b.output.color = b.viewport().divide(8);
  if (switchCases) {
    const key = b.uv().swizzle("x").multiply(4).floor().add(0.5);
    const value = b.switchValue(
      key,
      [
        { labels: [b.uniform("key", "float")], value: [1, 0, 0] },
        { labels: [0.5, 2.5], value: [0, 1, 0] },
      ],
      [0, 0, 1],
    );
    b.output.color = b.vec4(value, 1);
  }
  const graph = b.graph();
  const scene = new T.Scene(),
    cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  cam.position.z = 2;
  const quad = new T.PlaneGeometry(2, 2),
    mat = new T.MeshBasicNodeMaterial();
  mat.fragmentNode = vec4(
    screenCoordinate.div(screenSize),
    screenSize.x.div(8),
    1,
  );
  if (readViewport) mat.fragmentNode = viewport.div(8);
  const changing = uniform(0.5);
  if (switchCases)
    mat.fragmentNode = Fn(() => {
      const value = vec3(0).toVar();
      Switch(uv().x.mul(4).floor().add(0.5))
        .Case(changing, () => {
          value.assign(vec3(1, 0, 0));
        })
        .Case(float(0.5), float(2.5), () => {
          value.assign(vec3(0, 1, 0));
        })
        .Default(() => {
          value.assign(vec3(0, 0, 1));
        });
      return vec4(value, 1);
    })();
  scene.add(new T.Mesh(quad, mat));
  const frames = [];
  try {
    for (const [w, h] of [
      [4, 3],
      [6, 4],
    ]) {
      const target = new RenderTarget({ width: w, height: h }),
        rt = new T.RenderTarget(w, h);
      rt.texture.colorSpace = T.NoColorSpace;
      try {
        changing.value = w === 4 ? 0.5 : 1.5;
        ref.setRenderTarget(rt);
        ref.render(scene, cam);
        const raw = await ref.readRenderTargetPixelsAsync(rt, 0, 0, w, h);
        const expected: number[] = [];
        for (let y = 0; y < h; y++) {
          const row = gpu ? h - 1 - y : y;
          expected.push(...raw.slice(row * w * 4, (row + 1) * w * 4));
        }
        native.renderEffect({
          kind: "effect",
          source: source.colorTexture,
          target,
          effect: {
            kind: "graph",
            graph,
            ...(switchCases && { uniforms: { key: changing.value } }),
          },
        });
        const actual = [...new Uint8Array(await native.readPixels(target))];
        const rect = { x: 1, y: 1, width: 2, height: 1 };
        native.render(
          blank,
          [{ ...view, clearColor: [0, 0, 0, 1] }],
          undefined,
          target,
        );
        native.renderEffect({
          kind: "effect",
          source: source.colorTexture,
          target,
          rect,
          effect: {
            kind: "graph",
            graph,
            ...(switchCases && { uniforms: { key: changing.value } }),
          },
        });
        const crop = [...new Uint8Array(await native.readPixels(target))];
        let referenceCrop: number[] = [];
        if (readViewport) {
          rt.viewport.set(
            rect.x,
            h - rect.y - rect.height,
            rect.width,
            rect.height,
          );
          ref.setRenderTarget(null);
          ref.setRenderTarget(rt);
          ref.render(scene, cam);
          const partial = await ref.readRenderTargetPixelsAsync(rt, 0, 0, w, h);
          // Select a covered fragment; the viewport value is constant across the rectangle.
          for (let i = 0; i < partial.length; i += 4)
            if (partial[i] !== 0) {
              referenceCrop = Array.from(partial.slice(i, i + 4));
              break;
            }
        }
        frames.push({ w, h, actual, expected, crop, referenceCrop });
      } finally {
        target.dispose();
        rt.dispose();
      }
    }
    return frames;
  } finally {
    source.dispose();
    native.dispose();
    quad.dispose();
    mat.dispose();
    await ref.dispose();
  }
}

async function remainderProbe(gpu: boolean) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await ref.init();
  const source = new RenderTarget({ width: 2, height: 2 });
  const blank = new Scene(),
    view = createFullscreenViewport(new OrthographicCamera());
  native.render(blank, [view], undefined, source);
  ref.outputColorSpace = T.LinearSRGBColorSpace;
  const rows = [];
  const cases = [
    {
      name: "screenDPR",
      native: (b: ShaderGraphBuilder) => {
        const scale = b.screenDPR().divide(3);
        const uv = b.viewportUV();
        return b.vec4(scale, uv.swizzle("x"), uv.swizzle("y"), 1);
      },
      ref: () => vec4(screenDPR.div(3), viewportUV.x, viewportUV.y, 1),
    },
    {
      name: "viewportSize",
      native: (b: ShaderGraphBuilder) => {
        const metric = b.viewportSize().divide(8);
        return b.vec4(
          metric.swizzle("x"),
          metric.swizzle("y"),
          b.viewportUV().swizzle("x"),
          1,
        );
      },
      ref: () => {
        const m = viewportSize.div(8);
        return vec4(m.x, m.y, viewportUV.x, 1);
      },
    },
    {
      name: "viewportCoordinate",
      native: (b: ShaderGraphBuilder) => {
        const metric = b.viewportCoordinate().divide(8);
        return b.vec4(metric.swizzle("x"), metric.swizzle("y"), 0, 1);
      },
      ref: () => {
        const m = viewportCoordinate.div(8);
        return vec4(m.x, m.y, 0, 1);
      },
    },
    {
      name: "viewportUV",
      native: (b: ShaderGraphBuilder) => {
        const metric = b.viewportUV();
        return b.vec4(metric.swizzle("x"), metric.swizzle("y"), 0, 1);
      },
      ref: () => vec4(viewportUV.x, viewportUV.y, 0, 1),
    },
    {
      name: "screenUV",
      native: (b: ShaderGraphBuilder) => {
        const metric = b.screenUV();
        return b.vec4(metric.swizzle("x"), metric.swizzle("y"), 0, 1);
      },
      ref: () => vec4(screenUV.x, screenUV.y, 0, 1),
    },
    {
      name: "ScreenNode",
      native: (b: ShaderGraphBuilder) => {
        const metric = shaderScreenNode(b, "size").divide(8);
        return b.vec4(
          metric.swizzle("x"),
          metric.swizzle("y"),
          b.viewportUV().swizzle("y"),
          1,
        );
      },
      ref: () => {
        const m = new ScreenNode(ScreenNode.SIZE).div(8);
        return vec4(m.x, m.y, viewportUV.y, 1);
      },
    },
    {
      name: "RenderOutputNode",
      native: (b: ShaderGraphBuilder) => {
        const mapped = shaderRenderOutput(b, b.vec4(0.75, 0.2, 0.1, 1), {
          toneMapping: "reinhard",
          outputColorSpace: "srgb",
          premultipliedAlpha: false,
        });
        const uv = b.viewportUV();
        return b.vec4(
          mapped.swizzle("x").multiply(uv.swizzle("x")),
          mapped.swizzle("y").multiply(uv.swizzle("y")),
          mapped.swizzle("z"),
          mapped.swizzle("w"),
        );
      },
      ref: () => {
        const output = new RenderOutputNode(
          vec4(0.75, 0.2, 0.1, 1),
          T.ReinhardToneMapping,
          T.SRGBColorSpace,
        );
        output.premultipliedAlpha = false;
        return vec4(
          output.x.mul(viewportUV.x),
          output.y.mul(viewportUV.y),
          output.z,
          output.w,
        );
      },
    },
  ] as const;
  const passes = [
    {
      dpr: 1,
      w: 4,
      h: 4,
      rect: { x: 1, y: 1, width: 2, height: 2 },
    },
    {
      dpr: 2,
      w: 6,
      h: 4,
      rect: { x: 1, y: 1, width: 3, height: 2 },
    },
  ] as const;
  const scene = new T.Scene();
  const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  cam.position.z = 2;
  const quad = new T.PlaneGeometry(2, 2);
  try {
    for (const pass of passes) {
      native.resize(8, 8, pass.dpr);
      ref.setPixelRatio(pass.dpr);
      const { w, h, rect } = pass;
      for (const row of cases) {
        // r187 RenderOutputNode stays off the clear color at pixel ratio 1.
        // After setPixelRatio(2) that class writes black on this renderer while
        // the screen-metric rows still match, so the class comparison stays at 1.
        if (row.name === "RenderOutputNode" && pass.dpr !== 1) continue;
        const b = new ShaderGraphBuilder("screen");
        b.output.color = row.native(b);
        const graph = b.graph();
        const mat = new T.MeshBasicNodeMaterial();
        mat.fragmentNode = row.ref();
        const mesh = new T.Mesh(quad, mat);
        scene.remove(...scene.children);
        scene.add(mesh);
        const target = new RenderTarget({ width: w, height: h });
        const rt = new T.RenderTarget(w, h);
        rt.texture.colorSpace = T.NoColorSpace;
        try {
          rt.viewport.set(
            rect.x,
            h - rect.y - rect.height,
            rect.width,
            rect.height,
          );
          ref.setRenderTarget(rt);
          ref.render(scene, cam);
          const refRaw = await ref.readRenderTargetPixelsAsync(rt, 0, 0, w, h);
          const expected: number[] = [];
          for (let y = 0; y < h; y++) {
            const rowY = gpu ? h - 1 - y : y;
            expected.push(...refRaw.slice(rowY * w * 4, (rowY + 1) * w * 4));
          }
          native.render(
            blank,
            [{ ...view, clearColor: [0, 0, 0, 1] }],
            undefined,
            target,
          );
          native.renderEffect({
            kind: "effect",
            source: source.colorTexture,
            target,
            rect,
            effect: { kind: "graph", graph },
          });
          ref.setRenderTarget(null);
          const full = [...new Uint8Array(await native.readPixels(target))];
          const pick = (buffer: number[]) => {
            const crop: number[] = [];
            for (let y = rect.y; y < rect.y + rect.height; y++)
              for (let x = rect.x; x < rect.x + rect.width; x++) {
                const i = 4 * (y * w + x);
                crop.push(...buffer.slice(i, i + 4));
              }
            return crop;
          };
          rows.push({
            name: row.name,
            dpr: pass.dpr,
            cropWidth: rect.width,
            cropHeight: rect.height,
            actual: pick(full),
            expected: pick(expected),
          });
        } finally {
          target.dispose();
          rt.dispose();
          mat.dispose();
        }
      }
    }
    return rows;
  } finally {
    source.dispose();
    native.dispose();
    quad.dispose();
    await ref.dispose();
  }
}

declare global {
  interface Window {
    screenCoordinateProbe: typeof probe;
    screenRemainderProbe: typeof remainderProbe;
  }
}
window.screenCoordinateProbe = probe;
window.screenRemainderProbe = remainderProbe;
document.body.dataset.screenCoordinate = "ready";
