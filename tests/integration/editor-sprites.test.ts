import { expect, it } from "vitest";
import { liveGeometryCount } from "fourJS/geometry";
import { pick } from "fourJS/input";
import { liveMaterialCount } from "fourJS/materials";
import { CameraFacingSprite, Texture, liveTextureCount } from "fourJS/render";
import { Group, PerspectiveCamera } from "fourJS/scene";
import { createAssembly } from "../../examples/editor/assemblies.js";
import { modifyGeometry } from "../../examples/editor/geometry-modifiers.js";
import {
  exportExtensions,
  exportModel,
  importModels,
  openProject,
} from "../../examples/editor/formats.js";
import {
  blends,
  textureSlots,
} from "../../examples/editor/material-options.js";
import { lighting } from "../../examples/editor/scene-nodes.js";
import { initialSettings } from "../../examples/editor/types.js";
import { load, object, readItem, save } from "../../examples/editor/project.js";
import { traceScene } from "../../examples/editor/trace-scene.js";

const live = () => [
  liveGeometryCount(),
  liveMaterialCount(),
  liveTextureCount(),
];
const texel = () =>
  new Texture({ width: 1, height: 1, data: Uint8Array.of(10, 220, 210, 255) });
const source = (material: Record<string, unknown> = {}, center = [0.2, 0.8]) =>
  new File(
    [
      JSON.stringify({
        metadata: { type: "Object", version: 4.7 },
        object: {
          type: "Scene",
          uuid: "background",
          children: [
            {
              type: "Sprite",
              name: "Flag",
              uuid: "image",
              material: "label",
              center,
              renderOrder: 4,
            },
          ],
        },
        materials: [
          {
            uuid: "label",
            type: "SpriteMaterial",
            color: 0x12abef,
            opacity: 0.8,
            rotation: Math.PI / 2,
            sizeAttenuation: false,
            transparent: true,
            alphaHash: true,
            alphaTest: 0.2,
            depthWrite: false,
            ...material,
          },
        ],
      }),
    ],
    "Flag.json",
  );

it.each(blends)(
  "keeps Object JSON sprites editable with %s blending and no invented map",
  async (blending) => {
    const before = live();
    const item = (await openProject([source()])).items[0];
    expect(item).toMatchObject({
      kind: "Sprite",
      name: "Flag",
      color: "#12abef",
      opacity: 0.8,
      renderOrder: 4,
      geometry: { centerX: 0.2, centerY: 0.8 },
      surface: {
        spriteRotation: 90,
        sizeAttenuation: false,
        transparent: true,
        alphaHash: true,
        alphaTest: 0.2,
        depthWrite: false,
      },
    });
    expect(item.texture).toBeUndefined();
    item.surface = { ...item.surface, blending };
    const loaded = load(save({ name: "Fixture", items: [item] }));
    expect(loaded.items[0]).toEqual(item);
    const map = texel(),
      part = createAssembly(item, map),
      root = new Group();
    try {
      part.pose(item, initialSettings);
      root.add(part.root);
      const blob = exportModel(
        root,
        "json",
        [item],
        undefined,
        undefined,
        initialSettings,
      );
      const text = await blob.text();
      expect(JSON.parse(text)).toMatchObject({
        object: {
          type: "Scene",
          children: [
            {
              type: "Sprite",
              center: [0.2, 0.8],
              name: "Flag",
              renderOrder: 4,
            },
          ],
        },
        materials: [
          {
            type: "SpriteMaterial",
            color: 0x12abef,
            opacity: 0.8,
            rotation: Math.PI / 2,
            sizeAttenuation: false,
            alphaHash: true,
            alphaTest: 0.2,
            depthWrite: false,
          },
        ],
      });
      expect(text).not.toContain('"map"');
      const restored = (await openProject([new File([blob], "sprite.json")]))
        .items[0];
      expect(restored).toMatchObject({
        kind: "Sprite",
        surface: item.surface,
        geometry: item.geometry,
        color: item.color,
      });
    } finally {
      part.dispose();
      map.dispose();
    }
    expect(live()).toEqual(before);
  },
);

it("picks the same rotated quad for different cameras and attenuation settings", () => {
  const before = live();
  const item = object("Sprite", [0, 0, 0]);
  item.geometry = { centerX: 0, centerY: 0 };
  const map = texel(),
    part = createAssembly(item, map);
  try {
    part.pose(item, initialSettings);
    expect(part.root).toBeInstanceOf(CameraFacingSprite);
    expect(part.triangles).toBe(2);
    expect(part.vertices).toBe(4);
    const camera = new PerspectiveCamera({
      fieldOfView: Math.PI / 2,
      aspect: 1,
    });
    const hits = (x: number, y: number) => pick(camera, x, y, part.hits).length;
    camera.position.set(0, 0, 4);
    expect(hits(0.1, 0.1)).toBe(1);
    expect(hits(-0.1, 0.1)).toBe(0);
    camera.position.set(4, 0, 0);
    camera.rotation.setFromEuler({ x: 0, y: Math.PI / 2, z: 0, order: "XYZ" });
    expect(hits(0.1, 0.1)).toBe(1);
    item.surface = { spriteRotation: 90 };
    part.pose(item, initialSettings);
    expect(hits(-0.1, 0.1)).toBe(1);
    expect(hits(0.1, 0.1)).toBe(0);
    expect(hits(-0.5, 0.1)).toBe(0);
    item.surface.sizeAttenuation = false;
    part.pose(item, initialSettings);
    expect(hits(-0.5, 0.1)).toBe(1);
  } finally {
    part.dispose();
    map.dispose();
  }
  expect(live()).toEqual(before);
});

it("shares image data, releases owned resources and retains legacy width independently of children", async () => {
  const before = live();
  const item = object("Sprite", [0, 0, 0]);
  item.geometry = { width: 2, height: 0.5 };
  const map = texel(),
    part = createAssembly(item, map),
    root = new Group();
  const lights = lighting(initialSettings, []);
  try {
    part.pose(item, initialSettings);
    root.add(part.root);
    const sprite = part.root.children[0];
    if (!(sprite instanceof CameraFacingSprite)) throw Error("Missing sprite");
    expect(sprite.scale).toMatchObject({ x: 2, y: 0.5 });
    const white = sprite.material.texture;
    part.update(item, initialSettings, lights, { albedo: map });
    expect(sprite.material.texture).toBe(map);
    part.update(item, initialSettings, lights, {});
    expect(sprite.material.texture).toBe(white);
    part.update(item, initialSettings, lights, { albedo: map });
    const text = await exportModel(root, "json", [item]).text();
    expect(JSON.parse(text)).toMatchObject({
      object: { children: [{ children: [{ type: "Sprite" }] }] },
      textures: [{ uuid: expect.any(String) }],
      images: [{ url: expect.anything() }],
      materials: [{ map: expect.any(String) }],
    });
  } finally {
    part.dispose();
    expect(map.disposed).toBe(false);
    map.dispose();
  }
  expect(live()).toEqual(before);
});

it("refuses lossy mesh and traced exports only when they include a sprite", async () => {
  const map = texel();
  const item = object("Sprite", [0, 0, 0]),
    cube = object("Box", [1, 0, 0]);
  const part = createAssembly(item, map),
    box = createAssembly(cube, map),
    root = new Group();
  try {
    part.pose(item, initialSettings);
    box.pose(cube, initialSettings);
    root.add(part.root);
    root.add(box.root);
    for (const extension of exportExtensions.filter((ext) => ext !== "json"))
      expect(() => exportModel(root, extension)).toThrow(/sprites/i);
    const traced = traceScene(root, new PerspectiveCamera(), 10, 10);
    expect(traced.meshes.length).toBeGreaterThanOrEqual(2);
    expect(await exportModel(root, "obj", [], cube.id).text()).toContain("v ");
    part.root.visible = false;
    expect(await exportModel(root, "obj").text()).toContain("v ");
  } finally {
    part.dispose();
    box.dispose();
    map.dispose();
  }
});

it("validates centers, material state and local-only maps", async () => {
  const item = object("Sprite", [0, 0, 0]);
  for (const surface of [
    { alphaHash: 1 },
    { sizeAttenuation: 0 },
    { spriteRotation: 36001 },
  ])
    expect(() => readItem({ ...item, surface })).toThrow();
  expect(textureSlots("standard", "sprite")).toEqual(["texture"]);
  const before = live();
  await expect(openProject([source({}, [1001, 0.2])])).rejects.toThrow();
  await expect(importModels([source({ map: "missing" })])).rejects.toThrow();
  expect(live()).toEqual(before);
});

it("keeps a sprite image separate from a mesh data binding and refuses missing image exports", async () => {
  const before = live();
  const map = texel(),
    root = new Group();
  const item = object("Sprite", [0, 0, 0]);
  item.texture = "data:image/png;base64,AA==";
  const part = createAssembly(item, map),
    cube = object("Box", [2, 0, 0]),
    box = createAssembly(cube, map);
  const lights = lighting(initialSettings, []);
  try {
    expect(() => modifyGeometry(item, "Convert to mesh")).toThrow(/sprite/i);
    root.add(part.root);
    root.add(box.root);
    expect(() => exportModel(root, "json")).toThrow(/sprite image/i);
    part.update(item, initialSettings, lights, { albedo: map });
    box.update(cube, initialSettings, lights, { roughness: map });
    for (const mesh of box.surfaces) mesh.display(true);
    const doc = JSON.parse(await exportModel(root, "json").text());
    expect(doc.images).toHaveLength(1);
    expect(doc.textures).toHaveLength(2);
    expect(doc.textures).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          colorSpace: "srgb",
          image: doc.images[0].uuid,
        }),
        expect.objectContaining({
          colorSpace: "srgb-linear",
          image: doc.images[0].uuid,
        }),
      ]),
    );
  } finally {
    part.dispose();
    box.dispose();
    map.dispose();
  }
  expect(live()).toEqual(before);
});
