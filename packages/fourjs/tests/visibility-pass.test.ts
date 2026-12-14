import { expect, it, vi } from "vitest";
import {
  BufferGeometry,
  buildMeshletLODs,
  planeGeometry,
} from "@fourjs/geometry";
import {
  UnlitMaterial,
  LitMaterial,
  ShadowMaterial,
  StandardMaterial,
  ToonMaterial,
} from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { PerspectiveCamera, Scene } from "@fourjs/scene";
import {
  createRecordingGpu,
  withHostGpu,
} from "../../../tests/integration/helpers/recording-gpu.js";
import { WebgpuVisibilityPass } from "../src/webgpu-visibility-pass.js";
import { WebgpuMeshletDraw } from "../src/webgpu-meshlet-draw.js";
async function setup() {
  const gpu = createRecordingGpu(),
    r = new WebgpuRenderer();
  await withHostGpu(gpu.gpu, () => r.initialize({ canvas: gpu.canvas }));
  return {
    gpu,
    r,
    t: new RenderTarget({ width: 32, height: 16 }),
    p: new WebgpuVisibilityPass(r),
    c: new PerspectiveCamera(),
  };
}
it("retains immutable streams and pipelines, rebuilds changed geometry, handles resize and releases removed resources", async () => {
  const { gpu, r, t, p, c } = await setup(),
    g = planeGeometry(),
    m = new UnlitMaterial(),
    a = new Mesh(g, m),
    b = new Mesh(g, m);
  const input = [{ source: a }, { source: b }];
  p.render(t, c, input);
  const buffers = gpu.countOf("device.createBuffer"),
    pipelines = gpu.countOf("device.createRenderPipeline");
  p.render(t, c, input);
  expect(gpu.countOf("device.createBuffer")).toBe(buffers);
  expect(gpu.countOf("device.createRenderPipeline")).toBe(pipelines);
  expect(gpu.countOf("encoder.beginRenderPass")).toBe(4);
  g.positions = g.positions.slice();
  t.resize(19, 1);
  p.render(t, c, [{ source: a }]);
  expect(gpu.countOf("device.createBuffer")).toBeGreaterThan(buffers);
  expect(gpu.countOf("buffer.destroy")).toBeGreaterThan(0);
  p.render(t, c, [], { clear: [1, 0, 0, 1] });
  expect(() => p.render(t, c, [{ source: a }, { source: a }])).toThrow();
  m.transparent = true;
  expect(() => p.render(t, c, [{ source: a }])).toThrow();
  m.transparent = false;
  for (const key of ["depthTest", "depthWrite", "colorWrite"] as const) {
    m[key] = false;
    expect(() => p.render(t, c, [{ source: a }])).toThrow();
    m[key] = true;
  }
  const points = new BufferGeometry({
    mode: "points",
    positions: Float32Array.of(0, 0, 0),
  });
  expect(() => p.render(t, c, [{ source: new Mesh(points, m) }])).toThrow();
  expect(() =>
    p.render(new RenderTarget({ width: 1, height: 1, depth: false }), c, []),
  ).toThrow();
  expect(() =>
    p.render(new RenderTarget({ width: 1, height: 1, stencil: true }), c, []),
  ).toThrow();
  m.dispose();
  p.render(t, c, [{ source: a }]);
  p.dispose();
  p.dispose();
  expect(() => p.render(t, c, [])).toThrow();
  t.dispose();
  r.dispose();
});
it("reuses resolve shading while distinguishing biased primitive ID and depth rasterization", async () => {
  const { gpu, r, t, p, c } = await setup();
  const material = new UnlitMaterial();
  const mesh = new Mesh(planeGeometry(), material);
  const input = [{ source: mesh }];
  p.render(t, c, input);
  const count = gpu.countOf("device.createRenderPipeline");
  material.polygonOffset = { factor: 1.5, units: 4 };
  p.render(t, c, input);
  expect(gpu.countOf("device.createRenderPipeline")).toBe(count + 1);
  expect(
    gpu.callsOf("device.createRenderPipeline").at(-1)?.args[0],
  ).toMatchObject({ depthStencil: { depthBias: 4, depthBiasSlopeScale: 1.5 } });
  material.polygonOffset = undefined;
  p.render(t, c, input);
  expect(gpu.countOf("device.createRenderPipeline")).toBe(count + 1);
  p.dispose();
  t.dispose();
  mesh.geometry.dispose();
  material.dispose();
  r.dispose();
});
it("selects meshlet commands, falls through missing attributes and handles hidden nodes, material maps and lights", async () => {
  const { gpu, r, t, p, c } = await setup(),
    g = new BufferGeometry({
      positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
    }),
    m = new LitMaterial(),
    a = new Mesh(g, m),
    scene = new Scene();
  scene.add(a);
  const data = buildMeshletLODs(g),
    clusters = new WebgpuMeshletDraw(r, data, m);
  scene.add(clusters.mesh);
  p.render(t, c, [{ source: clusters }, { source: a }]);
  expect(gpu.countOf("pass.drawIndirect")).toBe(1);
  m.map = t.colorTexture;
  p.render(t, c, [{ source: a }]);
  m.map = null;
  a.opacity = 0;
  p.render(t, c, [{ source: a }]);
  a.opacity = 1;
  scene.visible = false;
  p.render(t, c, [{ source: a }]);
  scene.visible = true;
  a.enabled = false;
  p.render(t, c, [{ source: a }]);
  const foreign = await setup();
  expect(() =>
    foreign.p.render(foreign.t, c, [{ source: clusters }]),
  ).toThrow();
  foreign.p.dispose();
  foreign.r.dispose();
  const shadow = new ShadowMaterial();
  expect(() => p.render(t, c, [{ source: new Mesh(g, shadow) }])).toThrow();
  const empty = new BufferGeometry({ positions: new Float32Array() });
  p.render(t, c, [{ source: new Mesh(empty, m) }]);
  g.dispose();
  p.render(t, c, [{ source: a }]);
  clusters.dispose();
  expect(() =>
    clusters.drawVisibleTriangles(
      gpu
        .device!.createCommandEncoder()
        .beginRenderPass({ colorAttachments: [] }),
    ),
  ).toThrow();
  data.geometry.dispose();
  p.dispose();
  t.dispose();
  m.dispose();
  r.dispose();
});
it("releases a partially uploaded vertex stream and retries after index allocation fails", async () => {
  const { gpu, r, t, p, c } = await setup(),
    m = new UnlitMaterial(),
    g = planeGeometry(),
    source = new Mesh(g, m);
  p.render(t, c, []);
  const create = gpu.device!.createBuffer.bind(gpu.device),
    spy = vi.spyOn(gpu.device!, "createBuffer");
  spy.mockImplementationOnce(create).mockImplementationOnce(() => {
    throw new Error("index allocation failed");
  });
  expect(() => p.render(t, c, [{ source }])).toThrow("index allocation failed");
  expect(gpu.countOf("buffer.destroy")).toBeGreaterThan(0);
  spy.mockRestore();
  p.render(t, c, [{ source }]);
  p.dispose();
  t.dispose();
  m.dispose();
  g.dispose();
  r.dispose();
});

it("refuses forward-only material features before drawing and recovers for an opaque surface", async () => {
  const { gpu, r, t, p, c } = await setup();
  const geometry = planeGeometry();
  for (const material of [
    new ToonMaterial(),
    new StandardMaterial({ transmission: 0.5 }),
    new StandardMaterial({ diffuseTransmission: 0.25 }),
    new StandardMaterial({ anisotropy: 0.7 }),
    new StandardMaterial({ iridescence: 1 }),
  ]) {
    const source = new Mesh(geometry, material);
    expect(() => p.render(t, c, [{ source }])).toThrow(/forward renderer/);
    expect(gpu.countOf("encoder.beginRenderPass")).toBe(0);
    material.dispose();
  }
  const material = new StandardMaterial();
  p.render(t, c, [{ source: new Mesh(geometry, material) }]);
  expect(gpu.countOf("encoder.beginRenderPass")).toBe(2);
  p.dispose();
  material.dispose();
  geometry.dispose();
  t.dispose();
  r.dispose();
});
