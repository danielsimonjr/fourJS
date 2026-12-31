import { expect, it, vi } from "vitest";
import { liveGeometryCount } from "@fourjs/geometry";
import { liveMaterialCount } from "@fourjs/materials";
import { BufferGeometry } from "../src/compat/geometry.js";
import { Group } from "../src/compat/object3d.js";
import { LineSegments, Points } from "../src/compat/primitives.js";
import { PointsMaterial } from "../src/compat/primitive-materials.js";
import { LoadingManager } from "../src/compat/loading-manager.js";
import { PCDLoader } from "../src/compat/addons/loaders/PCDLoader.js";
import { GCodeLoader } from "../src/compat/addons/loaders/GCodeLoader.js";
import { PLYLoader } from "../src/compat/addons/loaders/PLYLoader.js";
import { OBJLoader } from "../src/compat/addons/loaders/OBJLoader.js";
import { XYZLoader } from "../src/compat/addons/loaders/XYZLoader.js";
import { STLLoader } from "../src/compat/addons/loaders/STLLoader.js";

const ascii = `# organized sample
VERSION .7
FIELDS x y z rgb normal_x normal_y normal_z intensity label
SIZE 4 4 4 4 4 4 4 4 4
TYPE F F F U F F F F I
WIDTH 1
HEIGHT 2
POINTS 2
DATA ascii
0 0 0 16711680 0 0 1 .25 -10
4 0 0 33023 0 1 0 2 21
`;
const path = "G0 X1\nG1 X2 E1\nG0 Z2\nG1 X4 E2";
const encoded = (text) => new TextEncoder().encode(text).buffer;
const resource = (text) => "data:text/plain," + encodeURIComponent(text);
const counts = () => [liveGeometryCount(), liveMaterialCount()];
function release(model) {
  for (const part of model instanceof Group ? model.children : [model]) {
    part.dispose();
    part.geometry.dispose();
    part.material.dispose();
  }
}
it("imports organized PCD colors, normals, intensity and signed labels, and renders edited streams", () => {
  const before = counts();
  const points = new PCDLoader().parse(ascii);
  try {
    expect(points).toBeInstanceOf(Points);
    expect(points.material).toBeInstanceOf(PointsMaterial);
    expect(points.material.vertexColors).toBe(true);
    expect(points.material.size).toBe(0.005);
    const { geometry } = points;
    expect(geometry.userData).toEqual({ width: 1, height: 2 });
    expect(geometry.boundingSphere.radius).toBe(2);
    expect(geometry.boundingSphere.center.x).toBe(2);
    const { position, normal, color, intensity, label } = geometry.attributes;
    expect(color.itemSize).toBe(3);
    expect(color.getY(1)).toBeCloseTo(0.21586, 5);
    expect(normal.getY(1)).toBe(1);
    expect(intensity.getX(0)).toBe(0.25);
    expect(label.array).toEqual(Int32Array.of(-10, 21));
    expect(geometry.native.getAttribute("label").array[0]).toBe(-10);
    position.setXYZ(1, 4, 3, 0);
    position.needsUpdate = true;
    color.setXYZ(0, 0, 1, 0);
    color.needsUpdate = true;
    points.syncResources();
    expect(points.native.source.positions[4]).toBe(3);
    expect([...points.native.source.colors.slice(0, 4)]).toEqual([0, 1, 0, 1]);
  } finally {
    release(points);
  }
  expect(counts()).toEqual(before);
});

// Two complete records, one per row for binary, one column per field for LZF.
// A single literal block makes the compressed case independent of a compressor.
function binary(compressed, little) {
  const header = Buffer.from(
    "FIELDS x y z rgba label\nSIZE 2 2 2 4 4\nTYPE I I I U U\nWIDTH 2\nHEIGHT 1\nDATA " +
      (compressed ? "binary_compressed" : "binary") +
      "\n",
  );
  const rows = [
    [5, 6, -7, 0x8000ff00, 4294967295],
    [-9, 10, 11, 0xffff0000, 2],
  ];
  const raw = new Uint8Array(28);
  const view = new DataView(raw.buffer);
  for (let i = 0; i < 2; i++) {
    for (let c = 0; c < 5; c++) {
      const size = c < 3 ? 2 : 4,
        offset = [0, 2, 4, 6, 10][c];
      const at = compressed ? offset * 2 + i * size : i * 14 + offset;
      if (size === 4) view.setUint32(at, rows[i][c], little);
      else view.setInt16(at, rows[i][c], little);
    }
  }
  const envelope = Buffer.alloc(9);
  envelope.writeUInt32LE(raw.length + 1, 0);
  envelope.writeUInt32LE(raw.length, 4);
  envelope[8] = raw.length - 1;
  const prefix = Buffer.alloc(5);
  return Buffer.concat(
    compressed ? [prefix, header, envelope, raw] : [prefix, header, raw],
  ).subarray(prefix.length);
}
it.each([
  [true, true],
  [false, true],
  [true, false],
  [false, false],
])(
  "decodes compressed=%s littleEndian=%s PCD from an offset view",
  (compressed, little) => {
    const loader = new PCDLoader();
    loader.littleEndian = little;
    const file = binary(compressed, little);
    const points = loader.parse(file);
    try {
      const { position, color, label } = points.geometry.attributes;
      expect([...position.array]).toEqual([5, 6, -7, -9, 10, 11]);
      expect(label.array).toEqual(Uint32Array.of(4294967295, 2));
      expect(color.itemSize).toBe(4);
      expect(points.material.transparent).toBe(true);
      expect(points.geometry.native.colors[3]).toBeCloseTo(128 / 255, 6);
      expect(color.getX(1)).toBe(1);
    } finally {
      release(points);
    }
    expect(() => loader.parse(file.subarray(0, -1))).toThrow();
  },
);
it("keeps bare points uncolored and rejects excessive allocations", () => {
  const header = "FIELDS x y z\nSIZE 4 4 4\nTYPE F F F\nPOINTS 1\nDATA ascii\n";
  const loader = new PCDLoader(),
    points = loader.parse(encoded(header + "1 2 3"));
  expect(points.material.vertexColors).toBe(false);
  expect(points.geometry.hasAttribute("color")).toBe(false);
  release(points);
  expect(() =>
    loader.parse(encoded(header.replace("POINTS 1", "POINTS 10000000"))),
  ).toThrow(/maximumDecodedBytes/);
});
it("shows Y-up toolpaths with independent display material for travel and deposition", () => {
  const before = counts();
  const loader = new GCodeLoader();
  const joined = loader.parse(path);
  try {
    const [extrusion, travel] = joined.children;
    expect(joined).toBeInstanceOf(Group);
    expect(joined.rotation.x).toBeCloseTo(-Math.PI / 2);
    expect(extrusion).toBeInstanceOf(LineSegments);
    expect([...extrusion.geometry.native.positions]).toEqual([
      1, 0, 0, 2, 0, 0, 2, 0, 2, 4, 0, 2,
    ]);
    expect(travel.geometry.native.mode).toBe("lines");
    expect([...travel.geometry.native.positions]).toEqual([
      0, 0, 0, 1, 0, 0, 2, 0, 0, 2, 0, 2,
    ]);
    expect(travel.material).not.toBe(extrusion.material);
    expect(travel.material.color.getHex()).toBe(0xff0000);
    expect(extrusion.material.color.getHex()).toBe(0x00ff00);
  } finally {
    release(joined);
  }
  loader.splitLayer = true;
  const split = loader.parse(path);
  expect(split.children.map((c) => c.name)).toEqual([
    "layer0",
    "layer0",
    "layer1",
  ]);
  expect(split.children[2].userData).toEqual({
    layer: 1,
    z: 2,
    extruding: true,
  });
  expect(split.children[2].geometry.attributes.position.count).toBe(2);
  release(split);
  const travelOnly = loader.parse("G0 X5");
  expect(travelOnly.children).toHaveLength(1);
  expect(travelOnly.children[0].userData).toEqual({ extruding: false });
  release(travelOnly);
  expect(() => loader.parse("G2 X1")).toThrow();
  expect(() => loader.parse("G91\n" + "G1Z1E1\n".repeat(5001))).toThrow(/5000/);
  expect(counts()).toEqual(before);
});
it("preserves RGBA in implicit OBJ points and explicit polygons, and computes PLY bounds", () => {
  const source =
    "o Cloud\nv 0 0 0 1 0 0 .5\nv 3 0 0 0 1 0 .25\nv 0 4 0 0 0 1 1";
  for (const suffix of ["", "\nf 1 2 3", "\nl 1 2"]) {
    const group = new OBJLoader().parse(source + suffix);
    const [draw] = group.children;
    expect(draw.type).toBe(
      suffix ? (suffix.startsWith("\nf") ? "Mesh" : "LineSegments") : "Points",
    );
    expect(draw.material.transparent).toBe(true);
    expect(draw.geometry.attributes.color.itemSize).toBe(4);
    expect(draw.geometry.native.colors[3]).toBe(0.5);
    release(group);
  }
  const ply = new PLYLoader().parse(`ply
format ascii 1.0
element vertex 2
property float x
property float y
property float z
property uchar red
property uchar green
property uchar blue
property uchar alpha
end_header
0 0 0 255 255 0 128
3 4 0 0 0 255 255
`);
  expect(ply.boundingSphere.radius).toBe(2.5);
  expect(ply.native.colors[3]).toBeCloseTo(128 / 255, 6);
  ply.dispose();
});
it.each([
  [PCDLoader, ascii],
  [GCodeLoader, path],
])(
  "loads through the configured manager and request-local options for %s",
  async (Reader, text) => {
    const url = resource(text);
    const manager = new LoadingManager();
    const progress = vi.fn();
    manager.setURLModifier((key) => (key === "assets/example" ? url : key));
    manager.onProgress = progress;
    const loader = new Reader(manager).setPath("assets/");
    const before = counts();
    const pending = loader.loadAsync("example");
    if (loader instanceof GCodeLoader) loader.splitLayer = true;
    const result = await pending;
    if (loader instanceof GCodeLoader) expect(result.children).toHaveLength(2);
    expect(progress).toHaveBeenCalledWith(url, 1, 1);
    release(result);
    expect(counts()).toEqual(before);
  },
);
const solid =
  "solid one\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid one";
it.each([
  [PCDLoader, ascii],
  [GCodeLoader, path],
  [XYZLoader, "1 2 3"],
  [STLLoader, solid],
])(
  "disposes %s after cancellation between parsing and delivery",
  async (Reader, text) => {
    const before = counts();
    const manager = new LoadingManager();
    const reader = new Reader(manager);
    const decode = reader.fetchAndParse.bind(reader);
    vi.spyOn(reader, "fetchAndParse").mockImplementationOnce(
      async (...args) => {
        const result = await decode(...args);
        reader.abort();
        return result;
      },
    );
    await expect(reader.loadAsync(resource(text))).rejects.toThrow(/abort/i);
    expect(counts()).toEqual(before);
  },
);

it("releases undelivered models when no callback is registered", async () => {
  const before = counts();
  await new Promise((resolve, reject) => {
    const manager = new LoadingManager(resolve, undefined, reject);
    new PCDLoader(manager).load(resource(ascii));
  });
  expect(counts()).toEqual(before);
});
it("discards partial draws when a host-side setup step throws", () => {
  const before = counts();
  const fail = () => {
    throw new Error("setup interrupted");
  };
  const attach = vi.spyOn(Group.prototype, "add").mockImplementationOnce(fail);
  const bounds = vi
    .spyOn(BufferGeometry.prototype, "computeBoundingSphere")
    .mockImplementationOnce(fail);
  try {
    expect(() => new GCodeLoader().parse(path)).toThrow(/setup interrupted/);
    expect(counts()).toEqual(before);
    expect(() => new PCDLoader().parse(ascii)).toThrow(/setup interrupted/);
    expect(counts()).toEqual(before);
  } finally {
    attach.mockRestore();
    bounds.mockRestore();
  }
});
it("checks large caller-owned strings before decoding or allocating geometry", () => {
  const oversized = " ".repeat(64 * 1024 * 1024 + 1);
  const before = counts();
  for (const Reader of [PCDLoader, GCodeLoader, OBJLoader, PLYLoader]) {
    expect(() => new Reader().parse(oversized)).toThrow(/input limit/);
  }
  expect(counts()).toEqual(before);
});
