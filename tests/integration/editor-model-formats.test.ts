import { readFile } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { writeModelArchive } from "fourJS/assets";
import { BufferGeometry, boxGeometry } from "fourJS/geometry";
import { StandardMaterial } from "fourJS/materials";
import { Mesh } from "fourJS/render";
import { Bone, Group, Skeleton, MorphWeights } from "fourJS/scene";
import {
  exportExtensions,
  exportModel,
  importModels,
} from "../../examples/editor/formats.js";
import {
  bindSkins,
  buildImportedMesh,
} from "../../examples/editor/imported-mesh.js";
import { load, object, save } from "../../examples/editor/project.js";

const triangle =
  "mtllib shape.mtl\no Triangle\nv 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl red\nf 1 2 3\n";
const red = "newmtl red\nKd 1 0 0\n";

function model() {
  const root = new Group();
  root.name = "Shelf";
  const mesh = new Mesh(
    boxGeometry(),
    new StandardMaterial({
      baseColor: [1, 0, 0, 1],
      roughness: 0.37,
      metalness: 0.2,
    }),
  );
  mesh.position.set(3, 0, 0);
  mesh.name = "Box";
  root.add(mesh);
  return {
    root,
    dispose: () => {
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    },
  };
}

function gltf(uri: string) {
  const data = {
    asset: { version: "2.0" },
    buffers: [{ uri, byteLength: 36 }],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: "VEC3",
        min: [0, 0, 0],
        max: [1, 1, 0],
      },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    nodes: [{ mesh: 0, name: "Local triangle" }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  };
  return new File([JSON.stringify(data)], "model.gltf");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("scene editor model interchange", () => {
  it.each(["glb", "gltf", "json"])(
    "preserves transform tracks in %s",
    async (ext) => {
      const { root, dispose } = model();
      const item = object("Mesh", [0, 0, 0]);
      root.children[0].metadata.editorId = item.id;
      item.keyframes = [
        { time: 0, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
        {
          time: 2,
          position: [5, 4, 3],
          rotation: [15, 30, 45],
          scale: [2, 2, 2],
        },
      ];
      try {
        const blob = exportModel(root, ext, [item]);
        const restored = await importModels([new File([blob], "move." + ext)]);
        const keys = restored.find((i) => i.kind === "Mesh")?.keyframes;
        expect(keys?.[1].position).toEqual([5, 4, 3]);
        expect(keys?.[1].rotation[1]).toBeCloseTo(30);
        expect(keys?.[1].scale).toEqual([2, 2, 2]);
      } finally {
        dispose();
      }
    },
  );
  it.each(["glb", "gltf", "json"])(
    "round trips physical material and transparency through %s",
    async (ext) => {
      const { root, dispose } = model();
      try {
        const [node] = root.children;
        if (
          !(node instanceof Mesh) ||
          !(node.material instanceof StandardMaterial)
        )
          throw Error("Missing material.");
        node.material.opacity = 0.45;
        node.material.transparent = true;
        node.material.clearcoat = 0.7;
        node.material.transmission = 0.25;
        const blob = exportModel(root, ext);
        const items = await importModels([new File([blob], "clear." + ext)]);
        const box = items.find((item) => item.kind === "Mesh");
        expect(box?.opacity).toBeCloseTo(0.45);
        expect(box?.material).toBe("physical");
        expect(box?.surface?.clearcoat).toBeCloseTo(0.7);
        expect(box?.surface?.transmission).toBeCloseTo(0.25);
      } finally {
        dispose();
      }
    },
  );
  it.each(["glb", "gltf", "json"])(
    "relinks skin weights to the restored joints in %s",
    async (ext) => {
      const root = new Group();
      const geometry = new BufferGeometry({
        positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        joints: new Uint16Array(12),
        weights: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
      });
      const mesh = new Mesh(geometry, new StandardMaterial());
      const bone = new Bone();
      root.add(mesh);
      root.add(bone);
      mesh.skeleton = new Skeleton([bone]);
      try {
        const blob = exportModel(root, ext);
        const imported = await importModels([new File([blob], "rig." + ext)]);
        const { items } = load(save({ name: "Rig", items: imported }));
        const joint = items.find((item) => item.bone)!;
        const source = items.find((item) => item.mesh)!;
        expect(source.mesh?.skin?.bones).toEqual([joint.id]);
        const branch = buildImportedMesh(source);
        const moved = new Bone();
        moved.position.set(4, 0, 0);
        bindSkins(items, (id) => (id === joint.id ? moved : branch));
        const [child] = branch.children;
        if (!(child instanceof Mesh)) throw Error("Missing mesh.");
        expect(child.geometry.positions[0]).toBeCloseTo(4);
        moved.position.set(2, 0, 0);
        expect(child.geometry.positions[0]).toBeCloseTo(2);
        if (child.material instanceof StandardMaterial)
          child.material.dispose();
        child.bindGeometry.dispose();
        child.dispose();
        expect(() =>
          load(
            save({ name: "Broken", items: items.filter((i) => i !== joint) }),
          ),
        ).toThrow(/bone/);
        source.mesh!.skin!.joints[0] = 1;
        expect(() => load(save({ name: "Broken", items }))).toThrow(/joint/);
      } finally {
        geometry.dispose();
        mesh.material.dispose();
        mesh.dispose();
      }
    },
  );
  it("reads plain JSON in .js, preserving the app camera and consecutive clips", async () => {
    const data = {
      metadata: { type: "App" },
      scene: {
        object: {
          type: "Scene",
          uuid: "root",
          children: [
            {
              type: "PerspectiveCamera",
              name: "Lens",
              uuid: "lens",
              fov: 45,
              near: 0.2,
              far: 900,
              aspect: 1,
            },
          ],
          animations: ["first", "second"],
        },
        animations: [
          {
            uuid: "first",
            name: "Slide",
            duration: 2,
            tracks: [
              {
                name: "Lens.position",
                type: "vector",
                times: [0, 2],
                values: [0, 1, 0, 8, 1, 0],
              },
            ],
          },
          {
            uuid: "second",
            name: "Pan",
            duration: 3,
            tracks: [
              {
                name: "Lens.rotation[y]",
                type: "number",
                times: [0, 3],
                values: [1, 2],
              },
            ],
          },
        ],
      },
      camera: {
        object: {
          type: "PerspectiveCamera",
          uuid: "other",
          fov: 57,
          near: 0.2,
          far: 900,
          aspect: 1,
        },
      },
    };
    const items = await importModels([
      new File([JSON.stringify(data)], "app.js"),
    ]);
    const lens = items.find((it) => it.name === "Lens");
    expect(
      lens?.keyframes?.map((frame) => Math.round(frame.time * 1000)),
    ).toEqual([0, 2000, 2001, 5001]);
    expect(lens?.keyframes?.[1].position).toEqual([8, 1, 0]);
    expect(lens?.keyframes?.at(-1)?.rotation[1]).toBeCloseTo(360 / Math.PI);
    expect(
      items.find((it) => it.name === "Editor camera")?.camera?.fov,
    ).toBeCloseTo(57);
    await expect(
      importModels([new File(["postMessage({})"], "unsafe.js")]),
    ).rejects.toThrow(/JSON/);
  });

  it("exports only the selected OBJ subtree including parent transforms", async () => {
    const scene = new Group();
    const left = model(),
      right = model();
    try {
      left.root.metadata.editorId = "target";
      left.root.position.set(10, 0, 0);
      right.root.children[0].name = "Other";
      scene.add(left.root);
      scene.add(right.root);
      const blob = exportModel(scene, "obj", [], "target");
      const text = await blob.text();
      expect(text).not.toContain("Other");
      const items = await importModels([new File([blob], "selection.obj")]);
      const mesh = items.find((item) => item.kind === "Mesh")?.mesh;
      expect(mesh?.positions[0]).toBeGreaterThan(10);
      expect(() => exportModel(scene, "obj", [], "missing")).toThrow(/Select/);
    } finally {
      left.dispose();
      right.dispose();
    }
  });
  it.each(["ext", "khr"])(
    "decodes %s meshopt geometry and animation from a local GLB",
    async (mode) => {
      const bytes = await readFile(
        new URL(
          "../fixtures/gltf/meshopt/" + mode + "-cube.glb",
          import.meta.url,
        ),
      );
      const items = await importModels([
        new File([Uint8Array.from(bytes)], "cube.glb"),
      ]);
      const mesh = items.find((item) => item.mesh);
      expect(mesh?.mesh?.positions.length).toBe(72);
      expect(mesh?.mesh?.indices?.length).toBe(36);
      expect(mesh?.keyframes?.map((k) => k.time)).toEqual([0, 1, 2]);
    },
  );
  it.each(["gltf", "glb"])(
    "keeps named morph targets separate from a posed skeleton in %s",
    async (ext) => {
      const root = new Group();
      const geometry = new BufferGeometry({
        positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
        positions1: Float32Array.of(0, 2, 0, 1, 2, 0, 0, 3, 0),
        joints: new Uint16Array(12),
        weights: Float32Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0),
      });
      const mesh = new Mesh(geometry, new StandardMaterial());
      const bone = new Bone();
      root.add(mesh);
      root.add(bone);
      mesh.addComponent(new MorphWeights([0.5], ["Rise"]));
      mesh.skeleton = new Skeleton([bone]);
      try {
        const bytes = exportModel(root, ext);
        const items = await importModels([new File([bytes], "morph." + ext)]);
        const original = items.find((it) => it.mesh)!;
        expect(original.mesh?.positions[1]).toBe(0);
        expect(original.mesh?.morphs?.[0]).toMatchObject({
          name: "Rise",
          weight: 0.5,
        });
        expect(original.mesh?.morphs?.[0].positions[1]).toBe(2);
        const branch = buildImportedMesh(original);
        bindSkins(items, (id) => (id === original.id ? branch : bone));
        const [child] = branch.children;
        if (!(child instanceof Mesh)) throw Error("Missing mesh.");
        expect(child.geometry.positions[1]).toBeCloseTo(1);
        expect(child.bindGeometry.positions[1]).toBe(0);
        if (child.material instanceof StandardMaterial)
          child.material.dispose();
        child.bindGeometry.dispose();
        child.dispose();
      } finally {
        mesh.dispose();
        mesh.material.dispose();
        geometry.dispose();
      }
    },
  );
  it.each(exportExtensions)(
    "round trips a mesh through %s and editable project JSON",
    async (ext) => {
      const { root, dispose } = model();
      try {
        const blob = exportModel(root, ext);
        const name = "export." + ext.split("-")[0];
        const items = await importModels([new File([blob], name)]);
        const restored = load(save({ name: "Edited", items }));
        const box = restored.items.find((it) => it.kind === "Mesh")!;
        expect(box.mesh?.positions.length).toBeGreaterThan(0);
        if (["glb", "gltf", "json"].includes(ext)) {
          expect(box.position).toEqual([3, 0, 0]);
          expect(restored.items.find((i) => i.id === box.parentId)?.name).toBe(
            "Shelf",
          );
          expect(box.color).toBe("#ff0000");
          expect(box.roughness).toBeCloseTo(0.37);
        }
        const group = buildImportedMesh(box);
        const node = group.children[0];
        expect(node.name).toBe("Paint");
        if (!(node instanceof Mesh)) throw Error("Expected a renderable mesh.");
        expect(node.geometry.normals?.length).toBe(
          node.geometry.positions.length,
        );
        node.geometry.dispose();
        if (node.material instanceof StandardMaterial) node.material.dispose();
        node.dispose();
      } finally {
        dispose();
      }
    },
  );
  it("loads a dropped material library and the same pair inside a ZIP", async () => {
    const files = [
      new File([triangle], "shape.OBJ"),
      new File([red], "shape.mtl"),
    ];
    const bytes = writeModelArchive([
      { name: "shapes/shape.obj", data: new TextEncoder().encode(triangle) },
      { name: "shapes/shape.mtl", data: new TextEncoder().encode(red) },
    ]);
    for (const selection of [files, [new File([bytes], "set.zip")]]) {
      const items = await importModels(selection);
      expect(items.find((item) => item.name === "Triangle")?.color).toBe(
        "#ff0000",
      );
    }
  });

  it("resolves local glTF buffers and rejects remote URLs without fetching", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const data = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const model = await importModels([
      gltf("data/one%20part.bin"),
      new File([data], "one part.bin"),
    ]);
    expect(model.find((item) => item.kind === "Mesh")?.mesh?.positions).toEqual(
      Array.from(data),
    );
    await expect(
      importModels([gltf("https://remote.example/file.bin")]),
    ).rejects.toThrow();
    await expect(importModels([gltf("data.bin")])).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps scene data from Three editor files and leaves script records behind", async () => {
    const { root, dispose } = model();
    try {
      const scene: unknown = JSON.parse(await exportModel(root, "json").text());
      const file = new File(
        [
          JSON.stringify({
            metadata: { type: "App" },
            scene,
            scripts: { box: [{ source: "throw Error('unexpected')" }] },
          }),
        ],
        "app.json",
      );
      const items = await importModels([file]);
      expect(items.some((item) => item.name === "Box")).toBe(true);
      expect(items.every((item) => item.scripts === undefined)).toBe(true);
    } finally {
      dispose();
    }
  });
  it("preserves point clouds and tessellates SVG fills and strokes", async () => {
    const svg =
      '<svg><path d="M0 0 L10 0 L10 10 Z" fill="#aabbcc"/><path d="M1 1 L6 3" fill="none" stroke="red"/></svg>';
    const items = await importModels([
      new File([svg], "paths.svg"),
      new File(["1 2 3\n4 5 6"], "cloud.xyz"),
    ]);
    expect(
      items.filter((i) => i.mesh?.mode === "triangles").map((it) => it.color),
    ).toEqual(["#aabbcc", "#ff0000"]);
    expect(
      items.find((i) => i.mesh?.mode === "points")?.mesh?.positions,
    ).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it("rejects ambiguous, malformed and oversized selections before applying edits", async () => {
    await expect(
      importModels([new File(["bad"], "mesh.glb")]),
    ).rejects.toThrow();
    await expect(importModels([new File([], "file.js")])).rejects.toThrow();
    await expect(
      importModels([new File([], "a.obj"), new File([], "A.obj")]),
    ).rejects.toThrow(/distinct/);
    await expect(
      importModels(
        Array.from({ length: 257 }, (_, i) => new File([], i + ".obj")),
      ),
    ).rejects.toThrow(/256/);
    const zip = writeModelArchive([
      { name: "nest.zip", data: new Uint8Array() },
    ]);
    await expect(importModels([new File([zip], "file.zip")])).rejects.toThrow(
      /Nested/,
    );
    expect(() => exportModel(new Group(), "unknown")).toThrow(/Unsupported/);
  });
});
