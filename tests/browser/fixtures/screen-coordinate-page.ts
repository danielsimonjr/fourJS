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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/screen-coordinate-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function probe(gpu: boolean, readViewport = false, switchCases = false) {
  const r187 = recorded.inOrder(
    `${gpu ? "webgpu" : "webgl"} ${readViewport ? "viewport" : switchCases ? "switch" : "coordinate"}`,
  );
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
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
  const frames = [];
  try {
    for (const [w, h] of [
      [4, 3],
      [6, 4],
    ]) {
      const key = w === 4 ? 0.5 : 1.5;
      const target = new RenderTarget({ width: w, height: h });
      try {
        const expected = r187<number[]>("frame");
        native.renderEffect({
          kind: "effect",
          source: source.colorTexture,
          target,
          effect: {
            kind: "graph",
            graph,
            ...(switchCases && { uniforms: { key } }),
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
            ...(switchCases && { uniforms: { key } }),
          },
        });
        const crop = [...new Uint8Array(await native.readPixels(target))];
        const referenceCrop = readViewport ? r187<number[]>("crop") : [];
        frames.push({ w, h, actual, expected, crop, referenceCrop });
      } finally {
        target.dispose();
      }
    }
    return frames;
  } finally {
    source.dispose();
    native.dispose();
  }
}

async function remainderProbe(gpu: boolean) {
  const r187 = recorded.inOrder(`${gpu ? "webgpu" : "webgl"} remainder`);
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const source = new RenderTarget({ width: 2, height: 2 });
  const blank = new Scene(),
    view = createFullscreenViewport(new OrthographicCamera());
  native.render(blank, [view], undefined, source);
  const rows = [];
  const cases = [
    {
      name: "screenDPR",
      native: (b: ShaderGraphBuilder) => {
        const scale = b.screenDPR().divide(3);
        const uv = b.viewportUV();
        return b.vec4(scale, uv.swizzle("x"), uv.swizzle("y"), 1);
      },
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
    },
    {
      name: "viewportCoordinate",
      native: (b: ShaderGraphBuilder) => {
        const metric = b.viewportCoordinate().divide(8);
        return b.vec4(metric.swizzle("x"), metric.swizzle("y"), 0, 1);
      },
    },
    {
      name: "viewportUV",
      native: (b: ShaderGraphBuilder) => {
        const metric = b.viewportUV();
        return b.vec4(metric.swizzle("x"), metric.swizzle("y"), 0, 1);
      },
    },
    {
      name: "screenUV",
      native: (b: ShaderGraphBuilder) => {
        const metric = b.screenUV();
        return b.vec4(metric.swizzle("x"), metric.swizzle("y"), 0, 1);
      },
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
  try {
    for (const pass of passes) {
      native.resize(8, 8, pass.dpr);
      const { w, h, rect } = pass;
      for (const row of cases) {
        const b = new ShaderGraphBuilder("screen");
        b.output.color = row.native(b);
        const graph = b.graph();
        const target = new RenderTarget({ width: w, height: h });
        try {
          const expected = r187<number[]>(row.name);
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
        }
      }
    }
    return rows;
  } finally {
    source.dispose();
    native.dispose();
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
