import { afterEach, expect, it, vi } from "vitest";
import { liveTextureCount, Texture } from "fourJS/render";
import { Group } from "fourJS/scene";
import {
  exportModel,
  importModels,
  openProject,
} from "../../examples/editor/formats.js";
import { decodeHDR } from "../../examples/editor/panorama.js";
import { save, sample } from "../../examples/editor/project.js";
import {
  initialSettings,
  type ViewSettings,
} from "../../examples/editor/types.js";

const source = (data: unknown, name = "Harbor.json") =>
  new File([JSON.stringify(data)], name);
const scene = (settings: Record<string, unknown> = {}) => ({
  metadata: { type: "Object", version: 4.7 },
  object: {
    uuid: "scene",
    type: "Scene",
    name: "Coast",
    children: [
      {
        uuid: "camera",
        type: "PerspectiveCamera",
        name: "Main",
        near: 0.1,
        far: 100,
        aspect: 1,
        fov: 45,
      },
    ],
    ...settings,
  },
});
const exported = async (
  settings: ViewSettings,
  resolve?: (uri: string) => Texture | null,
) =>
  JSON.parse(
    await exportModel(
      new Group(),
      "json",
      [],
      undefined,
      undefined,
      settings,
      resolve,
    ).text(),
  ) as {
    object: Record<string, unknown>;
    textures: Record<string, unknown>[];
    images: Record<string, unknown>[];
  };

afterEach(() => vi.unstubAllGlobals());

it.each([
  { type: "Fog", color: 0xfda120, near: 1.75, far: 42 },
  { type: "FogExp2", color: 0xfda120, density: 0.075 },
])(
  "opens and re-exports Scene color, intensity and $type without app scripts",
  async (fog) => {
    const input = source({
      scene: scene({
        background: 0x023e5e,
        backgroundIntensity: 0.7,
        environmentIntensity: 1.5,
        fog,
      }),
      scripts: { camera: [{ source: "throw new Error('must be ignored')" }] },
    });
    const project = await openProject([input]);
    expect(project.name).toBe("Coast");
    expect(project.items).toHaveLength(1);
    expect(project.items[0].kind).toBe("Perspective Camera");
    expect(project.items[0].scripts).toBeUndefined();
    expect(project.items[0].parentId).toBeUndefined();
    expect(project.settings).toMatchObject({
      background: "#023e5e",
      backgroundIntensity: 0.7,
      environment: "none",
      environmentIntensity: 1.5,
      fog: fog.type === "Fog" ? "linear" : "exp2",
      fogColor: "#fda120",
    });
    const doc = await exported(project.settings!);
    expect(doc.object).toMatchObject({
      type: "Scene",
      background: 0x023e5e,
      backgroundIntensity: 0.7,
      environmentIntensity: 1.5,
      fog,
    });
    const reopened = await openProject([source(doc)]);
    expect(reopened.settings).toEqual(project.settings);
    expect(reopened.items).toHaveLength(0);
    const merged = await importModels([input]);
    expect(merged.map((i) => i.kind)).toEqual(["Group", "Perspective Camera"]);
    expect(merged.every((i) => !i.scripts)).toBe(true);
  },
);

it("round trips a shared light map without doubling its linked rotation or mutating caller textures", async () => {
  const before = liveTextureCount();
  const hdr = new Texture({
    width: 2,
    height: 1,
    format: "rgba32float",
    data: new Float32Array([4, 2, 1, 1, 1, 0.5, 0.25, 1]),
  });
  try {
    const settings: ViewSettings = {
      ...initialSettings,
      backgroundMode: "equirectangular",
      backgroundImage: "data:image/vnd.radiance;base64,AAAA",
      backgroundColorSpace: "linear",
      backgroundIntensity: 0.8,
      backgroundBlur: 0.2,
      backgroundRotation: 150,
      environment: "background",
      environmentRotation: 65,
      environmentIntensity: 1.4,
    };
    const doc = await exported(settings, () => hdr);
    expect(doc.textures).toHaveLength(1);
    expect(doc.images).toHaveLength(1);
    expect(doc.object.environment).toBe(doc.object.background);
    const project = await openProject([source(doc)]);
    const world = project.settings!;
    expect(world).toMatchObject({
      backgroundMode: "equirectangular",
      backgroundIntensity: 0.8,
      backgroundBlur: 0.2,
      environment: "background",
      environmentIntensity: 1.4,
      backgroundColorSpace: "linear",
    });
    expect(world.backgroundRotation).toBeCloseTo(150);
    expect(world.environmentRotation).toBeCloseTo(65);
    const restored = await decodeHDR(world.backgroundImage!);
    try {
      expect(
        new Float32Array(
          restored.data!.buffer,
          restored.data!.byteOffset,
          8,
        )[0],
      ).toBeCloseTo(4, 1);
    } finally {
      restored.dispose();
    }
    const screen = await exported(
      { ...settings, backgroundMode: "texture", backgroundRotation: 0 },
      () => hdr,
    );
    expect(screen.images).toHaveLength(1);
    expect(screen.textures).toHaveLength(2);
    expect(screen.object.background).not.toBe(screen.object.environment);
    const linked = await openProject([source(screen)]);
    expect(linked.settings).toMatchObject({
      backgroundMode: "texture",
      environment: "background",
      environmentRotation: 65,
    });
    const separate = await exported(
      {
        ...settings,
        environment: "equirectangular",
        environmentImage: settings.backgroundImage,
      },
      () => hdr,
    );
    expect(separate.images).toHaveLength(1);
    expect(separate.object.background).not.toBe(separate.object.environment);
    const independent = await openProject([source(separate)]);
    expect(independent.settings?.environment).toBe("equirectangular");
    expect(hdr.disposed).toBe(false);
    await expect(exported(settings)).rejects.toThrow(/HDR/);
  } finally {
    hdr.dispose();
  }
  expect(liveTextureCount()).toBe(before);
});

it("keeps independent panorama metadata separate and rejects invalid scene images", async () => {
  const settings: ViewSettings = {
    ...initialSettings,
    backgroundMode: "texture",
    backgroundImage: "data:image/png;base64,AAAA",
    backgroundColorSpace: "none",
    environment: "equirectangular",
    environmentImage: "data:image/webp;base64,AQID",
    environmentColorSpace: "linear",
    environmentRotation: -50,
  };
  const doc = await exported(settings);
  expect(doc.object.background).not.toBe(doc.object.environment);
  expect(doc.textures).toMatchObject([
    { mapping: 300, colorSpace: "", flipY: true },
    { mapping: 303, colorSpace: "srgb-linear", flipY: true },
  ]);
  expect(doc.images).toMatchObject([
    { url: settings.backgroundImage },
    { url: settings.environmentImage },
  ]);
  await expect(
    exported({
      ...settings,
      environmentImage: "https://outside.invalid/a.png",
    }),
  ).rejects.toThrow(/local/);
});

it("validates replacement projects before returning and rejects incomplete or external scene assets", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const project = new File([save(sample())], "sample.json");
  expect((await openProject([project])).name).toBe("Lunar Rover");
  await expect(
    openProject([project, new File([], "extra.png")]),
  ).rejects.toThrow(/only/);
  await expect(openProject([project, project])).rejects.toThrow(/one scene/);
  await expect(
    openProject([source({ object: { type: "Group", uuid: "asset" } })]),
  ).rejects.toThrow(/Import model/);
  await expect(
    openProject([
      source(scene({ fog: { type: "Fog", near: 4, far: 1, color: 0 } })),
    ]),
  ).rejects.toThrow(/fog/i);
  await expect(
    openProject([source(scene({ environmentIntensity: 12 }))]),
  ).rejects.toThrow();
  const world = scene({ background: "image" });
  const doc = { ...world, textures: [{ uuid: "image", image: "a" }] };
  await expect(
    openProject([
      source({
        ...doc,
        images: [{ uuid: "a", url: "https://outside.invalid/a.png" }],
      }),
    ]),
  ).rejects.toThrow(/External/);
  await expect(
    openProject([
      source({ ...doc, images: [{ uuid: "a", url: "missing.png" }] }),
    ]),
  ).rejects.toThrow(/companion/);
  await expect(
    openProject([
      source({
        ...doc,
        images: [
          {
            uuid: "a",
            url: { data: [], width: 5000, height: 2, type: "Uint8Array" },
          },
        ],
      }),
    ]),
  ).rejects.toThrow(/dimensions/);
  expect(fetch).not.toHaveBeenCalled();
});
