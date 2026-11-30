import { createAmfLoader } from "@fourjs/assets";
import { Group } from "@fourjs/scene";
import { expect, it } from "vitest";
import { instantiateAmf } from "../src/index.js";

it("assembles named AMF volume meshes, computes missing normals and releases all surfaces", async () => {
  const vertices = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
  ]
    .map(
      ([x, y, z]) =>
        "<vertex><coordinates><x>" +
        x +
        "</x><y>" +
        y +
        "</y><z>" +
        z +
        "</z></coordinates></vertex>",
    )
    .join("");
  const triangle = "<triangle><v1>0</v1><v2>1</v2><v3>2</v3></triangle>";
  const painted = triangle.replace(
    "</triangle>",
    "<color><r>1</r><a>0.25</a></color></triangle>",
  );
  const xml =
    '<amf><metadata type="name">Print</metadata><object id="1"><metadata type="name">Body</metadata><mesh><vertices>' +
    vertices +
    '</vertices><volume><metadata type="name">Skin</metadata>' +
    triangle +
    "</volume><volume>" +
    painted +
    "</volume></mesh></object></amf>";
  const asset = await createAmfLoader().load(new Response(xml), "shape.amf");
  const instance = instantiateAmf(asset),
    parent = new Group();
  parent.add(instance.scene);
  expect(instance.scene.name).toBe("Print");
  expect(instance.scene.children[0].name).toBe("Body");
  const [first, second] = instance.meshes;
  expect(first.name).toBe("Skin");
  expect([...first.geometry.normals!]).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  expect([...first.geometry.indices!]).toEqual([0, 1, 2]);
  expect(second.material.transparent).toBe(true);
  expect(second.material.vertexColors).toBe(true);
  const volume = asset.objects[0].volumes[0];
  const authored = {
    ...volume,
    normals: first.geometry.normals!,
    color: [1, 1, 1, 0.5] as const,
  };
  const withVolume = (last: typeof authored) => ({
    ...asset,
    objects: [{ ...asset.objects[0], volumes: [volume, last] }],
  });
  const translucent = instantiateAmf(withVolume(authored));
  expect(translucent.meshes[1].material.transparent).toBe(true);
  translucent.dispose();
  expect(() =>
    instantiateAmf(withVolume({ ...authored, positions: new Float32Array(2) })),
  ).toThrow();
  instance.dispose();
  expect(parent.children).toHaveLength(0);
  expect(first.geometry.disposed).toBe(true);
  expect(second.material.disposed).toBe(true);
});
