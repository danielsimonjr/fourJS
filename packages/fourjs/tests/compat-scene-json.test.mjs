import { Scene, Group } from "../src/compat/object3d.js";
import { Color } from "../src/compat/basic.js";
import { Fog, FogExp2 } from "../src/compat/lights.js";
import { expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("preserves cloned scene backgrounds and fog when moving a subtree across scenes", () => {
  for (const fog of [new Fog(0xaaaaaa, 4, 18), new FogExp2(0x606060, 0.1)]) {
    const scene = new Scene();
    scene.fog = fog;
    scene.background = new Color(0x663311);
    scene.add(new Group());
    const copy = scene.clone();
    function move(root, clone) {
      root.background.setHex(0xff0000);
      root.fog.color.g = 0;
      const child = root.children[0];
      child.name = "moved";
      clone.add(child);
      return child;
    }
    const child = move(scene, copy);
    expect(child.parent).toBe(copy);
    expect(scene.children).toHaveLength(0);
    expect(copy.children).toHaveLength(2);
    expect(copy.children[0]).not.toBe(child);
    const json = recording(fog.isFogExp2 ? "exponential fog" : "linear fog");
    copy.uuid = json.object.uuid;
    copy.children.forEach((child, i) => {
      child.uuid = json.object.children[i].uuid;
    });
    expect(copy.toJSON()).toEqual(json);
    expect(copy.clone(false).children).toEqual([]);
  }
});
