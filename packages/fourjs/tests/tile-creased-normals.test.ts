import { Worker as Thread } from "node:worker_threads";
import { resolveObjectURL } from "node:buffer";
import { afterEach, expect, it, vi } from "vitest";
import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";
import { TileCreasedNormalsPlugin } from "../src/tile-creased-normals.js";
import { tileNormals } from "../src/tile-normal-kernel.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

// Run the actual browser-worker script in a separate V8 thread.
class BrowserThread extends EventTarget {
  onmessage?: (event: MessageEvent) => void;
  #thread: Thread;
  #ready: Promise<void>;
  constructor(url: string) {
    super();
    const blob = resolveObjectURL(url)!;
    this.#thread = new Thread(
      `
      const { parentPort } = require("node:worker_threads");
      global.postMessage = (value, transfer) => parentPort.postMessage(value, transfer);
      parentPort.once("message", source => {
        (0,eval)(source);
        parentPort.on("message", data => global.onmessage({data}));
      });`,
      { eval: true },
    );
    this.#ready = blob.text().then((s) => this.#thread.postMessage(s));
    this.#thread.on("message", (data) => {
      const event = new MessageEvent("message", { data });
      this.onmessage?.(event);
      this.dispatchEvent(event);
    });
    this.#thread.on("error", (error) =>
      this.dispatchEvent(
        Object.assign(new Event("error"), { message: String(error) }),
      ),
    );
  }
  postMessage(value: unknown, transfer: ArrayBuffer[]) {
    void this.#ready.then(() => this.#thread.postMessage(value, transfer));
  }
  terminate() {
    void this.#thread.terminate();
  }
}
afterEach(() => vi.unstubAllGlobals());

it("matches both r187 worker paths across quantized seams, crease boundaries and degenerate faces", async () => {
  vi.stubGlobal("Worker", BrowserThread);
  const plugin = new TileCreasedNormalsPlugin(),
    material = new UnlitMaterial();
  try {
    for (const angle of [0, Math.PI / 3, Math.PI * 0.75, Math.PI]) {
      plugin.creaseAngle = angle;
      const src = new BufferGeometry({
        positions: new Float32Array([
          0, 0, 0, 1, 0, 0, 0, 1, 0, 0.004, 0, 0, 0, 0, 1,
        ]),
        indices: new Uint16Array([0, 1, 2, 3, 4, 1, 3, 3, 3]),
      });
      const plain = src.toNonIndexed(),
        root = new Group(),
        nested = new Group();
      root.add(nested);
      const actual = [src, plain, src].map((g) => new Mesh(g, material));
      actual.forEach((mesh) => nested.add(mesh));
      await plugin.processTileModel(root);
      // The indexed source, then its non-indexed copy
      const expected = reference(`crease angle ${angle}`);
      for (const [i, { position, normal }] of expected.entries()) {
        expect(actual[i].geometry.normals).toEqual(normal);
        expect(actual[i].geometry.positions).toEqual(position);
        expect(actual[i].geometry.indices).toBeUndefined();
      }
      expect(tileNormals({ positions: plain.positions, angle })).toEqual(
        expected[1].normal,
      );
      expect(actual[0].geometry).toBe(actual[2].geometry);
      expect(src.normals).toBeUndefined();
      expect(plain.positions.byteLength).toBeGreaterThan(0);
      for (const g of new Set([src, plain, ...actual.map((m) => m.geometry)]))
        g.dispose();
    }
  } finally {
    plugin.dispose();
    material.dispose();
  }
});

it("rejects invalid angles, concurrent mesh replacement and disposal without changing caller geometry", async () => {
  vi.stubGlobal("Worker", BrowserThread);
  const source = new BufferGeometry({ positions: new Float32Array(9) }),
    other = source.clone(),
    material = new UnlitMaterial(),
    mesh = new Mesh(source, material);
  const plugin = new TileCreasedNormalsPlugin({ creaseAngle: -1 });
  try {
    await expect(plugin.processTileModel(mesh)).rejects.toThrow("angle");
    plugin.creaseAngle = 1;
    const pending = plugin.processTileModel(mesh);
    mesh.geometry = other;
    await expect(pending).rejects.toThrow("changed");
    const canceled = plugin.processTileModel(mesh);
    plugin.dispose();
    await expect(canceled).rejects.toThrow("disposed");
    await expect(plugin.processTileModel(mesh)).rejects.toThrow("disposed");
    expect(mesh.geometry).toBe(other);
    expect(other.normals).toBeUndefined();
  } finally {
    plugin.dispose();
    source.dispose();
    other.dispose();
    material.dispose();
  }
});
