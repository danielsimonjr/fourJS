import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Texture, RenderTarget, NullRenderer } from "@fourjs/render";
import { expect, it } from "vitest";
import {
  MemoryInspector,
  PerformanceInspector,
  type InspectorBackendMemoryDescription,
} from "../src/diagnostics.js";

class Element extends EventTarget {
  children: Element[] = [];
  textContent: string | null = null;
  removed = false;
  ownerDocument = { createElement: () => new Element() };
  append(...items: Element[]) {
    this.children.push(...items);
  }
  setAttribute(_name: string, _value: string) {}
  remove() {
    this.removed = true;
  }
}
it("samples allocation, resize and disposal without counting target attachments twice", () => {
  const host = new Element(),
    inspector = new MemoryInspector(host),
    baseline = inspector.sample();
  const geometry = new BufferGeometry({ positions: new Float32Array(9) }),
    texture = new Texture({ width: 16, height: 16 }),
    target = new RenderTarget({ width: 2, height: 2, depth: false }),
    material = new UnlitMaterial();
  try {
    const current = inspector.sample();
    expect(current.geometries - baseline.geometries).toBe(1);
    expect(current.geometryBytes - baseline.geometryBytes).toBe(36);
    expect(current.renderTargets - baseline.renderTargets).toBe(1);
    expect(current.targetBytes - baseline.targetBytes).toBe(16);
    expect(current.textures - baseline.textures).toBe(1);
    expect(current.textureBytes - baseline.textureBytes).toBe(1024);
    expect(current.totalBytes - baseline.totalBytes).toBe(1076);
    expect(current.materials - baseline.materials).toBe(1);
    target.resize(4, 2);
    expect(inspector.sample().totalBytes - current.totalBytes).toBe(16);
    const table = host.children[0].children[2];
    expect(table.children[2].children[2].textContent).toBe("1 KB");
    expect(table.children[4].children[2].textContent).toBe("—");
  } finally {
    geometry.dispose();
    texture.dispose();
    target.dispose();
    material.dispose();
  }
  expect(inspector.sample()).toEqual(baseline);
  inspector.dispose();
  expect(host.children[0].removed).toBe(true);
  expect(inspector.history).toEqual([]);
  expect(() => inspector.sample()).toThrow(/disposed/);
});
it("adds backend program, buffer and texture rows from the application's own description", () => {
  const host = new Element();
  let described: InspectorBackendMemoryDescription = {
    programs: ["unlit"],
    buffers: [{ byteLength: 36 }],
    textures: [{ width: 4, height: 4 }],
    targets: [],
  };
  const panel = new MemoryInspector(host, new NullRenderer(), () => described);
  try {
    const first = panel.sample();
    expect(first.backend).toEqual({
      programs: 1,
      buffers: 1,
      bufferBytes: 36,
      textures: 1,
      textureBytes: 64,
      targets: 0,
      targetColorBytes: 0,
      targetDepthBytes: 0,
      totalBytes: 100,
    });
    const table = host.children[0].children[2];
    const backendRows = table.children.slice(-3);
    expect(backendRows.map((row) => row.children[1].textContent)).toEqual([
      "1",
      "1",
      "1",
    ]);
    expect(backendRows[0].children[2].textContent).toBe("—");
    expect(backendRows[1].children[2].textContent).toBe("36 Bytes");
    expect(backendRows[2].children[2].textContent).toBe("64 Bytes");
    described = {
      programs: ["unlit", "lit"],
      buffers: [{ byteLength: 36 }],
      textures: [{ width: 8, height: 8 }],
      targets: [{ width: 4, height: 4, samples: 4 }],
    };
    const second = panel.sample();
    expect(second.backend?.programs).toBe(2);
    expect(second.backend?.textureBytes).toBe(8 * 8 * 4 + 320);
    expect(second.backend?.totalBytes).toBe(36 + 256 + 320);
  } finally {
    panel.dispose();
  }
});

it("keeps optional renderer cache counts separate from described bytes and history", () => {
  const host = new Element();
  const backend = new NullRenderer();
  const fallback = new MemoryInspector(host, backend);
  const baseline = fallback.sample();
  expect(baseline.renderer).toBeUndefined();
  expect(host.children[0].children[2].children).toHaveLength(5);
  fallback.dispose();

  const allocations = {
    geometries: 3,
    textures: 2,
    renderTargets: 1,
    targetColorBytes: 128,
  };
  const panel = new MemoryInspector(
    host,
    Object.assign(backend, { getResourceAllocations: () => allocations }),
  );
  try {
    expect(panel.sample()).toEqual({ ...baseline, renderer: allocations });
    expect(panel.history).toEqual([baseline.totalBytes]);
  } finally {
    panel.dispose();
    backend.dispose();
  }
});

it("plots the latest 512 chronological frames, including a zero-memory baseline", () => {
  let moves = 0,
    lastX = 0,
    lastY = 0;
  const plot = {
    clearRect() {},
    beginPath() {},
    moveTo() {
      moves++;
    },
    lineTo(x: number, y: number) {
      lastX = x;
      lastY = y;
    },
    stroke() {},
    strokeStyle: "",
  };
  const host = new Element();
  host.ownerDocument.createElement = () =>
    Object.assign(new Element(), { getContext: () => plot });
  const panel = new MemoryInspector(host);
  panel.sample();
  const texture = new Texture({ width: 1, height: 1 });
  try {
    for (let i = 0; i < 512; i++) panel.sample();
    expect(panel.history).toHaveLength(512);
    expect(panel.history[0]).toBe(panel.history.at(-1));
    expect(moves).toBe(513);
    expect([lastX, lastY]).toEqual([319, 1]);
  } finally {
    texture.dispose();
    panel.dispose();
  }
});

it("captures nested submission time and caps GPU children to their nearest measured parent", () => {
  const host = new Element();
  let time = 0;
  const panel = new PerformanceInspector(host, () => time);
  const frame = { cpuFrameTime: 0.012, gpuFrameTime: 0.04 };
  expect(
    panel.measure("Scene", () => {
      time += 1;
      panel.measure("Overlay", () => {
        time += 2;
      });
      expect(() => panel.sample(frame, 0.02)).toThrow(/finish/);
      time += 3;
      return 7;
    }),
  ).toBe(7);
  panel.sample(frame, 0.02, [
    {
      name: "CPU scope",
      cpuSeconds: 0.004,
      children: [{ name: "GPU command", cpuSeconds: 0.001, gpuSeconds: 0.035 }],
    },
  ]);
  const tbody = host.children[0].children[2].children[1];
  const times = (i: number) =>
    tbody.children[i].children.map((c) => c.textContent);
  expect(times(0)).toEqual(["Frame", "12.00", "20.00", "32.00"]);
  expect(times(1)).toEqual(["Scene", "6.00", "—", "6.00"]);
  expect(times(2)).toEqual(["Overlay", "2.00", "—", "2.00"]);
  expect(times(4)).toEqual(["GPU command", "1.00", "20.00", "21.00"]);
  expect(panel.history("fps")).toEqual([50]);
  expect(panel.history("gpu")).toEqual([50]);
  expect(panel.history("cpu")).toEqual([30]);
  expect(() =>
    panel.measure("Failed", () => {
      throw Error("Failed");
    }),
  ).toThrow("Failed");
  panel.sample({ cpuFrameTime: NaN, gpuFrameTime: -1 }, 0.04);
  expect(times(0)).toEqual(["Frame", "—", "—", "—"]);
  expect(times(1)).toEqual(["Failed", "0.00", "—", "0.00"]);
  expect(tbody.children[2].removed).toBe(true);
  expect(() => panel.sample(frame, 0)).toThrow(/interval/);
  panel.dispose();
  expect(panel.history("cpu")).toHaveLength(0);
  expect(() => panel.sample(frame, 0.01)).toThrow(/disposed/);
  expect(() => panel.measure("Late", () => 0)).toThrow(/disposed/);
});
