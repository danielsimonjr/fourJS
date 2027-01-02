import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { writeModelArchive } from "@fourjs/assets";
import { liveGeometryCount } from "@fourjs/geometry";
import { LoadingManager } from "../src/compat/loading-manager.js";
import { ThreeMFLoader } from "../src/compat/addons/loaders/3MFLoader.js";
import { AMFLoader } from "../src/compat/addons/loaders/AMFLoader.js";
import { ColladaLoader } from "../src/compat/addons/loaders/ColladaLoader.js";
import { FBXLoader } from "../src/compat/addons/loaders/FBXLoader.js";
import { KMZLoader } from "../src/compat/addons/loaders/KMZLoader.js";
import { TDSLoader } from "../src/compat/addons/loaders/TDSLoader.js";
import { USDLoader } from "../src/compat/addons/loaders/USDLoader.js";
import { USDZLoader } from "../src/compat/addons/loaders/USDZLoader.js";
import { VRMLLoader } from "../src/compat/addons/loaders/VRMLLoader.js";
import { disposeCompatTree } from "../src/compat/addons/loaders/native-scene.js";

const encode = (text) => new TextEncoder().encode(text);
const fixture = (name) =>
  readFileSync(new URL("../../assets/tests/fixtures/" + name, import.meta.url));

const collada = `<COLLADA version="1.4.1">
  <asset><up_axis>Y_UP</up_axis></asset>
  <library_geometries>
    <geometry id="mesh"><mesh>
      <source id="pos">
        <float_array id="pos-data" count="9">0 0 0 2 0 0 0 3 0</float_array>
        <technique_common><accessor source="#pos-data" count="3" stride="3">
          <param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/>
        </accessor></technique_common>
      </source>
      <vertices id="verts"><input semantic="POSITION" source="#pos"/></vertices>
      <triangles count="1"><input semantic="VERTEX" source="#verts" offset="0"/><p>0 1 2</p></triangles>
    </mesh></geometry>
  </library_geometries>
  <library_visual_scenes><visual_scene id="main"><node id="part">
    <instance_geometry url="#mesh"/>
  </node></visual_scene></library_visual_scenes>
  <scene><instance_visual_scene url="#main"/></scene>
</COLLADA>`;

const amf = `<amf unit="meter"><object id="1"><mesh><vertices>
  <vertex><coordinates><x>0</x><y>0</y><z>0</z></coordinates></vertex>
  <vertex><coordinates><x>2</x><y>0</y><z>0</z></coordinates></vertex>
  <vertex><coordinates><x>0</x><y>3</y><z>0</z></coordinates></vertex>
  </vertices><volume><triangle><v1>0</v1><v2>1</v2><v3>2</v3></triangle></volume>
</mesh></object></amf>`;

const fbx = `; FBX 7.4.0 project file
FBXHeaderExtension: { FBXVersion: 7400 }
Objects: {
  Geometry: 100, "Geometry::Face", "Mesh" {
    Vertices: *9 { a: 0,0,0,2,0,0,0,3,0 }
    PolygonVertexIndex: *3 { a: 0,1,-3 }
  }
  Model: 200, "Model::Part", "Mesh" { Version: 232 }
}
Connections: {
  C: "OO",100,200
  C: "OO",200,0
}`;

const vrml = `#VRML V2.0 utf8
Shape {
  geometry IndexedFaceSet {
    coord Coordinate { point [ 0 0 0, 2 0 0, 0 3 0 ] }
    coordIndex [ 0, 1, 2, -1 ]
  }
}`;

function triangle3ds() {
  const chunk = (id, ...parts) => {
    const size = 6 + parts.reduce((total, part) => total + part.byteLength, 0);
    const bytes = new Uint8Array(size);
    const header = new DataView(bytes.buffer);
    header.setUint16(0, id, true);
    header.setUint32(2, size, true);
    let offset = 6;
    for (const part of parts) {
      bytes.set(part, offset);
      offset += part.byteLength;
    }
    return bytes;
  };
  const vertices = new Uint8Array(38);
  const positions = new DataView(vertices.buffer);
  positions.setUint16(0, 3, true);
  positions.setFloat32(14, 2, true);
  positions.setFloat32(30, 3, true);
  const faces = Uint8Array.of(1, 0, 0, 0, 1, 0, 2, 0, 0, 0);
  const mesh = chunk(0x4100, chunk(0x4110, vertices), chunk(0x4120, faces));
  return chunk(0x4d4d, chunk(0x3d3d, chunk(0x4000, encode("Face\0"), mesh)));
}

function onlyMesh(root) {
  const meshes = [];
  root.traverse((node) => {
    if (node.isMesh) meshes.push(node);
  });
  expect(meshes).toHaveLength(1);
  return meshes[0];
}

function expectFace(root, coordinates) {
  const geometry = onlyMesh(root).geometry;
  const position = geometry.getAttribute("position");
  const order = geometry.index
    ? Array.from(geometry.index.array)
    : Array.from({ length: position.count }, (_, index) => index);
  const vertices = order.map((index) =>
    [position.getX(index), position.getY(index), position.getZ(index)].map(
      (coordinate) => coordinate + 0,
    ),
  );
  expect(vertices).toHaveLength(coordinates.length);
  expect(vertices).toEqual(expect.arrayContaining(coordinates));
}

it.each([
  [
    "part.amf",
    AMFLoader,
    () => encode(amf),
    [
      [0, 0, 0],
      [2, 0, 0],
      [0, 3, 0],
    ],
  ],
  [
    "part.dae",
    ColladaLoader,
    () => encode(collada),
    [
      [0, 0, 0],
      [2, 0, 0],
      [0, 3, 0],
    ],
  ],
  [
    "part.fbx",
    FBXLoader,
    () => encode(fbx),
    [
      [0, 0, 0],
      [2, 0, 0],
      [0, 3, 0],
    ],
  ],
  [
    "part.kmz",
    KMZLoader,
    () => writeModelArchive([{ name: "part.dae", data: encode(collada) }]),
    [
      [0, 0, 0],
      [2, 0, 0],
      [0, 3, 0],
    ],
  ],
  [
    "part.3ds",
    TDSLoader,
    triangle3ds,
    [
      [0, 0, 0],
      [2, 0, 0],
      [0, 3, 0],
    ],
  ],
  [
    "part.wrl",
    VRMLLoader,
    () => encode(vrml),
    [
      [0, 0, 0],
      [2, 0, 0],
      [0, 3, 0],
    ],
  ],
])(
  "decodes the triangle from a fetched %s",
  async (name, Loader, body, coordinates) => {
    const bytes = body();
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(bytes));
    try {
      const result = await new Loader().loadAsync(name);
      expect(fetch.mock.calls[0][0]).toBe(name);
      const root = result.scene ?? result;
      try {
        expectFace(root, coordinates);
      } finally {
        disposeCompatTree(root);
      }
      const beforeDiscard = liveGeometryCount();
      if (Loader !== VRMLLoader && Loader !== TDSLoader) {
        const parsed = await new Loader().parse(body());
        const parsedRoot = parsed.scene ?? parsed;
        try {
          expectFace(parsedRoot, coordinates);
        } finally {
          disposeCompatTree(parsedRoot);
        }
      }
      const nextBytes = body();
      fetch.mockResolvedValueOnce(new Response(nextBytes));
      const manager = new LoadingManager();
      await new Promise((resolve, reject) => {
        manager.onLoad = resolve;
        new Loader(manager).load(name, undefined, undefined, reject);
      });
      expect(liveGeometryCount()).toBe(beforeDiscard);
    } finally {
      fetch.mockRestore();
    }
  },
);

it("loads the indexed 3MF pyramid and preserves per-vertex color", async () => {
  const bytes = fixture("3mf/pyramid_vertexcolor.3mf");
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(bytes));
  try {
    const loader = new ThreeMFLoader();
    for (const root of [
      await loader.loadAsync("pyramid.3mf"),
      await loader.parse(bytes),
    ]) {
      try {
        const geometry = onlyMesh(root).geometry;
        expect(Array.from(geometry.index.array)).toEqual([
          0, 1, 2, 2, 1, 3, 0, 2, 3, 0, 3, 1,
        ]);
        expect(Array.from(geometry.getAttribute("color").array)).toEqual([
          1, 0, 0, 0, 0, 1, 0, 1, 0, 1, 1, 1,
        ]);
      } finally {
        disposeCompatTree(root);
      }
    }
    const count = liveGeometryCount();
    fetch.mockResolvedValueOnce(new Response(bytes));
    const manager = new LoadingManager();
    await new Promise((resolve, reject) => {
      manager.onLoad = resolve;
      new ThreeMFLoader(manager).load(
        "pyramid.3mf",
        undefined,
        undefined,
        reject,
      );
    });
    expect(liveGeometryCount()).toBe(count);
  } finally {
    fetch.mockRestore();
  }
});

it.each([
  ["quad.usda", USDLoader],
  ["quad.usdz", USDZLoader],
])(
  "keeps the authored parent transform and triangulates %s",
  async (name, Loader) => {
    const bytes = fixture("usd/" + name);
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(bytes));
    try {
      const loader = new Loader();
      for (const root of [
        await loader.loadAsync(name),
        await loader.parse(bytes),
      ]) {
        try {
          root.updateMatrixWorld(true);
          const world = root.getObjectByName("World").matrixWorld.elements;
          expect(Array.from(world.slice(12, 15))).toEqual([3, 2, 1]);
          const geometry = onlyMesh(root).geometry;
          const position = geometry.getAttribute("position");
          expect(position.count).toBe(6);
          expect(
            new Set(
              Array.from({ length: position.count }, (_, index) =>
                [
                  position.getX(index),
                  position.getY(index),
                  position.getZ(index),
                ].join(","),
              ),
            ),
          ).toEqual(new Set(["-1,-1,0", "1,-1,0", "1,1,0", "-1,1,0"]));
        } finally {
          disposeCompatTree(root);
        }
      }
      const count = liveGeometryCount();
      fetch.mockResolvedValueOnce(new Response(bytes));
      const manager = new LoadingManager();
      await new Promise((resolve, reject) => {
        manager.onLoad = resolve;
        new Loader(manager).load(name, undefined, undefined, reject);
      });
      expect(liveGeometryCount()).toBe(count);
    } finally {
      fetch.mockRestore();
    }
  },
);
