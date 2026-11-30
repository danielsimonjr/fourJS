import type { StandardMaterial } from "@fourjs/materials";
import { Vector3 } from "@fourjs/math";
import { expect, it } from "vitest";
import { createLdrawLoader } from "@fourjs/assets";
import { OrthographicCamera } from "@fourjs/scene";
import { instantiateLdraw } from "../src/ldraw.js";

it("builds native parts and updates conditional edge indices as projected controls cross the line", async () => {
  const text = [
    "0 FILE root.ldr",
    "1 4 2 3 4 1 0 0 0 1 0 0 0 1 part.dat",
    "0 FILE part.dat",
    "3 16 0 0 0 1 0 0 0 1 0",
    "2 24 0 0 0 1 0 0",
    "5 24 0 0 0 1 0 0 0 1 1 0 1 -1",
  ].join("\n");
  const instance = instantiateLdraw(
    await createLdrawLoader().load(new Response(text), "root.ldr"),
  );
  expect(instance.scene.children[0].name).toBe("part.dat");
  expect(instance.meshes.map((m) => m.geometry.mode)).toEqual([
    "triangles",
    "lines",
    "lines",
  ]);
  const camera = new OrthographicCamera();
  const edge = instance.meshes[2];
  expect(Array.from(edge.geometry.indices!)).toEqual([0, 0]);
  instance.updateConditionalLines(camera);
  expect(Array.from(edge.geometry.indices!)).toEqual([0, 1]);
  camera.transform.rotation.setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
  instance.updateConditionalLines(camera);
  expect(Array.from(edge.geometry.indices!)).toEqual([0, 0]);
  instance.dispose();
  expect(edge.geometry.disposed).toBe(true);
});

it("maps LDraw surface finishes to their native reflectance parameters", async () => {
  const finishes = [
    "CHROME",
    "METAL",
    "MATTE_METALLIC",
    "PEARLESCENT",
    "RUBBER",
  ];
  const text = finishes
    .flatMap((f, i) => [
      "0 !COLOUR " +
        f +
        " CODE " +
        (80 + i) +
        " VALUE #FFFFFF EDGE #777777 " +
        f,
      "3 " + (80 + i) + " 0 0 0 1 0 0 0 1 0",
    ])
    .join("\n");
  const model = instantiateLdraw(
    await createLdrawLoader().load(new Response(text), "finishes.dat"),
  );
  expect(
    model.meshes.map((m) => (m.material as StandardMaterial).metalness),
  ).toEqual([1, 0.85, 0.8, 0.3, 0]);
  expect(
    model.meshes.map((m) => (m.material as StandardMaterial).roughness),
  ).toEqual([0, 0.2, 0.4, 0.3, 0.9]);
  model.dispose();
});
