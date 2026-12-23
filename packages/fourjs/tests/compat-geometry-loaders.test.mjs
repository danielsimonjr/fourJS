import { expect, it, vi } from "vitest";
import { LoadingManager } from "./fixtures/loading-manager.mjs";
import { STLLoader } from "../src/compat/addons/loaders/STLLoader.js";
import { XYZLoader } from "../src/compat/addons/loaders/XYZLoader.js";
import { PLYLoader } from "../src/compat/addons/loaders/PLYLoader.js";
import { BufferGeometry } from "../src/compat/geometry.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

const solid = `solid piece
facet normal 0 0 1
outer loop
vertex 0 0 0
vertex 2 0 0
vertex 0 1 0
endloop
endfacet
endsolid piece`;
const xyz = "0 1 2 255 128 0\n1 3 2 128 0 255";
const ply = `ply
format ascii 1.0
element vertex 3
property float x
property float y
property float z
property float foo
property float bar
element face 1
property list uchar int vertex_indices
end_header
0 0 0 1 2
1 0 0 3 4
0 1 0 5 6
3 2 0 1
`;

function compare(result, ref, names) {
  expect(result).toBeInstanceOf(BufferGeometry);
  for (const name of names) {
    const a = result.getAttribute(name),
      b = ref[name];
    expect(a.itemSize).toBe(b.itemSize);
    expect(a.count).toBe(b.count);
    expect(a.array.length).toBe(b.array.length);
    for (const [i, v] of a.array.entries())
      expect(v).toBeCloseTo(b.array[i], 5);
  }
}
it("matches r187 solid groups and binary STL colors", () => {
  const r187 = recording.inOrder("STL");
  const loader = new STLLoader();
  const text = solid + "\n" + solid.replaceAll("piece", "second");
  const ascii = loader.parse(text);
  compare(ascii, r187("ascii"), ["position", "normal"]);
  expect(ascii.groups).toEqual(r187("groups"));
  expect(ascii.userData.groupNames).toEqual(["piece", "second"]);
  ascii.dispose();
  const bytes = new Uint8Array(134);
  bytes.set(new TextEncoder().encode("COLOR="));
  bytes.set([128, 0, 255, 128], 6);
  const dv = new DataView(bytes.buffer);
  dv.setUint32(80, 1, true);
  dv.setUint16(132, 0x8000, true);
  const native = loader.parse(bytes.buffer);
  compare(native, r187("binary"), ["color"]);
  expect(native.hasColors).toBe(true);
  expect(native.alpha).toBeCloseTo(r187("alpha"), 6);
  expect(native.native.colors.length).toBe(12);
  native.dispose();
});

it("maps PLY names, retains paired custom properties and indices, and accepts encoded bytes", () => {
  const r187 = recording.inOrder("PLY");
  const loader = new PLYLoader();
  function configure(reader) {
    reader.setPropertyNameMapping({ foo: "first" });
    reader.setCustomPropertyNameMapping({ sample: ["first", "bar"] });
  }
  configure(loader);
  const data = new TextEncoder().encode(ply).buffer;
  const native = loader.parse(data);
  compare(native, r187("ply"), ["position", "sample"]);
  expect([...native.index.array]).toEqual([2, 0, 1]);
  expect(native.native.getAttribute("sample").getY(2)).toBe(6);
  native.dispose();
});

it("keeps XYZ RGB editable alongside native point geometry", () => {
  const r187 = recording.inOrder("XYZ");
  const result = new XYZLoader().parse(xyz);
  compare(result, r187("xyz"), ["position", "color"]);
  expect(result.native.mode).toBe("points");
  const color = result.getAttribute("color");
  color.setXYZ(1, 0, 1, 0);
  color.needsUpdate = true;
  expect([...result.native.colors.slice(4)]).toEqual([0, 1, 0, 1]);
  result.dispose();
});

it.each([
  [XYZLoader, xyz],
  [PLYLoader, ply],
  [STLLoader, solid],
])(
  "loads data URLs and reports manager completion for %s",
  async (Loader, text) => {
    const manager = new LoadingManager(),
      progress = vi.fn();
    const url = "data:application/octet-stream," + encodeURIComponent(text);
    manager.setURLModifier((key) => (key === "assets/model" ? url : key));
    manager.onProgress = progress;
    const loader = new Loader(manager).setPath("assets/");
    const result = await loader.loadAsync("model");
    expect(result.native.vertexCount).toBeGreaterThan(0);
    expect(progress).toHaveBeenCalledWith(url, 1, 1);
    result.dispose();
  },
);

it("delivers callbacks, signals malformed content and aborts pending transfers", async () => {
  const manager = new LoadingManager(),
    error = vi.fn();
  manager.onError = error;
  const loader = new XYZLoader(manager);
  const output = await new Promise((resolve, reject) =>
    loader.load("data:text/plain,1%202%203", resolve, undefined, reject),
  );
  expect(output.native.vertexCount).toBe(1);
  output.dispose();
  await expect(loader.loadAsync("data:text/plain,broken")).rejects.toThrow();
  expect(error).toHaveBeenCalledWith("data:text/plain,broken");
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (url, { signal }) =>
        new Promise((_, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason)),
        ),
    ),
  );
  try {
    const pending = loader
      .setPriority("high")
      .setCache("no-store")
      .setWithCredentials(true)
      .setRequestHeader({ Accept: "text/plain" })
      .loadAsync("model.xyz");
    expect(fetch).toHaveBeenCalledWith(
      "model.xyz",
      expect.objectContaining({
        priority: "high",
        cache: "no-store",
        credentials: "include",
        headers: { Accept: "text/plain" },
      }),
    );
    loader.abort();
    await expect(pending).rejects.toThrow();
  } finally {
    vi.unstubAllGlobals();
  }
});
