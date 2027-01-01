import { afterEach, describe, expect, it, vi } from "vitest";
import { readModelArchive } from "fourJS/assets";
import { boxGeometry } from "fourJS/geometry";
import { StandardMaterial, UnlitMaterial } from "fourJS/materials";
import { linearToSrgb } from "fourJS/math";
import { Mesh, Texture } from "fourJS/render";
import { Group } from "fourJS/scene";
import {
  exportExtensions,
  exportModel,
  importModels,
} from "../../examples/editor/formats.js";
import { pose } from "../../examples/editor/motion.js";
import {
  initialSettings,
  type ClipRange,
} from "../../examples/editor/types.js";

/** Build a valid minimal Quake II MD2 v8 binary file with custom frames and optional skin. */
function makeMd2(
  frames: readonly {
    name: string;
    vertices: readonly [number, number, number][];
  }[],
  skin?: string,
): Uint8Array<ArrayBuffer> {
  const numVertices = frames[0].vertices.length;
  const numTexCoords = numVertices;
  const numTriangles = 1;
  const numSkins = skin === undefined ? 0 : 1;
  const frameSize = 40 + 4 * numVertices;
  const skinOffset = 68;
  const uvOffset = skinOffset + numSkins * 64;
  const faceOffset = uvOffset + numTexCoords * 4;
  const frameOffset = faceOffset + numTriangles * 12;
  const commandOffset = frameOffset + frames.length * frameSize;
  const fileEnd = commandOffset;
  const buf = new ArrayBuffer(fileEnd);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const header = [
    844121161, // IDP2
    8, // version
    64, // skinWidth
    64, // skinHeight
    frameSize,
    numSkins,
    numVertices,
    numTexCoords,
    numTriangles,
    0, // numGlCommands
    frames.length,
    skinOffset,
    uvOffset,
    faceOffset,
    frameOffset,
    commandOffset,
    fileEnd,
  ];
  header.forEach((v, i) => view.setInt32(i * 4, v, true));
  if (skin) {
    for (let i = 0; i < Math.min(skin.length, 63); i++)
      bytes[skinOffset + i] = skin.charCodeAt(i);
  }
  for (let i = 0; i < numTexCoords; i++) {
    view.setInt16(uvOffset + i * 4, i === 1 ? 64 : 0, true);
    view.setInt16(uvOffset + i * 4 + 2, i === 2 ? 64 : 0, true);
  }
  // Single triangle referencing vertices 0, 1, 2 and UVs 0, 1, 2
  view.setUint16(faceOffset, 0, true);
  view.setUint16(faceOffset + 2, 1, true);
  view.setUint16(faceOffset + 4, 2, true);
  view.setUint16(faceOffset + 6, 0, true);
  view.setUint16(faceOffset + 8, 1, true);
  view.setUint16(faceOffset + 10, 2, true);

  for (let f = 0; f < frames.length; f++) {
    const base = frameOffset + f * frameSize;
    // Scale = (1, 1, 1), translate = (0, 0, 0)
    view.setFloat32(base, 1, true);
    view.setFloat32(base + 4, 1, true);
    view.setFloat32(base + 8, 1, true);
    view.setFloat32(base + 12, 0, true);
    view.setFloat32(base + 16, 0, true);
    view.setFloat32(base + 20, 0, true);
    const name = frames[f].name;
    for (let i = 0; i < Math.min(name.length, 15); i++)
      bytes[base + 24 + i] = name.charCodeAt(i);
    for (let v = 0; v < numVertices; v++) {
      const [x, y, z] = frames[f].vertices[v];
      const off = base + 40 + v * 4;
      bytes[off] = x;
      bytes[off + 1] = y;
      bytes[off + 2] = z;
      bytes[off + 3] = 0; // normal index
    }
  }
  return bytes;
}

const png = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpLjAAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);

/** Stand in for the image decoder of the browser. */
function stubImageDecoder() {
  vi.stubGlobal("createImageBitmap", () =>
    Promise.resolve({ width: 1, height: 1, close() {} }),
  );
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext() {
        return {
          drawImage() {},
          getImageData: () => ({ data: new Uint8ClampedArray(4).fill(255) }),
        };
      }
    },
  );
}

const triangle = [
  {
    name: "stand01",
    vertices: [
      [0, 0, 0],
      [2, 0, 0],
      [0, 0, 2],
    ] as [number, number, number][],
  },
];

describe("editor animated MD2 import and OBJ+MTL export", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("imports an MD2 with the skin file that it names", async () => {
    stubImageDecoder();
    for (const name of ["skin.png", "models/x/skin.png"]) {
      const [item] = await importModels([
        new File([makeMd2(triangle, name)], "hero.md2"),
        new File([png], "skin.png"),
      ]);
      expect(item.texture, name).toMatch(/^data:image\/png;base64,/);
    }
  });

  it("imports an MD2 whose skin name is blank or names no selected file", async () => {
    stubImageDecoder();
    for (const name of [
      "",
      "  ",
      "missing.png",
      "/models/x/skin.pcx",
      "C:\\models\\skin.pcx",
    ]) {
      const items = await importModels([
        new File([makeMd2(triangle, name)], "hero.md2"),
        new File([png], "skin.png"),
      ]);
      expect(items, JSON.stringify(name)).toHaveLength(1);
    }
  });

  it("writes the color map of a material into the OBJ archive", async () => {
    vi.stubGlobal("document", {
      createElement: () => ({
        getContext: () => ({
          createImageData: (w: number, h: number) => ({
            data: new Uint8ClampedArray(w * h * 4),
          }),
          putImageData() {},
        }),
        toDataURL: () =>
          "data:image/png;base64," + btoa(String.fromCharCode(...png)),
      }),
    });
    const map = new Texture({
      width: 1,
      height: 1,
      data: Uint8Array.of(255, 0, 0, 255),
    });
    const materials = [
      new StandardMaterial({ map }),
      new UnlitMaterial({ map }),
      new StandardMaterial(),
    ];
    const root = new Group();
    const meshes = materials.map((material, i) => {
      const mesh = new Mesh(boxGeometry(), material);
      mesh.name = "Part" + String(i);
      return mesh;
    });
    root.add(...meshes);
    try {
      const archive = readModelArchive(
        new Uint8Array(
          await exportModel(root, "obj-mtl", [], undefined, undefined, {
            ...initialSettings,
            sceneName: "Props",
          }).arrayBuffer(),
        ),
      );
      const images = [...archive.names].filter((name) => name.endsWith(".png"));
      // Two materials share one texture, so the archive holds one image.
      expect(images).toHaveLength(1);
      expect(await archive.read(images[0])).toEqual(png);
      const mtl = new TextDecoder().decode(await archive.read("Props.mtl"));
      const maps = mtl
        .split("newmtl ")
        .slice(1)
        .map((entry) => /^map_Kd (.+)$/m.exec(entry)?.[1]);
      expect(maps).toEqual([images[0], images[0], undefined]);
    } finally {
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
      for (const material of materials) material.dispose();
      map.dispose();
    }
  });

  it("imports animated MD2 frames as editable morph targets and named clips", async () => {
    const md2Bytes = makeMd2([
      {
        name: "stand01",
        vertices: [
          [0, 0, 0],
          [2, 0, 0],
          [0, 0, 2],
        ],
      },
      {
        name: "stand02",
        vertices: [
          [0, 0, 1],
          [2, 0, 1],
          [0, 0, 3],
        ],
      },
      {
        name: "run01",
        vertices: [
          [1, 0, 0],
          [3, 0, 0],
          [1, 0, 2],
        ],
      },
      {
        name: "run02",
        vertices: [
          [2, 0, 0],
          [4, 0, 0],
          [2, 0, 2],
        ],
      },
    ]);
    const file = new File([md2Bytes], "hero.md2");
    const ranges: ClipRange[] = [];
    const items = await importModels([file], ranges);
    expect(items).toHaveLength(1);
    const mesh = items[0];
    expect(mesh.mesh?.morphs?.map((m) => m.name)).toEqual([
      "stand02",
      "run01",
      "run02",
    ]);
    expect(ranges.map((r) => r.name)).toEqual(["stand", "run"]);
    expect(mesh.keyframes?.length).toBeGreaterThanOrEqual(4);

    // At stand start (frame 0 = stand01), all morph weights are 0
    const standStart = pose(mesh, ranges[0].start);
    expect(standStart.sampledWeights).toEqual([0, 0, 0]);
    // At stand end (frame 1 = stand02), morph target 0 has weight 1
    const standEnd = pose(mesh, ranges[0].end);
    expect(standEnd.sampledWeights?.[0]).toBeCloseTo(1, 4);
    expect(standEnd.sampledWeights?.[1]).toBeCloseTo(0, 4);
    // At run start (frame 2 = run01), morph target 1 has weight 1
    const runStart = pose(mesh, ranges[1].start);
    expect(runStart.sampledWeights?.[1]).toBeCloseTo(1, 4);
    // At run end (frame 3 = run02), morph target 2 has weight 1
    const runEnd = pose(mesh, ranges[1].end);
    expect(runEnd.sampledWeights?.[2]).toBeCloseTo(1, 4);
  });

  it("falls back cleanly to a static mesh when an MD2 exceeds 4 morph targets", async () => {
    const frames = Array.from({ length: 6 }, (_, i) => ({
      name: `walk0${i + 1}`,
      vertices: [
        [i, 0, 0] as [number, number, number],
        [i + 2, 0, 0] as [number, number, number],
        [i, 0, 2] as [number, number, number],
      ],
    }));
    const ranges: ClipRange[] = [];
    const items = await importModels(
      [new File([makeMd2(frames)], "many.md2")],
      ranges,
    );
    expect(items).toHaveLength(1);
    expect(items[0].mesh?.morphs).toBeUndefined();
    expect(ranges).toHaveLength(0);
  });

  it("exports OBJ + companion MTL archive and round-trips materials on re-import", async () => {
    expect(exportExtensions).toContain("obj-mtl");
    const root = new Group();
    root.name = "Props";
    const redMat = new StandardMaterial({
      baseColor: [0.8, 0.1, 0.1, 0.75],
      roughness: 0.35,
      metalness: 0.6,
      emissive: [0.1, 0.05, 0],
    });
    const blueMat = new UnlitMaterial({ color: [0.1, 0.2, 0.9, 1] });
    const boxA = new Mesh(boxGeometry(), redMat);
    boxA.name = "Crate";
    const boxB = new Mesh(boxGeometry(), blueMat);
    boxB.name = "Marker";
    boxB.position.set(2, 0, 0);
    root.add(boxA, boxB);
    try {
      const zipBlob = exportModel(root, "obj-mtl", [], undefined, undefined, {
        ...initialSettings,
        sceneName: "Props",
      });
      expect(zipBlob.type).toBe("application/zip");
      const archive = readModelArchive(
        new Uint8Array(await zipBlob.arrayBuffer()),
      );
      expect([...archive.names].sort()).toEqual(["Props.mtl", "Props.obj"]);
      const objText = new TextDecoder().decode(await archive.read("Props.obj"));
      const mtlText = new TextDecoder().decode(await archive.read("Props.mtl"));
      expect(objText).toContain("mtllib Props.mtl");
      expect(objText).toContain("usemtl ");
      expect(mtlText).toContain("newmtl ");
      expect(mtlText).toContain("Kd ");
      expect(mtlText).toContain("Pr 0.35");
      expect(mtlText).toContain("Pm 0.6");
      expect(mtlText).toContain("d 0.75");
      expect(mtlText).toContain("Ke ");

      // Re-import the exported ZIP and verify the diffuse color is preserved
      const zipFile = new File([await zipBlob.arrayBuffer()], "Props.zip");
      const reimported = await importModels([zipFile]);
      const crate = reimported.find((item) => item.mesh && item.color);
      expect(crate).toBeDefined();
      const expectedHex =
        "#" +
        [0.8, 0.1, 0.1]
          .map((c) =>
            Math.round(255 * linearToSrgb(c))
              .toString(16)
              .padStart(2, "0"),
          )
          .join("");
      expect(crate!.color.toLowerCase()).toBe(expectedHex);
    } finally {
      boxA.geometry.dispose();
      boxB.geometry.dispose();
      redMat.dispose();
      blueMat.dispose();
      boxA.dispose();
      boxB.dispose();
    }
  });
});
