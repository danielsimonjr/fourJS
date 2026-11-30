import { expect, it } from "vitest";
import { createMtlLoader, createObjLoader } from "../src/index.js";
const load = (s: string) =>
  createMtlLoader().load(new Response(s), "m/model.mtl");
it("resolves an OBJ range to authored material properties and texture options", async () => {
  const obj = await createObjLoader().load(
    new Response(
      "mtllib model.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl Red Paint\nf 1 2 3",
    ),
    "m/car.obj",
  );
  const materials = await load(
    "newmtl Red Paint\nKa 0 0 0\nKd .9 .2 .1 # base\nKs 1 1 1\nKe 0 .1 0\nNs 32\nNi 1.5\nillum 2\nTr .25\nmap_Kd -s 2 3 -o -.5 1 -clamp on red paint.jpg\nbump -bm 2 -mm .1 .5 bump.png\nnewmtl Glass\nd -halo .2",
  );
  expect(materials.get(obj.ranges[0].material)).toMatchObject({
    ambient: [0, 0, 0],
    diffuse: [0.9, 0.2, 0.1],
    specular: [1, 1, 1],
    emissive: [0, 0.1, 0],
    shininess: 32,
    opticalDensity: 1.5,
    illuminationModel: 2,
    opacity: 0.75,
    maps: {
      diffuse: {
        uri: "red paint.jpg",
        scale: [2, 3, 1],
        offset: [-0.5, 1, 0],
        clamp: true,
      },
      bump: { bumpMultiplier: 2, range: [0.1, 0.5] },
    },
  });
  expect(materials.get("Glass")?.opacity).toBe(0.2);
});
it("rejects malformed properties and exhausted material budgets", async () => {
  for (const line of [
    "Kd 1 2",
    "Kd 1 bad 3",
    "map_Kd -clamp dummy x",
    "map_Kd -bm",
    "map_Kd -invalid foo",
    "map_Kd",
    "newmtl",
  ])
    await expect(load("newmtl A\n" + line)).rejects.toThrow();
  await expect(
    createMtlLoader({ maximumDecodedBytes: 20 }).load(
      new Response("newmtl A"),
      "x.mtl",
    ),
  ).rejects.toThrow();
});
