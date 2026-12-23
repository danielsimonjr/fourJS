import { expect, it } from "vitest";
import { createMd2Loader } from "@fourjs/assets";
import { Texture } from "@fourjs/render";
import { Md2Character } from "../src/md2-character.ts";
import { Md2CharacterComplex } from "../src/md2-character-complex.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

// Six encoded poses, including a vertical ground offset, two actions and varying normals.
async function fixture() {
  const names = ["idle01", "idle02", "idle03", "walk01", "walk02", "walk03"],
    size = 92 + 52 * names.length,
    file = new ArrayBuffer(size),
    v = new DataView(file),
    b = new Uint8Array(file);
  [
    844121161,
    8,
    32,
    32,
    52,
    0,
    3,
    3,
    1,
    0,
    names.length,
    68,
    68,
    80,
    92,
    size,
    size,
  ].forEach((x, i) => v.setInt32(i * 4, x, true));
  [0, 0, 32, 0, 0, 32].forEach((x, i) => v.setInt16(68 + 2 * i, x, true));
  [0, 1, 2, 0, 1, 2].forEach((x, i) => v.setUint16(80 + 2 * i, x, true));
  names.forEach((name, f) => {
    const o = 92 + 52 * f;
    [1, 1, 1, f * 2, 0, -2].forEach((x, i) => v.setFloat32(o + 4 * i, x, true));
    b.set(new TextEncoder().encode(name), o + 24);
    b.set([0, 0, 0, f, 4, 0, 0, f + 1, 0, 4, 4, f + 2], o + 40);
  });

  return createMd2Loader().load(new Response(file), "body.md2");
}

function compareVertices(native, expected) {
  const positions = native.geometry.positions;
  for (let i = 0; i < 9; i++) expect(positions[i]).toBeCloseTo(expected[i], 4);
}

it("matches r187 simple clip playback, pauses, reversals and a mid-clip weapon switch", async () => {
  const r187 = recording.inOrder("simple character");
  const asset = await fixture();
  const texture = new Texture({ width: 1, height: 1, data: new Uint8Array(4) });
  const n = new Md2Character({
    body: asset,
    scale: 2,
    skins: [texture],
    weapons: [{ asset, name: "blaster" }],
  });
  expect(n.root.position.y).toBe(4);
  expect(n.animationNames).toEqual(["idle", "walk"]);
  n.update(0.3);
  n.setAnimation("walk");
  for (const [i, [dt, rate]] of [
    [0.014, 1],
    [0.28, 1],
    [0.17, 2],
    [0.42, 0],
    [0.38, -1],
  ].entries()) {
    if (i === 2) {
      n.setWeapon(0);
    }
    n.setPlaybackRate(rate);
    n.update(dt);
    compareVertices(n.meshBody, r187("body"));
    if (i >= 2) compareVertices(n.meshWeapon, r187("weapon"));
  }
  n.setAnimation("idle");
  n.update(0.13);
  compareVertices(n.meshBody, r187("body"));
  compareVertices(n.meshWeapon, r187("weapon"));
  n.setWireframe(true);
  n.setWireframe(true);
  n.setSkin(2);
  expect(n.meshBody.geometry.mode).toBe("lines");
  n.setWireframe(false);
  expect(n.meshBody.material.map).toBe(texture);
  n.setSkin(3);
  expect(n.meshBody.material.map).toBe(null);
  n.setSkin(0);
  expect(n.meshBody.material.map).toBe(texture);
  n.setWeapon(8);
  expect(n.weapons[0].visible).toBe(false);
  n.setAnimation("missing");
  n.update(1);
  expect(n.meshBody.geometry.positions).toEqual(asset.positions);
  n.dispose();
  expect(n.root.children).toHaveLength(0);
  expect(texture.disposed).toBe(false);
  texture.dispose();
});
it("matches r187 complex movement and sampled vertices through reversal, braking and action blends", async () => {
  const r187 = recording.inOrder("complex character");
  const asset = await fixture();
  const n = new Md2CharacterComplex({
    body: asset,
    weapons: [{ name: "blaster", asset }],
  });
  n.animations = {
    idle: "idle",
    move: "walk",
    crouchMove: "walk",
    crouchIdle: "idle",
    attack: "idle",
    jump: "walk",
    crouchAttack: "idle",
  };
  n.setWeapon(0);
  for (const controls of [
    {},
    { moveForward: true },
    { moveLeft: true },
    { moveBackward: true },
    { crouch: true, moveRight: true },
    { jump: true },
    { attack: true, crouch: true },
    { attack: true },
    {},
  ]) {
    n.controls = controls;
    for (let i = 0; i < 18; i++) {
      const dt = 0.014 + i * 0.001;
      n.update(dt);
      const pose = r187("pose");
      expect(n.speed).toBeCloseTo(pose.speed, 10);
      expect(n.root.position.x).toBeCloseTo(pose.x, 10);
      expect(n.root.position.z).toBeCloseTo(pose.z, 10);
      expect(n.activeAnimation).toBe(pose.animation);
      compareVertices(n.meshBody, r187("body"));
      compareVertices(n.meshWeapon, r187("weapon"));
    }
  }
  n.setAnimation("idle");
  n.setWeapon(0);
  n.setPlaybackRate(0);
  n.enableShadows(true);
  expect(n.meshBody.castShadow).toBe(true);
  n.setVisible(false);
  expect(n.root.visible).toBe(false);
  n.setWeapon(-1);
  n.setAnimation("absent");
  n.update(0.5);
  const copy = n.shareParts();
  expect(copy.source.body).toBe(n.source.body);
  expect(copy.meshBody.geometry).not.toBe(n.meshBody.geometry);
  n.dispose();
  copy.dispose();
});

it("loads named models and shared sRGB skins, releasing successful requests even on a part failure", async () => {
  const { loadMd2CharacterParts } =
    await import("../src/md2-character-loader.ts");
  const asset = await fixture();
  const released = [];
  const config = {
    baseUrl: "models/",
    body: "body.md2",
    skins: ["red.png"],
    weapons: [["gun.md2", "red.png"]],
  };
  const options = {
    decode: () => ({ width: 1, height: 1, data: new Uint8Array(4) }),
  };
  const manager = {
    async load(url, loader) {
      if (url.endsWith("bad")) throw Error("missing");
      if (loader.name === "md2") return asset;
      return loader.load(new Response(new Uint8Array(4)), url);
    },
    release(url) {
      released.push(url);
    },
  };
  const parts = await loadMd2CharacterParts(manager, config, options);
  expect(released.sort((a, b) => a.localeCompare(b))).toEqual([
    "models/body.md2",
    "models/gun.md2",
    "models/skins/red.png",
  ]);
  expect(parts.skins[0]).toBe(parts.weapons[0].skin);
  expect(parts.skins[0].colorSpace).toBe("srgb");
  parts.dispose();
  parts.dispose();
  expect(parts.skins[0].disposed).toBe(true);
  released.length = 0;
  await expect(
    loadMd2CharacterParts(manager, { ...config, body: "bad" }, options),
  ).rejects.toThrow("missing");
  expect(released).toHaveLength(2);
  await expect(
    loadMd2CharacterParts(
      manager,
      { ...config, skins: ["red.png", "bad"] },
      options,
    ),
  ).rejects.toThrow("missing");
});
