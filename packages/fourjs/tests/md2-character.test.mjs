import { expect, it } from "vitest";
import { AnimationMixer, Mesh, MeshLambertMaterial, Vector3 } from "three";
import { MD2Character as Reference } from "three/addons/misc/MD2Character.js";
import { MD2CharacterComplex as ReferenceComplex } from "three/addons/misc/MD2CharacterComplex.js";
import { MD2Loader } from "three/addons/loaders/MD2Loader.js";
import { createMd2Loader } from "@fourjs/assets";
import { Texture } from "@fourjs/render";
import { Md2Character } from "../src/md2-character.ts";
import { Md2CharacterComplex } from "../src/md2-character-complex.ts";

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
  return {
    asset: await createMd2Loader().load(new Response(file), "body.md2"),
    geo: new MD2Loader().parse(file),
  };
}

function compareVertices(native, upstream) {
  const positions = native.geometry.positions;
  for (let i = 0; i < 3; i++) {
    const v = upstream.getVertexPosition(i, new Vector3());
    for (const [axis, n] of ["x", "y", "z"].entries())
      expect(positions[i * 3 + axis]).toBeCloseTo(v[n], 4);
  }
}

it("matches r187 simple clip playback, pauses, reversals and a mid-clip weapon switch", async () => {
  const { asset, geo } = await fixture();
  const texture = new Texture({ width: 1, height: 1, data: new Uint8Array(4) });
  const n = new Md2Character({
    body: asset,
    scale: 2,
    skins: [texture],
    weapons: [{ asset, name: "blaster" }],
  });
  const r = new Reference();
  r.meshBody = new Mesh(geo, new MeshLambertMaterial());
  r.weapons = [new Mesh(geo, new MeshLambertMaterial())];
  r.mixer = new AnimationMixer(r.meshBody);
  expect(n.root.position.y).toBe(4);
  expect(n.animationNames).toEqual(geo.animations.map((c) => c.name));
  n.update(0.3);
  n.setAnimation("walk");
  r.setAnimation("walk");
  for (const [i, [dt, rate]] of [
    [0.014, 1],
    [0.28, 1],
    [0.17, 2],
    [0.42, 0],
    [0.38, -1],
  ].entries()) {
    if (i === 2) {
      n.setWeapon(0);
      r.setWeapon(0);
    }
    n.setPlaybackRate(rate);
    r.setPlaybackRate(rate);
    n.update(dt);
    r.update(dt);
    compareVertices(n.meshBody, r.meshBody);
    if (i >= 2) compareVertices(n.meshWeapon, r.meshWeapon);
  }
  n.setAnimation("idle");
  r.setAnimation("idle");
  n.update(0.13);
  r.update(0.13);
  compareVertices(n.meshBody, r.meshBody);
  compareVertices(n.meshWeapon, r.meshWeapon);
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
  const { asset, geo } = await fixture();
  const n = new Md2CharacterComplex({
    body: asset,
    weapons: [{ name: "blaster", asset }],
  });
  const r = new ReferenceComplex();
  r.meshBody = r._createPart(geo, null);
  r.weapons = [r._createPart(geo, null)];
  r.meshes = [r.meshBody, ...r.weapons];
  n.animations = r.animations = {
    idle: "idle",
    move: "walk",
    crouchMove: "walk",
    crouchIdle: "idle",
    attack: "idle",
    jump: "walk",
    crouchAttack: "idle",
  };
  n.setWeapon(0);
  r.setWeapon(0);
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
    n.controls = r.controls = controls;
    for (let i = 0; i < 18; i++) {
      const dt = 0.014 + i * 0.001;
      n.update(dt);
      r.update(dt);
      expect(n.speed).toBeCloseTo(r.speed, 10);
      expect(n.root.position.x).toBeCloseTo(r.root.position.x, 10);
      expect(n.root.position.z).toBeCloseTo(r.root.position.z, 10);
      expect(n.activeAnimation).toBe(r.activeAnimation);
      compareVertices(n.meshBody, r.meshBody);
      compareVertices(n.meshWeapon, r.meshWeapon);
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
  const { asset } = await fixture();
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
