import { expect, it, vi } from "vitest";
import {
  Texture,
  RenderTarget,
  type EffectRenderPass,
  type Mesh,
  type Renderer,
} from "@fourjs/render";
import {
  NodeMaterialBuilder,
  ShaderGraphBuilder,
  type NodeMaterial,
} from "@fourjs/materials";
import { TextureInspector } from "../src/diagnostics.js";

class Element extends EventTarget {
  attrs = new Map<string, string>();
  textContent: string | null = null;
  children: Element[] = [];
  value = "";
  removed = false;
  hidden = false;
  putImageData = vi.fn();
  clearRect = vi.fn();
  ownerDocument = { createElement: () => new Element() };
  getContext() {
    return {
      createImageData: (width: number, height: number) => ({
        data: new Uint8ClampedArray(4 * width * height),
      }),
      putImageData: this.putImageData,
      clearRect: this.clearRect,
    };
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  append(...els: Element[]) {
    this.children.push(...els);
  }
  remove() {
    this.removed = true;
  }
}
const gpu = () => ({
  render: vi.fn<Renderer["render"]>(),
  renderEffect: vi.fn<(_pass: EffectRenderPass) => void>(),
  readPixels: vi.fn(() =>
    Promise.resolve(new Uint8Array([1, 2, 3, 255, 4, 5, 6, 255]).buffer),
  ),
});
const tex = () => new Texture({ width: 1, height: 2, data: new Uint8Array(8) });
it("shares reads, flips rows and releases only the inspector's targets", async () => {
  const host = new Element(),
    renderer = gpu(),
    source = tex(),
    next = tex(),
    inspect = new TextureInspector(host, renderer, 1, 2);
  await inspect.refresh();
  inspect.remove("missing");
  expect(inspect.selected).toBeNull();
  inspect.add("A", source);
  const frame = inspect.refresh();
  expect(inspect.refresh()).toBe(frame);
  await frame;
  const [select, canvas, status] = host.children[0].children;
  expect(canvas.putImageData.mock.calls[0][0].data).toEqual(
    Uint8ClampedArray.of(4, 5, 6, 255, 1, 2, 3, 255),
  );
  expect(status.textContent).toBe("1 × 2");
  inspect.add("B", next);
  inspect.add("B", source);
  select.value = "B";
  select.dispatchEvent(new Event("change"));
  await inspect.refresh();
  expect(inspect.selected).toBe("B");
  inspect.add("B", next);
  await inspect.refresh();
  next.dispose();
  await expect(inspect.refresh()).rejects.toThrow(/disposed/);
  expect(status.textContent).toMatch(/disposed/);
  inspect.remove("B");
  await inspect.refresh();
  expect(inspect.selected).toBe("A");
  inspect.remove("A");
  await inspect.refresh();
  expect(inspect.selected).toBeNull();
  expect(status.textContent).toBe("");
  await expect(inspect.select("gone")).rejects.toThrow(/Unknown/);
  inspect.dispose();
  inspect.dispose();
  expect(source.disposed).toBe(false);
  expect(host.children[0].removed).toBe(true);
  source.dispose();
});
it("skips stale selections before drawing or painting and waits for pending GPU work on disposal", async () => {
  const renderer = gpu(),
    host = new Element(),
    inspect = new TextureInspector(host, renderer, 1, 2),
    source = tex();
  let settle!: () => void;
  const started = new Promise<void>((resolve) =>
    renderer.readPixels.mockImplementationOnce(() => {
      resolve();
      return new Promise<ArrayBuffer>((done) => {
        settle = () => done(new ArrayBuffer(8));
      });
    }),
  );
  inspect.add("one", source);
  inspect.add("two", source);
  const stale = inspect.select("two");
  await started;
  const pending = inspect.select("one");
  inspect.dispose();
  settle();
  await Promise.all([stale, pending]);
  expect(host.children[0].children[1].putImageData).not.toHaveBeenCalled();
  expect(renderer.readPixels).toHaveBeenCalledTimes(1);
  expect(source.disposed).toBe(false);
  source.dispose();
});
it("rejects unsupported sources and invalid preview sizes", async () => {
  const renderer = gpu(),
    host = new Element();
  expect(() => new TextureInspector(host, renderer, 0, 2)).toThrow(
    /dimensions/,
  );
  const broken = new Element();
  Object.assign(broken.ownerDocument, {
    createElement: () => ({ getContext: () => null }),
  });
  expect(() => new TextureInspector(broken, renderer)).toThrow(/2D canvas/);
  const inspect = new TextureInspector(host, renderer),
    t = tex();
  const disposed = tex();
  disposed.dispose();
  expect(() => inspect.add("bad", disposed)).toThrow();
  expect(() =>
    inspect.add("Integer volume", {
      id: "unsigned-volume",
      version: 1,
      width: 1,
      height: 1,
      depth: 2,
      disposed: false,
      dimension: "3d",
      format: "r32uint",
      data: null,
    }),
  ).toThrow();
  expect(() => inspect.add("", t)).toThrow();
  inspect.dispose();
  expect(() => inspect.add("late", t)).toThrow();
  await expect(inspect.select(null)).rejects.toThrow();
  t.dispose();
});
it("switches numeric formats and releases preview materials while preserving their textures", async () => {
  const renderer = gpu();
  const inspector = new TextureInspector(new Element(), renderer, 1, 2);
  const source = tex();
  const material = () => {
    const [scene] = renderer.render.mock.lastCall!;
    return (scene.children[0] as Mesh<NodeMaterial>).material;
  };
  inspector.add("Data", source);
  await inspector.refresh();
  const color = material();
  const compiled = [];
  for (const format of ["rgba8sint", "rgba8uint"] as const) {
    source.source = {
      width: 3,
      height: 1,
      format,
      filter: "nearest",
      data: new Uint8Array(12),
    };
    await inspector.refresh();
    const preview = material();
    expect(preview.getTexture(preview.reflection.textures[0].name)).toBe(
      source,
    );
    expect(Array.from(preview.getUniform("sourceSize"))).toEqual([3, 1]);
    compiled.push(preview);
  }
  // Device-local storage exposes its dimensions and format without CPU texels.
  inspector.add("Data", {
    id: "scalar",
    version: 0,
    width: 2,
    height: 1,
    disposed: false,
    format: "r32uint",
    data: null,
  });
  await inspector.refresh();
  const scalar = material();
  expect(scalar.graph.nodes).toContainEqual(
    expect.objectContaining({
      kind: "swizzle",
      pattern: "xxx",
    }),
  );
  compiled.push(scalar);
  source.source = {
    width: 1,
    height: 2,
    format: "rgba8sint",
    filter: "nearest",
    data: new Uint8Array(8),
  };
  inspector.add("Data", source);
  await inspector.refresh();
  expect(material()).toBe(compiled[0]);
  expect(Array.from(material().getUniform("sourceSize"))).toEqual([1, 2]);
  inspector.remove("Data");
  expect(
    material().getTexture(material().reflection.textures[0].name),
  ).toBeNull();
  inspector.dispose();
  expect([color, ...compiled].every((preview) => preview.disposed)).toBe(true);
  expect(source.disposed).toBe(false);
  source.dispose();
});

it("surfaces GPU read failures from automatic selections and retries after removal", async () => {
  const host = new Element(),
    renderer = gpu(),
    inspector = new TextureInspector(host, renderer, 1, 2),
    source = tex();
  renderer.readPixels.mockRejectedValueOnce(new Error("Readback failed"));
  inspector.add("first", source);
  inspector.add("second", source);
  await expect(inspector.refresh()).rejects.toThrow("Readback failed");
  const [select, , status] = host.children[0].children;
  expect(status.textContent).toMatch(/Readback failed/);
  renderer.readPixels.mockRejectedValueOnce(new Error("Fallback failed"));
  inspector.remove("first");
  await expect(inspector.refresh()).rejects.toThrow("Fallback failed");
  select.dispatchEvent(new Event("change"));
  await inspector.refresh();
  expect(status.textContent).toBe("1 × 2");
  inspector.dispose();
  source.dispose();
});

it("refreshes graph inputs and releases owned targets after readback", async () => {
  const renderer = gpu(),
    host = new Element(),
    view = new TextureInspector(host, renderer, 1, 2);
  const graph = new ShaderGraphBuilder("screen");
  graph.output.color = graph.sampler("source");
  const effect = { kind: "graph" as const, graph: graph.graph() };
  const source = new RenderTarget({ width: 3, height: 2 });
  expect(() => view.addGraph("", effect, source.colorTexture)).toThrow(/named/);
  view.addGraph("Mask", effect, source.colorTexture);
  await view.refresh();
  const sampled = renderer.renderEffect.mock.calls[0][0].target!;
  expect([sampled.width, sampled.height]).toEqual([3, 2]);
  source.resize(4, 1);
  let settle!: (data: ArrayBuffer) => void;
  const started = new Promise<void>((resolve) =>
    renderer.readPixels.mockImplementationOnce(() => {
      resolve();
      return new Promise((done) => {
        settle = done;
      });
    }),
  );
  const draw = view.refresh();
  await started;
  expect([sampled.width, sampled.height]).toEqual([4, 1]);
  view.addGraph("Mask", effect, source.colorTexture);
  expect(sampled.disposed).toBe(false);
  settle(new ArrayBuffer(8));
  await draw;
  await view.refresh();
  expect(sampled.disposed).toBe(true);
  const replacement = renderer.renderEffect.mock.calls.at(-2)![0].target!;
  view.remove("Mask");
  expect(replacement.disposed).toBe(true);
  expect(source.disposed).toBe(false);
  view.addGraph("Last", effect, source.colorTexture);
  await view.refresh();
  const last = renderer.renderEffect.mock.calls.at(-2)![0].target!;
  view.dispose();
  expect(last.disposed).toBe(true);
  expect(() => view.addGraph("Late", effect, source.colorTexture)).toThrow();
  source.dispose();
});

it("moves the live preview over the viewport and adjusts the divider without GPU work", async () => {
  const host = new Element(),
    viewport = Object.assign(new Element(), {
      clientWidth: 1,
      clientHeight: 2,
    }),
    renderer = gpu();
  const view = new TextureInspector(host, renderer, 1, 2, viewport),
    source = tex();
  const [, thumbnail, , mode, slider] = host.children[0].children;
  const [overlay] = viewport.children;
  view.add("Color", source);
  await view.refresh();
  expect(thumbnail.putImageData).toHaveBeenCalledTimes(1);
  mode.value = "split";
  mode.dispatchEvent(new Event("change"));
  await view.refresh();
  expect(overlay.putImageData).toHaveBeenCalledTimes(1);
  slider.value = "100";
  slider.dispatchEvent(new Event("input"));
  expect(overlay.clearRect).toHaveBeenLastCalledWith(0, 0, 1, 2);
  expect(renderer.readPixels).toHaveBeenCalledTimes(2);
  viewport.clientWidth = 2;
  await view.setDisplay("fullscreen");
  expect(overlay.attrs.get("width")).toBe("2");
  expect(overlay.attrs.get("height")).toBe("2");
  await view.setDisplay("preview");
  expect(thumbnail.putImageData).toHaveBeenCalledTimes(2);
  expect(() => view.setDisplay("broken" as "split")).toThrow(/mode/);
  view.remove("Color");
  slider.dispatchEvent(new Event("input"));
  view.dispose();
  expect(overlay.removed).toBe(true);
  await expect(view.setDisplay("split")).rejects.toThrow(/viewport/);
  source.dispose();

  const plain = new TextureInspector(host, renderer);
  await plain.setDisplay("preview");
  await expect(plain.setDisplay("split")).rejects.toThrow(/viewport/);
  plain.dispose();
  const broken = Object.assign(new Element(), {
    clientWidth: 1,
    clientHeight: 1,
  });
  Object.assign(broken.ownerDocument, {
    createElement: () => ({ getContext: () => null }),
  });
  expect(() => new TextureInspector(host, renderer, 1, 2, broken)).toThrow(
    /overlay/,
  );
});

it("selects array layers, remembers each entry and clamps its layer after a resize", async () => {
  const host = new Element(),
    renderer = gpu(),
    view = new TextureInspector(host, renderer, 1, 2);
  const atlas = new Texture({
    width: 1,
    height: 2,
    depth: 3,
    dimension: "array",
    data: new Uint8Array(24),
  });
  const color = tex();
  const label = host.children[0].children.at(-1)!;
  const input = label.children[1];
  const active = () =>
    (renderer.render.mock.lastCall![0].children[0] as Mesh<NodeMaterial>)
      .material;
  expect(label.hidden).toBe(true);
  await expect(view.setLayer(0)).rejects.toThrow(/selected array/);
  view.add("Atlas", atlas);
  view.add("Color", color);
  await view.refresh();
  expect(label.hidden).toBe(false);
  expect(input.attrs.get("max")).toBe("2");
  expect(input.value).toBe("0");
  await view.setLayer(2);
  const material = active();
  expect(material.getUniform("layer")[0]).toBe(2);
  expect(material.getTexture("preview")).toBe(atlas);
  expect(input.value).toBe("2");
  for (const layer of [-1, 1.5, 3])
    await expect(view.setLayer(layer)).rejects.toThrow(/in-range/);
  input.value = "1";
  input.dispatchEvent(new Event("change"));
  await view.refresh();
  expect(material.getUniform("layer")[0]).toBe(1);
  input.value = "";
  input.dispatchEvent(new Event("change"));
  await Promise.resolve();
  expect(input.value).toBe("1");
  await view.select("Color");
  expect(label.hidden).toBe(true);
  expect(material.getTexture("preview")).toBeNull();
  await view.select("Atlas");
  expect(active()).toBe(material);
  expect(input.value).toBe("1");
  atlas.source = {
    width: 1,
    height: 1,
    depth: 1,
    dimension: "array",
    data: new Uint8Array(4),
  };
  await view.refresh();
  expect(input.value).toBe("0");
  expect(material.getUniform("layer")[0]).toBe(0);
  atlas.source = {
    width: 1,
    height: 1,
    depth: 1,
    dimension: "3d",
    data: new Uint8Array(4),
  };
  await view.refresh();
  expect(input.attrs.get("aria-label")).toBe("Volume slice");
  expect(active().getUniform("layer")[0]).toBe(0.5);
  expect(active().getTexture("preview")).toBe(atlas);
  expect(material.getTexture("preview")).toBeNull();
  atlas.source = {
    width: 1,
    height: 1,
    depth: 4,
    dimension: "3d",
    data: new Uint8Array(16),
  };
  await view.setLayer(3);
  expect(active().getUniform("layer")[0]).toBe(0.875);
  await expect(view.setLayer(4)).rejects.toThrow(/in-range/);
  view.remove("Atlas");
  await view.refresh();
  expect(label.hidden).toBe(true);
  expect(material.getTexture("preview")).toBeNull();
  view.dispose();
  expect(material.disposed).toBe(true);
  expect(atlas.disposed).toBe(false);
  atlas.dispose();
  color.dispose();
});

it("releases replaced expression previews after readback and preserves their owner", async () => {
  const renderer = gpu(),
    inspect = new TextureInspector(new Element(), renderer, 1, 2);
  const b = new NodeMaterialBuilder(),
    value = b.uniform("gain", "float");
  b.output.color = b.vec4(value, 0, 0, 1);
  const source = b.build({ uniforms: { gain: 0.5 } });
  const previews: NodeMaterial[] = [];
  renderer.render.mockImplementation((scene) => {
    const material = (scene.children[0] as Mesh<NodeMaterial>).material;
    if (material.reflection.uniforms.some((u) => u.name === "gain"))
      previews.push(material);
  });
  let finish!: () => void;
  const started = new Promise<void>((resolve) =>
    renderer.readPixels.mockImplementationOnce(() => {
      resolve();
      return new Promise<ArrayBuffer>((accept) => {
        finish = () => accept(new ArrayBuffer(8));
      });
    }),
  );
  try {
    inspect.addExpression("Signal", source, value.nodeId);
    const pending = inspect.refresh();
    await started;
    expect(() => inspect.addExpression("Signal", source, -1)).toThrow();
    inspect.addExpression("Signal", source, value.nodeId, (v) =>
      v.multiply(0.5),
    );
    expect(previews[0].disposed).toBe(false);
    finish();
    await pending;
    await inspect.refresh();
    expect(previews[0].disposed).toBe(true);
    const current = previews[1];
    expect(current.getUniform("gain")[0]).toBe(0.5);
    inspect.remove("Signal");
    expect(current.disposed).toBe(true);
    expect(source.disposed).toBe(false);
    inspect.dispose();
    expect(() => inspect.addExpression("late", source, value.nodeId)).toThrow(
      /live inspector/,
    );
  } finally {
    inspect.dispose();
    source.dispose();
  }
});

it("selects a world-axis cube face and restores it when returning to the texture", async () => {
  const host = new Element(),
    renderer = gpu(),
    view = new TextureInspector(host, renderer, 1, 2);
  const cube = new Texture({
      dimension: "cube",
      width: 1,
      height: 1,
      data: new Uint8Array(24),
    }),
    plain = tex();
  const label = host.children[0].children.find(
    (element) => element.textContent === "Cube face",
  )!;
  const select = label.children[0];
  try {
    view.add("Faces", cube);
    view.add("Plain", plain);
    await view.refresh();
    expect(label.hidden).toBe(false);
    expect(select.children.map((option) => option.textContent)).toEqual([
      "+X",
      "−X",
      "+Y",
      "−Y",
      "+Z",
      "−Z",
    ]);
    select.value = "4";
    select.dispatchEvent(new Event("change"));
    await view.refresh();
    const mat = (
      renderer.render.mock.lastCall![0].children[0] as Mesh<NodeMaterial>
    ).material;
    expect([...mat.getUniform("forward")]).toEqual([0, 0, 1]);
    const right = mat.getUniform("right");
    expect(right[0]).toBe(-1);
    await expect(view.setLayer(6)).rejects.toThrow(/in-range/);
    await view.select("Plain");
    expect(label.hidden).toBe(true);
    await view.select("Faces");
    expect(select.value).toBe("4");
  } finally {
    view.dispose();
    cube.dispose();
    plain.dispose();
  }
});
