import * as THREE from "three";
import { Scene, Group } from "../src/compat/object3d.js";
import { Color } from "../src/compat/basic.js";
import { Fog, FogExp2 } from "../src/compat/lights.js";
import { expect, it } from "vitest";

it("preserves cloned scene backgrounds and fog when moving a subtree across scenes", () => {
  for (const [fog, other] of [
    [new Fog(0xaaaaaa, 4, 18), new THREE.Fog(0xaaaaaa, 4, 18)],
    [new FogExp2(0x606060, 0.1), new THREE.FogExp2(0x606060, 0.1)],
  ]) {
    const scene = new Scene(),
      ref = new THREE.Scene();
    scene.fog = fog;
    ref.fog = other;
    scene.background = new Color(0x663311);
    ref.background = new THREE.Color(0x663311);
    scene.add(new Group());
    ref.add(new THREE.Group());
    const copy = scene.clone(),
      expected = ref.clone();
    for (const [root, clone] of [
      [scene, copy],
      [ref, expected],
    ]) {
      root.background.setHex(0xff0000);
      root.fog.color.g = 0;
      const child = root.children[0];
      child.name = "moved";
      clone.add(child);
      expect(child.parent).toBe(clone);
      expect(root.children).toHaveLength(0);
      expect(clone.children).toHaveLength(2);
      expect(clone.children[0]).not.toBe(child);
    }
    copy.uuid = expected.uuid;
    copy.children.forEach((child, i) => {
      child.uuid = expected.children[i].uuid;
    });
    expect(copy.toJSON()).toEqual(expected.toJSON());
    expect(copy.clone(false).children).toEqual([]);
  }
});
