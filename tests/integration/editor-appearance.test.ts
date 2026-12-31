import { describe, it, expect } from "vitest";
import { Group, PerspectiveCamera } from "fourJS/scene";
import { Mesh, Texture } from "fourJS/render";
import { StandardMaterial, NodeMaterial } from "fourJS/materials";
import { createAssembly } from "../../examples/editor/assemblies.js";
import { lighting } from "../../examples/editor/scene-nodes.js";
import { traceScene } from "../../examples/editor/trace-scene.js";
import { defaults } from "../../examples/editor/types.js";
import { importModels, exportModel } from "../../examples/editor/formats.js";
import { buildImportedMesh } from "../../examples/editor/imported-mesh.js";
import {
  authoredPose,
  editAppearance,
  keyed,
  pose,
} from "../../examples/editor/motion.js";
import { sceneAnimations } from "../../examples/editor/model-animation.js";
import { object, load, save, readItem } from "../../examples/editor/project.js";
import type { Item, Keyframe } from "../../examples/editor/types.js";

function motion(): Item {
  const item = object("Mesh", [4, 0, 0], "#00ff00");
  item.opacity = 0.75;
  item.mesh = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0] };
  item.keyframes = [0, 2].map((time) => ({
    time,
    position: [time, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
  }));
  return item;
}
function animated(): Item {
  let item = motion();
  for (const channel of ["visible", "opacity", "color"] as const)
    item = editAppearance(item, 0, { channel, enable: true });
  item = editAppearance(item, 0, { channel: "color", value: "#ff0000" });
  item = editAppearance(item, 0, { channel: "opacity", value: 1 });
  item = editAppearance(item, 2, { channel: "visible", value: false });
  item = editAppearance(item, 2, { channel: "color", value: "#0000ff" });
  return editAppearance(item, 2, { channel: "opacity", value: 0 });
}
async function withScene(
  item: Item,
  test: (root: Group) => Promise<void> | void,
) {
  const root = new Group(),
    branch = buildImportedMesh(item);
  branch.metadata.editorId = item.id;
  root.add(branch);
  const mesh = branch.children[0];
  if (!(mesh instanceof Mesh)) throw Error("Expected a mesh");
  try {
    await test(root);
  } finally {
    if (mesh.material instanceof StandardMaterial) mesh.material.dispose();
    mesh.bindGeometry.dispose();
    mesh.dispose();
  }
}
describe("editor appearance keys", () => {
  it("keeps static values until enabled, interpolates linear light and never records a paused preview into the bind material", () => {
    const legacy = motion();
    expect(pose(legacy, 0.5).sampledAppearance).toBeUndefined();
    const item = animated();
    expect(legacy.keyframes![0].appearance?.color).toBeUndefined();
    const mid = pose(item, 1);
    expect(mid).toMatchObject({
      position: [1, 0, 0],
      color: "#bc00bc",
      opacity: 0.5,
      visible: true,
    });
    expect(mid.sampledAppearance?.rgb).toEqual([0.5, 0, 0.5]);
    expect(pose(item, 1.999).visible).toBe(true);
    expect(pose(item, 2).visible).toBe(false);
    for (const bind of [
      item,
      authoredPose(mid),
      keyed(mid, 1),
      load(save({ name: "Preview", items: [mid] })).items[0],
    ]) {
      expect(bind).toMatchObject({
        color: "#00ff00",
        opacity: 0.75,
        visible: true,
      });
      expect(bind.sampledAppearance).toBeUndefined();
    }
    expect(keyed(mid, 1).keyframes![1].appearance?.color).toEqual([
      0.5, 0, 0.5,
    ]);
    const changed = editAppearance(item, 1, {
      channel: "opacity",
      value: 0.25,
    });
    expect(changed.position).toEqual([4, 0, 0]);
    expect(changed.keyframes![1]).toMatchObject({
      time: 1,
      position: [1, 0, 0],
      appearance: { opacity: 0.25, color: [0.5, 0, 0.5] },
    });
    expect(item.keyframes).toHaveLength(2);
  });
  it("enables visibility without an existing transform track and removes a material channel without losing the others", () => {
    const group = object("Group", [0, 0, 0]);
    const active = editAppearance(group, 1, {
      channel: "visible",
      enable: true,
    });
    expect(readItem(active).keyframes![0]).toMatchObject({
      time: 1,
      appearance: { visible: true },
    });
    expect(() =>
      editAppearance(group, 0, { channel: "opacity", enable: true }),
    ).toThrow();
    let item = animated();
    for (const channel of ["opacity", "color"] as const)
      item = editAppearance(item, 0, { channel, hold: true });
    expect(pose(readItem(item), 1)).toMatchObject({
      opacity: 1,
      color: "#ff0000",
    });
    const disabled = editAppearance(item, 0, {
      channel: "color",
      enable: false,
    });
    expect(disabled.keyframes![0].interpolation).toEqual({ opacity: "step" });
    expect(pose(disabled, 1)).toMatchObject({ color: "#00ff00", opacity: 1 });
    expect(
      readItem(editAppearance(disabled, 0, { channel: "opacity", hold: false }))
        .keyframes![0].interpolation,
    ).toBeUndefined();
  });
  it("rejects inconsistent channel presence, invalid values and unsupported holds", () => {
    const item = animated();
    for (const patch of [
      { opacity: NaN },
      { color: [0, 1, 1.01] },
      { color: [1, 0] },
      { visible: 0 },
      { opacity: undefined },
      { unexpected: "no" },
      { interpolation: { visible: "step" } },
      { interpolation: { opacity: [0] } },
    ]) {
      const [first, end] = item.keyframes!;
      expect(() =>
        readItem({
          ...item,
          keyframes: [
            {
              ...first,
              ...("interpolation" in patch
                ? patch
                : { appearance: { ...first.appearance, ...patch } }),
            },
            end,
          ],
        }),
      ).toThrow();
    }
    const data = motion();
    data.keyframes![0].interpolation = { color: "step" };
    expect(() => readItem(data)).toThrow();
  });
  it("round-trips actual drawable tracks and stepped group visibility through a clipped Object JSON file", async () => {
    let item = animated();
    item = editAppearance(item, 0, { channel: "opacity", hold: true });
    await withScene(item, async (root) => {
      const blob = exportModel(root, "json", [item], undefined, [
        { name: "Fade", start: 1, end: 2 },
      ]);
      const data = JSON.parse(await blob.text());
      const tracks = data.animations[0].tracks;
      expect(tracks).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: "bool",
            name: expect.stringMatching(/\.visible$/),
            values: [true, false],
          }),
          expect.objectContaining({
            type: "number",
            name: expect.stringMatching(/\.material\.opacity$/),
            values: [1, 0],
            interpolation: 2300,
          }),
          expect.objectContaining({
            type: "color",
            name: expect.stringMatching(/\.material\.color$/),
            values: [0.5, 0, 0.5, 0, 0, 1],
          }),
        ]),
      );
      const imported = await importModels([new File([blob], "test.json")]);
      const { items } = load(save({ name: "Round trip", items: imported }));
      const draw = items.find((i) => i.kind === "Mesh")!;
      const parent = items.find((i) => i.id === draw.parentId)!;
      expect(pose(parent, 1).visible).toBe(false);
      expect(pose(draw, 0.5).sampledAppearance?.rgb).toEqual([0.25, 0, 0.75]);
      expect(pose(draw, 0.99).opacity).toBe(1);
      expect(pose(draw, 1).opacity).toBe(0);
      expect(sceneAnimations(root, [item])[0].clip.tracks).toHaveLength(3);
    });
  });
  it("retains a held interval beside a fade without creating unbounded keys", async () => {
    let item = animated();
    item = editAppearance(item, 1, { channel: "opacity", value: 0.5 });
    item = editAppearance(item, 0, { channel: "opacity", hold: true });
    await withScene(item, (root) => {
      const tracks = sceneAnimations(root, [item], [], true)[0].clip.tracks;
      const opacity = tracks.find((track) =>
        track.path.endsWith(".material.opacity"),
      )!;
      expect(opacity.times).toEqual([0, 1 - 2 ** -24, 1, 2]);
      expect(opacity.values).toEqual([1, 1, 0.5, 0]);
      item.keyframes = Array.from({ length: 2000 }, (_, i): Keyframe => ({
        ...item.keyframes![i % 2],
        time: i,
      }));
      expect(() => sceneAnimations(root, [item], [], true)).toThrow(
        /2,000 keys/,
      );
    });
  });
});

it("uses the bind appearance for clips missing a typed channel, rejects out-of-range keys and ignores unrelated property paths", async () => {
  const item = animated();
  await withScene(item, async (root) => {
    const data = JSON.parse(await exportModel(root, "json", [item]).text());
    const tracks = data.animations[0].tracks as { name: string }[];
    const names = (key: string) =>
      tracks.find((t) => t.name.endsWith("." + key))!.name;
    const colors = {
      name: names("material.color"),
      type: "color",
      interpolation: 2302,
      times: [0, 1, 2],
      values: [0, 0, 0, 0.8, 0.4, 0.1, 0, 0, 0],
    };
    const opacity = {
      name: names("material.opacity"),
      type: "number",
      times: [0, 2],
      values: [0, 0.25],
    };
    const unsupported = {
      name: names("material.opacity").replace(".material.", ".userData."),
      type: "number",
      times: [0, 2],
      values: [42, 42],
    };
    data.object.animations = ["lights", "fade"];
    data.animations = [
      {
        uuid: "lights",
        name: "Lights",
        duration: 2,
        tracks: [colors, unsupported],
      },
      { uuid: "fade", name: "Fade", duration: 2, tracks: [opacity] },
    ];
    const parse = () =>
      importModels([new File([JSON.stringify(data)], "colors.json")]);
    const draw = (await parse()).find((i) => i.mesh)!;
    const keys = readItem(draw).keyframes!;
    expect(keys.length).toBeGreaterThan(5);
    expect(pose(draw, 0.5).sampledAppearance?.rgb?.[0]).toBeGreaterThan(0.42);
    expect(pose(draw, 1).opacity).toBe(1);
    expect(pose(draw, 3.001).opacity).toBeCloseTo(0.125);
    expect(pose(draw, 3.001).color).toBe("#00ff00");
    opacity.values[1] = 2;
    await expect(parse()).rejects.toThrow(/within/);
  });
});

it("uses the same sampled surface for live preview, video frames and CPU still snapshots", () => {
  const item = animated();
  const shadow = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(255, 255, 255, 255),
  });
  const assembly = createAssembly(item, shadow);
  const root = new Group();
  root.add(assembly.root);
  const camera = new PerspectiveCamera({
    fieldOfView: 1,
    aspect: 1,
    near: 0.01,
    far: 100,
  });
  const part = assembly.surfaces[0];
  try {
    const sample = pose(item, 1);
    assembly.pose(sample, defaults);
    assembly.update(sample, defaults, lighting(defaults, []), {});
    const shader = part.mesh.material;
    if (!(shader instanceof NodeMaterial))
      throw Error("Preview material unavailable.");
    expect(shader.transparent).toBe(true);
    const [red, green, blue, alpha] = shader.getUniform("tint");
    expect(alpha).toBe(0.5);
    expect(green).toBe(0);
    expect(blue).toBe(red);
    expect(red).toBeCloseTo(0.73536, 4);
    part.display(true);
    expect(traceScene(root, camera, 64, 64).meshes[0]).toMatchObject({
      color: [0.5, 0, 0.5],
      opacity: 0.5,
    });
    assembly.pose(pose(item, 2), defaults);
    expect(traceScene(root, camera, 64, 64).meshes).toHaveLength(0);
    part.display(false);
    expect(part.mesh.material).toBe(shader);
  } finally {
    assembly.dispose();
    shadow.dispose();
  }
});
