import {
  AssetLoaderRegistry,
  AssetManager,
  binaryLoader,
  textLoader,
  createObjLoader,
  createPcdLoader,
  createPlyLoader,
  createStlLoader,
  createVtkLoader,
} from "@fourjs/assets";
import {
  BufferGeometry,
  exportAsciiStl,
  exportBinaryStl,
  exportObj,
  exportPly,
} from "@fourjs/geometry";
import { Matrix4 } from "@fourjs/math";
import { expect, it } from "vitest";

it("loads a labeled PCD cloud as native point geometry and retains its attributes", async () => {
  const text =
    "FIELDS x y z intensity label\nSIZE 4 4 4 4 4\nTYPE F F F F I\nPOINTS 2\nDATA ascii\n-2 0 1 .5 12\n1 3 2 2.25 -7";
  const manager = new AssetManager({
    fetch: () => Promise.resolve(new Response(text)),
  });
  const loader = createPcdLoader(),
    cloud = await manager.load("scan.pcd", loader);
  const native = new BufferGeometry(cloud);
  expect(native.mode).toBe("points");
  expect(native.drawCount).toBe(2);
  expect(native.computeBounds().min.x).toBe(-2);
  expect(cloud.intensity).toEqual(new Float32Array([0.5, 2.25]));
  expect(cloud.labels).toEqual(new Int32Array([12, -7]));
  native.dispose();
  manager.release("scan.pcd", loader);
  manager.dispose();
});

it.each(["points", "triangles"] as const)(
  "loads PLY %s through the asset manager into native geometry",
  async (mode) => {
    const body = [
      "ply",
      "format ascii 1.0",
      "element vertex 3",
      "property float x",
      "property float y",
      "property float z",
      ...(mode === "triangles"
        ? ["element face 1", "property list uchar int vertex_indices"]
        : []),
      "end_header",
      "0 0 0 2 0 0 0 1 0",
      ...(mode === "triangles" ? ["3 0 2 1"] : []),
    ].join("\n");
    const manager = new AssetManager({
      fetch: () => Promise.resolve(new Response(body)),
    });
    const loader = createPlyLoader();
    const native = new BufferGeometry(
      await manager.load("geometry.ply", loader),
    );
    expect(native.mode).toBe(mode);
    expect(native.drawCount).toBe(3);
    expect(native.computeBounds().max.x).toBe(2);
    native.dispose();
    manager.release("geometry.ply", loader);
    manager.dispose();
  },
);

it("loads an STL through the asset manager and constructs a native triangle mesh", async () => {
  const body =
    "solid plate\nfacet normal 0 0 1 outer loop vertex -2 0 0 vertex 2 0 0 vertex 0 3 0 endloop endfacet\nendsolid plate";
  let requests = 0;
  const manager = new AssetManager({
    fetch: () => {
      requests++;
      return Promise.resolve(new Response(body));
    },
  });
  const loader = createStlLoader();
  const [first, second] = await Promise.all([
    manager.load("plate.stl", loader),
    manager.load("plate.stl", loader),
  ]);
  expect(first).toBe(second);
  expect(requests).toBe(1);
  const mesh = new BufferGeometry(first);
  expect(mesh.positions).toBe(first.positions);
  expect(mesh.normals).toBe(first.normals);
  expect(mesh.drawCount).toBe(3);
  expect(mesh.computeBounds().min.x).toBe(-2);
  expect(mesh.computeBounds().max.y).toBe(3);
  mesh.dispose();
  manager.release("plate.stl", loader);
  manager.release("plate.stl", loader);
  manager.dispose();
});

it.each([
  ["ASCII", exportAsciiStl],
  ["binary", exportBinaryStl],
] as const)(
  "round-trips transformed indexed and unindexed meshes in a single %s STL",
  async (_, encode) => {
    const triangle = new Float32Array([0, 0, 0, 2, 0, 0, 0, 1, 0]);
    const a = new BufferGeometry({ positions: triangle });
    const b = new BufferGeometry({
      positions: triangle,
      indices: new Uint16Array([0, 2, 1]),
    });
    const transform = new Matrix4();
    transform.elements[12] = 5;
    const body = encode([{ geometry: a }, { geometry: b, transform }]);
    const manager = new AssetManager({
      fetch: () => Promise.resolve(new Response(body)),
    });
    const loader = createStlLoader();
    const result = await manager.load("merged.stl", loader);
    expect([...result.positions]).toEqual([
      ...triangle,
      5,
      0,
      0,
      5,
      1,
      0,
      7,
      0,
      0,
    ]);
    expect(result.normals[2]).toBe(1);
    expect(result.normals[11]).toBe(-1);
    manager.release("merged.stl", loader);
    manager.dispose();
    a.dispose();
    b.dispose();
  },
);

it("round-trips named STL solids through registry rules, aliases and release", async () => {
  const geometry = new BufferGeometry({
    positions: new Float32Array([0, 0, 0, 2, 0, 0, 0, 1, 0]),
  });
  const parts = [
    { geometry },
    { geometry, transform: new Matrix4().makeTranslation(0, 0, 3) },
  ];
  const ascii =
    exportAsciiStl([parts[0]], "front") + exportAsciiStl([parts[1]], "back");
  const binary = exportBinaryStl(parts);
  const stl = createStlLoader();
  const pattern = /plate\.bin$/g;
  const loaders = new AssetLoaderRegistry()
    .register("stl", stl)
    .register("bin", binaryLoader)
    .addHandler(pattern, stl);
  const textUrl = "plate.STL?source=plate.bin#mesh";
  const binaryUrl = "plate.bin";
  const manager = new AssetManager({
    loaders,
    fetch: (url) =>
      Promise.resolve(new Response(url === textUrl ? ascii : binary)),
  });
  try {
    const result = await manager.load({
      ascii: textUrl,
      binary: binaryUrl,
      alias: binaryUrl,
    });
    expect(result.binary).toBe(result.alias);
    expect(result.binary).toEqual(stl.parse(binary));
    expect(result.ascii).toEqual({
      ...stl.parse(binary),
      solids: [
        { name: "front", firstVertex: 0, vertexCount: 3 },
        { name: "back", firstVertex: 3, vertexCount: 3 },
      ],
    });
    expect(manager.refCount(binaryUrl, stl)).toBe(2);
    loaders.removeHandler(pattern);
    const raw = await manager.load({ bytes: binaryUrl });
    expect(raw.bytes).toEqual(binary);
    expect(manager.releaseRecord(result)).toBe(true);
    expect(manager.refCount(binaryUrl, stl)).toBe(0);
    expect(manager.refCount(textUrl, stl)).toBe(0);
    expect(manager.refCount(binaryUrl, binaryLoader)).toBe(1);
    expect(manager.releaseRecord(raw)).toBe(true);
    expect(await manager.load(textUrl, textLoader)).toBe(ascii);
    manager.release(textUrl, textLoader);
  } finally {
    manager.dispose();
    geometry.dispose();
  }
});

it("loads an OBJ mesh into native geometry without fetching its external material declarations", async () => {
  const urls: string[] = [];
  const text = `mtllib paint.mtl
o panel
v -2 0 0
v 2 0 0
v 2 3 0
v -2 3 0
g front
usemtl red
f -4 -3 -2 -1`;
  const manager = new AssetManager({
    fetch: (url) => {
      urls.push(url);
      return Promise.resolve(new Response(text));
    },
  });
  const loader = createObjLoader();
  const asset = await manager.load("panel.obj", loader);
  const geometry = new BufferGeometry(asset);
  expect(urls).toEqual(["panel.obj"]);
  expect(geometry.positions).toBe(asset.positions);
  expect(geometry.drawCount).toBe(6);
  expect(geometry.computeBounds().min.x).toBe(-2);
  expect(geometry.computeBounds().max.y).toBe(3);
  expect(asset.ranges[0]).toMatchObject({
    objectName: "panel",
    material: "red",
    groups: ["front"],
    firstVertex: 0,
    vertexCount: 6,
  });
  geometry.dispose();
  manager.release("panel.obj", loader);
  manager.dispose();
});

it("constructs native line-list geometry from an OBJ polyline alongside its point set", async () => {
  const manager = new AssetManager({
    fetch: () =>
      Promise.resolve(new Response("v 1 2 3\nv 2 3 4\nv -1 0 2\nl 1 2 3\np 3")),
  });
  const loader = createObjLoader();
  const model = await manager.load("path.obj", loader);
  if (!model.lines) throw new Error("Expected native line data");
  const lineMesh = new BufferGeometry(model.lines);
  expect(lineMesh.mode).toBe("lines");
  expect(lineMesh.drawCount).toBe(4);
  expect(lineMesh.computeBounds().min.x).toBe(-1);
  expect([...model.points!.positions]).toEqual([-1, 0, 2]);
  lineMesh.dispose();
  manager.release("path.obj", loader);
  manager.dispose();
});

it("round-trips a transformed native triangle mesh and a named line group through ASCII Wavefront OBJ", async () => {
  const triangle = new BufferGeometry({
    positions: new Float32Array([0, 0, 0, 0, 0, 1, 1, -1, 0]),
    normals: new Float32Array([1, 1, 0, 1, 1, 0, 1, 1, 0]),
    uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
    colors: new Float32Array([0.25, 0, 1, 0.5, 1, 1, 1, 1, 0, 1, 0, 1]),
    indices: new Uint16Array([0, 1, 2]),
  });
  const line = new BufferGeometry({
    mode: "lines",
    positions: new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]),
    uvs: new Float32Array([0, 0, 0.5, 0.5, 1, 1]),
    indices: new Uint16Array([2, 0, 0, 1]),
  });
  const transform = new Matrix4();
  transform.elements[0] = -2;
  transform.elements[5] = 3;
  transform.elements[12] = 5;
  transform.elements[14] = 2;
  const obj = exportObj([
    {
      geometry: triangle,
      objectName: "sloping roof",
      groups: ["top", "shell"],
      material: "paint",
      transform,
    },
    { geometry: line, objectName: "edge", groups: ["outline"] },
  ]);
  const manager = new AssetManager({
    fetch: () => Promise.resolve(new Response(obj)),
  });
  const loader = createObjLoader();
  const decoded = await manager.load("roundtrip.obj", loader);
  expect([...decoded.positions]).toEqual([5, 0, 2, 3, -3, 2, 5, 0, 3]);
  expect([...decoded.uvs!]).toEqual([0, 0, 0, 1, 1, 0]);
  expect(decoded.normals[0]).toBeCloseTo(-3 / Math.sqrt(13), 6);
  expect(decoded.normals[1]).toBeCloseTo(2 / Math.sqrt(13), 6);
  expect(decoded.normals[2]).toBe(0);
  expect(decoded.colors![0]).toBeCloseTo(0.25, 6);
  expect(decoded.colors![3]).toBe(0.5);
  expect(decoded.ranges[0]).toMatchObject({
    objectName: "sloping roof",
    groups: ["top", "shell"],
    material: "paint",
  });
  expect(decoded.lines?.ranges[0]).toMatchObject({
    objectName: "edge",
    groups: ["outline"],
    material: "",
  });
  expect([...decoded.lines!.positions]).toEqual([
    7, 8, 9, 1, 2, 3, 1, 2, 3, 4, 5, 6,
  ]);
  expect([...decoded.lines!.uvs!]).toEqual([1, 1, 0, 0, 0, 0, 0.5, 0.5]);
  manager.release("roundtrip.obj", loader);
  manager.dispose();
  triangle.dispose();
  line.dispose();
});

it("round-trips indexed OBJ point samples into native renderable point geometry", async () => {
  const points = new BufferGeometry({
    mode: "points",
    positions: new Float32Array([1, 2, 3, 4, 5, 6]),
    indices: new Uint16Array([1, 0, 1]),
    colors: new Float32Array([1, 0, 0, 1, 0, 1, 0, 1]),
  });
  const text = exportObj([
    { geometry: points, objectName: "scanner", groups: ["samples"] },
  ]);
  const loaded = await createObjLoader().load(new Response(text), "scan.obj");
  if (!loaded.points) throw new Error("Expected exported point samples");
  const mesh = new BufferGeometry(loaded.points);
  expect(mesh.mode).toBe("points");
  expect(mesh.drawCount).toBe(3);
  expect([...mesh.positions]).toEqual([4, 5, 6, 1, 2, 3, 4, 5, 6]);
  expect([...mesh.colors!]).toEqual([0, 1, 0, 1, 1, 0, 0, 1, 0, 1, 0, 1]);
  expect(loaded.points.ranges[0]).toMatchObject({
    objectName: "scanner",
    groups: ["samples"],
  });
  mesh.dispose();
  points.dispose();
});

it.each(["ascii", "binary_little_endian", "binary_big_endian"] as const)(
  "round-trips native colored PLY points and triangles through %s",
  async (format) => {
    for (const mode of ["points", "triangles"] as const) {
      const source = new BufferGeometry({
        mode,
        positions: new Float32Array([0, 0, 0, 2, 0, 0, 0, 3, 0]),
        colors: new Float32Array([0.5, 0, 0, 1, 0, 1, 0, 0.5, 0, 0, 1, 0]),
        indices: new Uint16Array([1, 2, 0]),
      });
      const bytes = exportPly(
        [
          {
            geometry: source,
            properties: {
              temperature: Float32Array.of(-2.5, 4, 12),
              id: Uint32Array.of(4294967295, 3, 7),
            },
          },
        ],
        format,
      );
      const manager = new AssetManager({
        fetch: () => Promise.resolve(new Response(bytes)),
      });
      const loader = createPlyLoader({
        vertexProperties: ["temperature", "id"],
      });
      const asset = await manager.load("roundtrip.ply", loader);
      expect(asset.properties?.temperature).toEqual(
        new Float32Array(mode === "points" ? [4, 12, -2.5] : [-2.5, 4, 12]),
      );
      expect(asset.properties?.id).toEqual(
        Uint32Array.from(
          mode === "points" ? [3, 7, 4294967295] : [4294967295, 3, 7],
        ),
      );
      const result = new BufferGeometry(asset);
      expect(result.mode).toBe(mode);
      expect(result.drawCount).toBe(3);
      if (mode === "points") {
        expect([...result.positions]).toEqual([2, 0, 0, 0, 3, 0, 0, 0, 0]);
        expect(result.colors![3]).toBeCloseTo(128 / 255, 6);
      } else {
        expect(result.indices).toEqual(source.indices);
        expect(result.positions).toEqual(source.positions);
        expect(result.colors![0]).toBeCloseTo(0.5, 2);
      }
      manager.release("roundtrip.ply", loader);
      manager.dispose();
      source.dispose();
      result.dispose();
    }
  },
);

it.each(["ascii", "binary_little_endian", "binary_big_endian"] as const)(
  "preserves sub-byte color and alpha precision in %s PLY",
  async (format) => {
    const colors = new Float32Array([0.00025, 0.01555, 0.81234, 0.50003]);
    const geometry = new BufferGeometry({
      mode: "points",
      positions: new Float32Array(3),
      colors,
    });
    const file = exportPly([{ geometry }], format, { colorType: "float" });
    const asset = await createPlyLoader().load(new Response(file), "color.ply");
    colors.forEach((value, i) =>
      expect(asset.colors![i]).toBeCloseTo(value, 6),
    );
    geometry.dispose();
  },
);

it("loads native VTK PolyData through AssetManager and draws its triangulated quad", async () => {
  const body =
    "# vtk DataFile Version 3.0\nquad\nASCII\nDATASET POLYDATA\nPOINTS 4 float\n0 0 0 2 0 0 2 1 0 0 1 0\nPOLYGONS 1 5\n4 0 1 2 3\n";
  const manager = new AssetManager({
    fetch: () => Promise.resolve(new Response(body)),
  });
  const loader = createVtkLoader();
  const mesh = new BufferGeometry(await manager.load("quad.vtk", loader));
  expect(mesh.mode).toBe("triangles");
  expect(mesh.drawCount).toBe(6);
  expect(mesh.computeBounds().max.x).toBe(2);
  mesh.dispose();
  manager.release("quad.vtk", loader);
  manager.dispose();
});
