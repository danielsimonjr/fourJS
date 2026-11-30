import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createVrmlLoader } from "@fourjs/assets";
import { Texture } from "@fourjs/render";
import { Vector3 } from "@fourjs/math";
import { resolveWorldTransforms, Group } from "@fourjs/scene";
import { instantiateVrml } from "../src/vrml.js";
const fixture = readFileSync(
  new URL(
    "../../assets/tests/fixtures/vrml/shared-shapes.wrl",
    import.meta.url,
  ),
  "utf8",
);
const load = (s: string) =>
  createVrmlLoader().load(new Response(s), "world.wrl");
it("creates independently placed shared shapes, binds appearances and disposes resources", async () => {
  const asset = await load(fixture),
    inst = instantiateVrml(asset),
    [a, b, l] = inst.meshes;
  expect(a.geometry).toBe(b.geometry);
  expect(a.material).toBe(b.material);
  expect(l.material.unlit).toBe(true);
  expect(l.material.baseColor.slice(0, 3)).toEqual([0, 1, 0]);
  resolveWorldTransforms(inst.scene);
  expect(a.transform.worldMatrix.elements[12]).toBeCloseTo(-0.6);
  expect(b.transform.worldMatrix.elements[12]).toBeCloseTo(0.55);
  new Group().add(inst.scene);
  inst.dispose();
  expect(inst.scene.parent).toBeNull();
  expect(a.geometry.disposed).toBe(true);
  expect(a.material.disposed).toBe(true);
});
it("applies center and inverse scale orientation in VRML order", async () => {
  const asset = await load(
    fixture.replace(
      "scale 0.65 0.8 1",
      "center 1 0 0 scaleOrientation 0 0 1 1.57079632679 scale 2 1 1",
    ),
  );
  const inst = instantiateVrml(asset);
  resolveWorldTransforms(inst.scene);
  const m = inst.meshes[1].transform.worldMatrix;
  const v = new Vector3(1, 1, 0).applyMatrix4(m);
  expect(v.x).toBeCloseTo(1.55);
  expect(v.y).toBeCloseTo(2.3);
  inst.dispose();
  asset.nodes[0].children[0].transform!.rotation = [0, 0, 0, 1];
  expect(() => instantiateVrml(asset)).toThrow(/rotation/);
});

it("binds the first available authored texture without owning it and preserves colored line material", async () => {
  const asset = await load(
    fixture.replace(
      "appearance Appearance { material",
      'appearance Appearance {texture ImageTexture {url ["first.png","second.png"]} textureTransform TextureTransform {translation 0.25 0.5} material',
    ),
  );
  const tex = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(255, 255, 255, 255),
  });
  const inst = instantiateVrml(asset, new Map([["second.png", tex]]));
  expect(inst.meshes[0].material.map).toBe(tex);
  const rows = inst.meshes[0].material.textureTransformRows!;
  expect([rows[2], rows[6]]).toEqual([0.25, 0.5]);
  inst.dispose();
  expect(tex.disposed).toBe(false);
  tex.dispose();
  const lines = await load(
    fixture.replace(
      "coordIndex [0,1,2,-1]",
      "color Color {color [1 0 0,0 1 0,0 0 1]} coordIndex [0,1,2,-1]",
    ),
  );
  const drawn = instantiateVrml(lines);
  expect(drawn.meshes[2].material.vertexColors).toBe(true);
  expect(drawn.meshes[2].material.baseColor.slice(0, 3)).toEqual([1, 1, 1]);
  drawn.dispose();
});

it("shares embedded SFImage textures across appearances and applies component-dependent material inputs", async () => {
  const shapes = (c: number, value: string) =>
    [
      "Shape {appearance Appearance { material Material { diffuseColor 0.3 0.4 0.5 transparency 0.25 } texture DEF T PixelTexture {image 1 1 " +
        c +
        " " +
        value +
        " repeatS FALSE repeatT TRUE}} geometry Box {}}",
      "Shape {appearance Appearance {texture USE T} geometry Sphere {}}",
    ].join("\n");
  for (const [c, value] of [
    [1, "0x80"],
    [2, "0x8040"],
    [3, "0x4080ff"],
    [4, "0x4080ff80"],
  ] as const) {
    const asset = await load("#VRML V2.0 utf8\n" + shapes(c, value));
    const [a, b] = asset.nodes.map((n) => n.appearance!);
    expect(a.pixelImage).toBe(b.pixelImage);
    const instance = instantiateVrml(asset);
    const [first, second] = instance.meshes.map((n) => n.material),
      image = first.map as Texture;
    expect(second.map).toBe(image);
    expect(image.wrapS).toBe("clamp-to-edge");
    expect(image.wrapT).toBe("repeat");
    expect(first.baseColor.slice(0, 3)).toEqual(c >= 3 ? [1, 1, 1] : a.diffuse);
    expect(first.baseColor[3]).toBe(c % 2 ? 0.75 : 1);
    expect(first.transparent).toBe(true);
    expect(second.baseColor).toEqual([1, 1, 1, 1]);
    expect(second.transparent).toBe(c % 2 === 0);
    instance.dispose();
    expect(image.disposed).toBe(true);
  }
});

it("makes a two-sided open extrusion without changing a shared appearance's solid variant", async () => {
  const asset = await load(
    "#VRML V2.0 utf8\nShape {appearance DEF A Appearance {} geometry Extrusion {solid FALSE}} Shape {appearance USE A geometry Extrusion {solid TRUE}}",
  );
  const instance = instantiateVrml(asset);
  expect(instance.meshes.map((m) => m.material.side)).toEqual([
    "double",
    "front",
  ]);
  expect(instance.meshes[0].material).not.toBe(instance.meshes[1].material);
  instance.dispose();
});
